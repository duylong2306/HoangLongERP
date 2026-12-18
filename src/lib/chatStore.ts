import { findUniqueEmployeeByName } from './employeeLookup';
import { Conversation, ChatMessage, ChatAttachment } from '../types';
import { getSupabase, getCurrentCompanyId, getCurrentAccessToken } from './supabase';
import { buildPushUrl, pushTargetFromMessage } from './pushDeepLink';
import { buildPushText } from './pushText';
import { isWorkThreadId, workThreadId, uniqueMembers } from './workThread';

/* TÊN KÊNH REALTIME phải KHÁC NHAU cho mỗi lần đăng ký: supabase-js trả lại kênh CŨ nếu trùng tên, rồi ném lỗi
   "cannot add postgres_changes callbacks … after subscribe()" làm sập màn hình. Trùng tên xảy ra khi cùng 1 hội thoại mở ở 2 nơi
   (menu Tin nhắn đang ẩn + cửa sổ chat dưới đáy) hoặc mở lại ngay khi kênh cũ chưa gỡ xong. Lọc dữ liệu dựa vào `filter`, không dựa vào tên kênh. */
let _channelSeq = 0;
const uniqueTopic = (base: string) => `${base}_${++_channelSeq}`;

// =====================================================================
// KIẾN TRÚC SUPABASE-ONLY + IN-MEMORY CACHE
// ---------------------------------------------------------------------
// - Dữ liệu được lưu trên Supabase (nguồn sự thật duy nhất).
// - Module-level in-memory cache (conversationsCache, messagesCache) làm
//   nguồn đọc-nhanh đồng bộ cho các component UI.
// - Khi mount: loadConversationsFromCloud() / loadMessagesFromCloud()
//   kéo dữ liệu về cache.
// - Realtime: subscribeConversations() / subscribeMessages() nhận
//   push từ Supabase, hydrate lại cache.
// - Mọi thao tác ghi đều upsert lên Supabase + cập nhật cache.
// =====================================================================

// ─── In-memory cache ──────────────────────────────────────────────────────
const conversationsCache = new Map<string, Conversation>();
const messagesCache = new Map<string, ChatMessage[]>();

// ─── Mappers: DB (snake_case) ↔ App (camelCase) ─────────────────────────────

// currentUserId: dùng để "resolve" unreadCount (số chưa đọc CỦA RIÊNG người
// này) từ map unread_counts (theo từng userId) lưu trên Supabase — thay cho
// cột unread_count cũ dùng chung cho cả hội thoại (1 người đọc xóa badge của
// tất cả). unreadCounts (map đầy đủ) vẫn được giữ lại trên object để các hàm
// ghi (addMessage, markConversationRead...) có dữ liệu gốc mà cập nhật.
function convFromRow(r: any, currentUserId?: string): Conversation {
  const rawCounts: Record<string, number> =
    r.unread_counts && typeof r.unread_counts === 'object' ? r.unread_counts : {};
  return {
    id: r.id,
    type: r.type,
    name: r.name,
    avatar: r.avatar ?? '',
    color: r.color ?? '#2AABEE',
    participantIds: Array.isArray(r.participant_ids) ? r.participant_ids : [],
    createdBy: r.created_by,
    createdAt: r.created_at,
    lastMessageAt: r.last_message_at ?? undefined,
    unreadCount: currentUserId ? (rawCounts[currentUserId] || 0) : 0,
    unreadCounts: rawCounts,
    lastMessage: r.last_message ?? undefined,
    taskId: r.task_id ?? undefined,
    projectId: r.project_id ?? undefined,
    pinned: r.pinned ?? false,
  };
}

function convToRow(c: Conversation): any {
  return {
    id: c.id,
    type: c.type,
    name: c.name,
    avatar: c.avatar,
    color: c.color,
    participant_ids: c.participantIds,
    created_by: c.createdBy,
    created_at: c.createdAt,
    last_message_at: c.lastMessageAt ?? null,
    unread_counts: c.unreadCounts ?? {},
    last_message: c.lastMessage ?? null,
    task_id: c.taskId ?? null,
    project_id: c.projectId ?? null,
    pinned: c.pinned ?? false,
    // Giai đoạn 4 (multi-tenant): chatStore.ts tự gọi Supabase riêng, KHÔNG đi
    // qua saveSupabase/insertSupabase ở dbService.ts nên phải tự gắn company_id
    // ở đây — nếu không, upsert('conversations') sẽ lỗi NOT NULL (cột này bắt
    // buộc từ Giai đoạn 1). getCurrentCompanyId() trả null khi chưa đăng nhập —
    // spread `...` bên dưới sẽ KHÔNG thêm key company_id trong trường hợp đó
    // (giữ nguyên hành vi cũ, tránh gửi company_id: null tường minh).
    ...(getCurrentCompanyId() ? { company_id: getCurrentCompanyId() } : {}),
  };
}

function msgFromRow(r: any): ChatMessage {
  return {
    id: r.id,
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    senderName: r.sender_name,
    senderRole: r.sender_role ?? undefined,
    content: r.content,
    createdAt: r.created_at,
    read: r.read ?? false,
    attachments: r.attachments ?? undefined,
    system: r.system ?? false,
    edited: r.edited ?? false,
    editedAt: r.edited_at ?? undefined,
    deleted: r.deleted ?? false,
    deletedAt: r.deleted_at ?? undefined,
    pinned: r.pinned ?? false,
    replyTo: r.reply_to ?? undefined,
    mentions: r.mentions ?? undefined,
    reactions: r.reactions ?? undefined,
    readBy: r.read_by ?? undefined,
    relatedEntity: r.related_entity ? JSON.parse(r.related_entity) : undefined,
  };
}

function msgToRow(m: ChatMessage): any {
  const row: any = {
    id: m.id,
    conversation_id: m.conversationId,
    sender_id: m.senderId,
    sender_name: m.senderName,
    sender_role: m.senderRole ?? null,
    content: m.content,
    created_at: m.createdAt,
    read: m.read ?? false,
    attachments: m.attachments ?? [],
    system: m.system ?? false,
    edited: m.edited ?? false,
    edited_at: m.editedAt ?? null,
    deleted: m.deleted ?? false,
    deleted_at: m.deletedAt ?? null,
    pinned: m.pinned ?? false,
    reply_to: m.replyTo ?? null,
    mentions: m.mentions ?? null,
    reactions: m.reactions ?? [],
    read_by: m.readBy ?? [],
  };
  // CHỈ gửi related_entity khi có giá trị. Cột này có thể CHƯA tồn tại trên một
  // số project Supabase (chưa chạy migration 035). Gửi `related_entity: null`
  // vào cột không tồn tại → PostgREST trả 400 "Could not find the
  // 'related_entity' column" và TOÀN BỘ insert tin nhắn thất bại (tin nhắn
  // không được lưu, dù conversation vẫn cập nhật last_message_at). Omit key này
  // khi rỗng để tin nhắn thường gửi được ngay cả khi chưa có cột.
  if (m.relatedEntity) {
    row.related_entity = JSON.stringify(m.relatedEntity);
  }
  // Giai đoạn 4 (multi-tenant): xem giải thích tại convToRow ở trên.
  const companyId = getCurrentCompanyId();
  if (companyId) row.company_id = companyId;
  return row;
}

// ─── Sync cache accessors (đọc/ghi in-memory, interface giữ nguyên) ────────

export function getConversations(): Conversation[] {
  return Array.from(conversationsCache.values());
}

export function saveConversations(convs: Conversation[]): void {
  conversationsCache.clear();
  convs.forEach(c => conversationsCache.set(c.id, c));
}

export function getMessages(conversationId: string): ChatMessage[] {
  return messagesCache.get(conversationId) || [];
}

export function saveMessages(conversationId: string, msgs: ChatMessage[]): void {
  messagesCache.set(conversationId, msgs);
}

// ─── Supabase push (internal) ─────────────────────────────────────────────

async function pushConversation(conv: Conversation): Promise<any | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { error } = await sb.from('conversations').upsert(convToRow(conv), { onConflict: 'company_id,id' }); // PK ghép — migration 20261008
  if (error) {
    console.error('pushConversation error:', error.message);
    return error;
  }
  return null;
}

/**
 * Cập nhật CHỈ phần "đời sống" của hội thoại khi có tin mới (tin cuối, giờ tin cuối, số chưa đọc) — KHÔNG ghi `participant_ids`.
 * Trước đây gửi tin nào cũng upsert cả dòng hội thoại từ bản copy trong bộ nhớ của người gửi; bản copy cũ (chưa thấy người mới thêm)
 * ghi đè danh sách thành viên và làm người đó "bị out" khỏi nhóm. Chỉ khi hội thoại CHƯA có trên máy chủ mới ghi cả dòng (tạo mới).
 */
async function pushConversationMeta(conv: Conversation): Promise<any | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const row = convToRow(conv);
  let q = sb.from('conversations')
    .update({ last_message_at: row.last_message_at, last_message: row.last_message, unread_counts: row.unread_counts, unread_count: conv.unreadCount ?? 0 })
    .eq('id', conv.id);
  const cid = getCurrentCompanyId();
  if (cid) q = q.eq('company_id', cid);
  const { data, error } = await q.select('id');
  if (error) { console.error('pushConversationMeta error:', error.message); return error; }
  if (!data || data.length === 0) return pushConversation(conv);   // chưa có trên máy chủ → tạo mới đầy đủ
  return null;
}

// ─── Thành viên hội thoại: LUÔN dựa trên bản MỚI NHẤT của máy chủ, không dựa vào bản copy trong bộ nhớ ───
// (Máy chỉ tải các hội thoại mà người dùng đang là thành viên — người chưa ở trong nhóm sẽ không có nhóm trong bộ nhớ;
//  nếu cứ "tạo nhóm mới rồi ghi đè" như trước thì mất toàn bộ thành viên cũ của nhóm đó.)
const rpcMissing = { ensure: false, add: false };   // nhớ trong phiên: hàm máy chủ (migration 20261030) chưa có thì dùng đường dự phòng
const isMissingFn = (e: any) => e?.code === 'PGRST202' || e?.code === '42883' || /could not find the function|does not exist/i.test(e?.message || '');

/** Đọc 1 hội thoại từ máy chủ (bản mới nhất); không có / lỗi → null */
async function fetchCloudConversation(id: string): Promise<Conversation | null> {
  const sb = getSupabase();
  if (!sb) return null;
  try {
    let q = sb.from('conversations').select('*').eq('id', id);
    const cid = getCurrentCompanyId();
    if (cid) q = q.eq('company_id', cid);
    const { data, error } = await q.limit(1);
    if (error || !data || data.length === 0) return null;
    return convFromRow(data[0], _convUserId || undefined);
  } catch { return null; }
}

/**
 * Gộp thêm thành viên vào hội thoại nhóm trên máy chủ rồi cập nhật bộ nhớ. Không bao giờ làm mất thành viên có sẵn.
 * Đường chính: hàm máy chủ add_conversation_members (gộp nguyên tử). Dự phòng (chưa chạy migration): đọc bản mới nhất, gộp, chỉ ghi participant_ids.
 */
async function mergeMembersCloud(convId: string, ids: string[]): Promise<Conversation | null> {
  const clean = Array.from(new Set((ids || []).filter(Boolean)));
  const sb = getSupabase();
  const cached = conversationsCache.get(convId);
  if (cached?.type === 'personal') return null;
  if (!sb) {   // chế độ cục bộ (chưa cấu hình máy chủ): chỉ cập nhật bộ nhớ
    if (!cached) return null;
    const missing = clean.filter(m => !cached.participantIds.includes(m));
    if (missing.length === 0) return cached;
    const upd = { ...cached, participantIds: [...cached.participantIds, ...missing] };
    conversationsCache.set(convId, upd);
    return upd;
  }
  if (clean.length === 0) return cached || fetchCloudConversation(convId);
  if (!rpcMissing.add) {
    const { data, error } = await sb.rpc('add_conversation_members', { p_conv_id: convId, p_member_ids: clean });
    if (!error) {
      if (!Array.isArray(data)) return null;                        // hội thoại không tồn tại / là 1-1
      const base = cached || await fetchCloudConversation(convId);
      if (!base) return null;
      const upd = { ...base, participantIds: data as string[] };
      conversationsCache.set(convId, upd);
      return upd;
    }
    if (isMissingFn(error)) rpcMissing.add = true; else { console.warn('add_conversation_members lỗi:', error.message); }
  }
  const cloud = await fetchCloudConversation(convId);
  if (!cloud || cloud.type === 'personal') return null;
  const merged = Array.from(new Set([...cloud.participantIds, ...clean]));
  if (merged.length !== cloud.participantIds.length) {
    let q = sb.from('conversations').update({ participant_ids: merged }).eq('id', convId);
    const cid = getCurrentCompanyId(); if (cid) q = q.eq('company_id', cid);
    const { error } = await q;
    if (error) { console.error('Thêm thành viên thất bại:', error.message); return null; }
  }
  const upd = { ...(cached || cloud), participantIds: merged };
  conversationsCache.set(convId, upd);
  return upd;
}

async function pushMessage(msg: ChatMessage): Promise<any | null> {
  const sb = getSupabase();
  if (!sb) return null;
  const { error } = await sb.from('chat_messages').insert(msgToRow(msg));
  if (error) {
    console.error('pushMessage error:', error.message);
    return error;
  }
  return null;
}

// ─── Conversation CRUD (async + cache) ────────────────────────────────────

// Tìm hoặc tạo hội thoại personal (1-1)
export async function getOrCreatePersonalConversation(
  userId1: string, userId2: string,
  user1Name: string, user2Name: string,
): Promise<Conversation> {
  const convs = getConversations();
  const existing = convs.find(c =>
    c.type === 'personal' &&
    c.participantIds.includes(userId1) &&
    c.participantIds.includes(userId2)
  );
  if (existing) return existing;

  const newConv: Conversation = {
    id: `conv_personal_${userId1}_${userId2}`,
    type: 'personal',
    name: user2Name,
    avatar: user2Name.substring(0, 2).toUpperCase(),
    color: '#2AABEE',
    participantIds: [userId1, userId2],
    createdBy: userId1,
    createdAt: new Date().toISOString(),
    unreadCount: 0,
    pinned: true,
  };

  conversationsCache.set(newConv.id, newConv);
  await pushConversation(newConv);
  return newConv;
}

// Tìm hoặc tạo hội thoại cá nhân (1-1) — bản gói gọn, an toàn với dữ liệu rỗng.
// Dùng chung cho mọi luồng "xét duyệt → hội thoại cá nhân" trong app.
export async function getOrCreateDirectConv(
  userId1: string, userId2: string,
  user1Name: string, user2Name: string,
): Promise<Conversation | null> {
  if (!userId1 || !userId2 || userId1 === userId2) return null;
  return getOrCreatePersonalConversation(userId1, userId2, user1Name, user2Name);
}

// Tra cứu nhân viên theo TÊN — chỉ dùng khi đơn cũ CHƯA có mã người duyệt/đề xuất (nhiều đơn chỉ lưu tên, vd "Trương Hữu Long (Giám đốc)").
// Khớp CHÍNH XÁC (rồi bỏ phần chức danh trong ngoặc) và chỉ khi ĐÚNG 1 người trùng tên — không còn đoán theo "includes" (từng chọn nhầm người).
// Nơi gọi nên dùng MÃ (proposerId/approverId/creatorId) trước, hàm này chỉ là dự phòng.
export function findEmployeeByName(
  employees: { id: string; name?: string }[],
  name?: string | null,
): { id: string; name?: string } | undefined {
  if (!name) return undefined;
  const trimmed = String(name).trim();
  if (!trimmed) return undefined;
  return findUniqueEmployeeByName(employees, trimmed) || findUniqueEmployeeByName(employees, trimmed.split('(')[0]);
}

// ─── Xét duyệt → hội thoại cá nhân ─────────────────────────────────────────
// Gửi một tin nhắn xét duyệt giữa 2 người (người khởi tạo ↔ người duyệt).
// Tự tìm/tạo hội thoại cá nhân 2 chiều rồi gửi tin kèm deep-link thực thể.
export async function sendApprovalDirectMessage(params: {
  senderId: string;
  senderName: string;
  senderRole?: string;
  recipientId: string;
  recipientName: string;
  content: string;
  relatedEntity?: ChatMessage['relatedEntity'];
}): Promise<ChatMessage | null> {
  if (!params.senderId || !params.recipientId || params.senderId === params.recipientId) return null;
  const conv = await getOrCreateDirectConv(params.senderId, params.recipientId, params.senderName, params.recipientName);
  if (!conv) return null;
  return addMessage({
    conversationId: conv.id,
    senderId: params.senderId,
    senderName: params.senderName,
    senderRole: (params.senderRole || 'member') as any,
    content: params.content,
    system: false,
    relatedEntity: params.relatedEntity,
  });
}

// Tạo hội thoại nhóm
export async function createGroupConversation(
  name: string, memberIds: string[], createdBy: string,
  taskId?: string, projectId?: string
): Promise<Conversation> {
  const colors = ['#2AABEE','#E74C3C','#27AE60','#F39C12','#8E44AD','#16A085'];
  const newConv: Conversation = {
    id: taskId ? `conv_task_${taskId}` : `conv_group_${Date.now()}`,
    type: taskId ? 'task' : 'group',
    name,
    avatar: name.substring(0, 2).toUpperCase(),
    color: colors[Math.floor(Math.random() * colors.length)],
    participantIds: memberIds,
    createdBy,
    createdAt: new Date().toISOString(),
    unreadCount: 0,
    taskId,
    projectId,
    pinned: true,
  };

  conversationsCache.set(newConv.id, newConv);
  await pushConversation(newConv);
  return newConv;
}

/**
 * Tự động tạo (hoặc đồng bộ) NHÓM CHAT DỰ ÁN mỗi khi một dự án được khởi tạo.
 * - id xác định: conv_project_<projectId> → idempotent, không tạo trùng lặp.
 * - Thành viên: pmId của dự án.
 * - Nếu nhóm đã tồn tại, đồng bộ thêm thành viên mới (không xóa ai).
 */
export async function ensureProjectChatGroup(
  project: { id: string; name: string; pmId?: string }
): Promise<Conversation | null> {
  if (!project || !project.id) return null;

  const convId = `conv_project_${project.id}`;
  const sb = getSupabase();

  // Đường chính: hàm máy chủ ensure_project_chat_group (migration 20261030) — tạo nhóm nếu chưa có, còn lại chỉ GỘP thành viên
  // theo dữ liệu dự án (trưởng dự án, người trong công việc / nhiệm vụ, Giám đốc & quản trị). Không bao giờ ghi đè nhóm có sẵn.
  if (sb && !rpcMissing.ensure) {
    const { data, error } = await sb.rpc('ensure_project_chat_group', { p_project_id: project.id });
    if (!error && Array.isArray(data) && data[0]) {
      const conv = convFromRow(data[0], _convUserId || undefined);
      conversationsCache.set(convId, conv);
      return conv;
    }
    if (error) { if (isMissingFn(error)) rpcMissing.ensure = true; else console.warn('ensure_project_chat_group lỗi:', error.message); }
  }

  // Dự phòng (chưa chạy migration): xem nhóm ĐÃ CÓ trên máy chủ chưa — KHÔNG dựa vào bộ nhớ (người chưa ở trong nhóm không có nhóm trong bộ nhớ)
  const existing = conversationsCache.get(convId) || await fetchCloudConversation(convId);
  if (existing) {
    const merged = project.pmId ? await mergeMembersCloud(convId, [project.pmId]) : null;
    const conv = merged || existing;
    conversationsCache.set(convId, conv);
    return conv;
  }

  const memberIds = Array.from(new Set([project.pmId].filter(Boolean) as string[]));
  const colors = ['#2AABEE','#E74C3C','#27AE60','#F39C12','#8E44AD','#16A085'];
  const newConv: Conversation = {
    id: convId,
    type: 'group',
    name: `📁 ${project.name}`,
    avatar: (project.name || 'DA').substring(0, 2).toUpperCase(),
    color: colors[Math.floor(Math.random() * colors.length)],
    participantIds: memberIds,
    createdBy: project.pmId || '',
    createdAt: new Date().toISOString(),
    unreadCount: 0,
    projectId: project.id,
    pinned: true,
  };

  conversationsCache.set(convId, newConv);
  await pushConversation(newConv);
  return newConv;
}

/**
 * Gửi một tin nhắn vào một nhóm chat bất kỳ — truyền sẵn MÃ NHÓM CHAT
 * để đảm bảo tin nhắn đến đúng nhóm (ví dụ NHÓM CHAT DỰ ÁN: conv_project_<projectId>).
 *
 * @param conversationId - Mã cuộc hội thoại đích, VD: `conv_project_${project.id}`
 * @param senderId       - ID người gửi
 * @param senderName     - Tên người gửi (hiển thị trong tin nhắn)
 * @param senderRole     - Vai trò người gửi (tuỳ chọn)
 * @param content        - Nội dung tin nhắn (tùy biến tự do)
 * @param relatedEntity  - Thực thể liên quan để điều hướng (task, project, mission)
 * @returns Tin nhắn vừa tạo, hoặc null nếu nhóm chat không tồn tại
 */
export async function sendGroupChatMessage(params: {
  conversationId: string;
  senderId: string;
  senderName: string;
  senderRole?: string;
  content: string;
  relatedEntity?: ChatMessage['relatedEntity'];
  attachments?: ChatAttachment[];
}): Promise<ChatMessage | null> {
  // Chỉ gửi khi nhóm chat thực sự tồn tại
  const exists = getConversations().some(c => c.id === params.conversationId);
  if (!exists) return null;

  return await addMessage({
    conversationId: params.conversationId,
    senderId: params.senderId,
    senderName: params.senderName,
    senderRole: (params.senderRole || 'member') as any,
    content: params.content,
    system: false,
    relatedEntity: params.relatedEntity,
    attachments: params.attachments,
  });
}

/**
 * Tìm hoặc tạo LUỒNG THẢO LUẬN của 1 mục "Việc của tôi" (xem lib/workThread.ts).
 * Mã hội thoại xác định theo khóa mục → idempotent. Nếu đã có, chỉ BỔ SUNG thành viên còn thiếu (không xóa ai).
 */
export async function ensureWorkThread(p: { key: string; title: string; memberIds: string[]; createdBy: string }): Promise<Conversation | null> {
  const memberIds = uniqueMembers(p.memberIds);
  if (!p.key || memberIds.length === 0) return null;
  const id = workThreadId(p.key);
  // Luồng có thể đã có trên máy chủ dù bộ nhớ chưa có (người này chưa là thành viên) → đọc bản mới nhất, chỉ gộp thêm thành viên, KHÔNG tạo đè
  const existing = conversationsCache.get(id) || await fetchCloudConversation(id);
  if (existing) {
    const missing = memberIds.filter(m => !existing.participantIds.includes(m));
    if (missing.length === 0) { conversationsCache.set(id, existing); return existing; }
    return (await mergeMembersCloud(id, missing)) || existing;
  }
  const conv: Conversation = {
    id, type: 'group', name: `💬 ${p.title}`.slice(0, 120), avatar: '💬', color: '#0068ff',
    participantIds: memberIds, createdBy: p.createdBy, createdAt: new Date().toISOString(), unreadCount: 0,
  };
  conversationsCache.set(id, conv);
  await pushConversation(conv);
  return conv;
}

export async function deleteConversation(convId: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;
  const { error: msgErr } = await sb.from('chat_messages').delete().eq('conversation_id', convId);
  if (msgErr) console.error('delete messages error:', msgErr.message);
  const { error: convErr } = await sb.from('conversations').delete().eq('id', convId);
  if (convErr) console.error('delete conversation error:', convErr.message);
  conversationsCache.delete(convId);
  messagesCache.delete(convId);
}

// Thêm thành viên vào hội thoại nhóm — gộp trên máy chủ, không phụ thuộc bộ nhớ của máy này (xem mergeMembersCloud)
export async function addMemberToConversation(convId: string, memberId: string): Promise<Conversation | null> {
  const conv = conversationsCache.get(convId);
  if (conv?.type === 'personal') return null;
  if (conv?.participantIds.includes(memberId)) return conv;
  return mergeMembersCloud(convId, [memberId]);
}

/**
 * Đổi ảnh đại diện của NHÓM (url = đường dẫn ảnh; '' = trở về ảnh mặc định). Hội thoại cá nhân không có ảnh nhóm → false.
 * Chỉ cập nhật cột avatar (không ghi đè thành viên/tin cuối từ bản copy trong bộ nhớ); máy chủ báo lỗi thì KHÔNG đổi ở máy này
 * để tránh hiện ảnh mới mà người khác không thấy. Người khác nhận ảnh mới qua realtime của danh sách hội thoại.
 */
export async function updateConversationAvatar(convId: string, url: string): Promise<boolean> {
  const conv = conversationsCache.get(convId);
  if (conv?.type === 'personal') return false;
  const sb = getSupabase();
  if (sb) {
    let q = sb.from('conversations').update({ avatar: url }).eq('id', convId);
    const cid = getCurrentCompanyId();
    if (cid) q = q.eq('company_id', cid);
    const { data, error } = await q.select('id');
    if (error || !data || data.length === 0) { console.error('updateConversationAvatar error:', error?.message || 'không có dòng nào được cập nhật'); return false; }
  }
  if (conv) conversationsCache.set(convId, { ...conv, avatar: url });
  return true;
}

// ─── Nhóm chat "Điểm danh" ─────────────────────────────────────────────────
// [CŨ — KHÔNG CÒN DÙNG] Tin nhắc vào nhóm này nay do cron máy chủ đăng lúc mở điểm danh (supabase/functions/_shared/attendance-core.ts,
// postGroupReminder); hàm maybeSendAttendanceChatMessage bên dưới không còn được gọi từ giao diện, giữ lại để tham khảo.
// Nhóm chat ĐIỂM DANH (id cố định `conv_attendance`): người chấm công ĐẦU TIÊN
// trong mỗi ca (Vào/Ra sáng, Vào/Ra chiều) khiến Hệ Thống gửi 1 tin nhắc vào
// nhóm. Việc chọn "người đầu tiên" dùng RPC server-side atomic
// (INSERT ON CONFLICT DO NOTHING) → chống race khi nhiều người cùng bấm.
export const ATTENDANCE_CONV_ID = 'conv_attendance';

// Nội dung tin theo 4 slot (BỎ QUA tăng ca timeInOT/timeOutOT).
export const ATTENDANCE_CHAT_CONTENT: Record<string, string> = {
  timeInS: '⏰ Đến giờ vào ca sáng. Mời chấm công.',
  timeOutS: '⏰ Đến giờ ra ca sáng. Mời chấm công.',
  timeInC: '⏰ Đến giờ vào ca chiều. Mời chấm công.',
  timeOutC: '⏰ Đến giờ ra ca chiều. Mời chấm công.',
};

/**
 * Tự động tạo (idempotent) nhóm chat "Điểm danh". Thành viên = toàn bộ nhân
 * viên có tài khoản hệ thống (hasSystemAccount). Nếu nhóm đã tồn tại, đồng bộ
 * thêm thành viên mới (không xóa ai).
 */
export async function ensureAttendanceChatGroup(
  employees: { id: string }[]
): Promise<Conversation | null> {
  const memberIds = Array.from(new Set(
    (employees || []).map(e => e.id).filter(Boolean) as string[]
  ));
  if (memberIds.length === 0) return null;

  const existing = conversationsCache.get(ATTENDANCE_CONV_ID) || await fetchCloudConversation(ATTENDANCE_CONV_ID);
  if (existing) {
    const missing = memberIds.filter(id => !existing.participantIds.includes(id));
    if (missing.length === 0) { conversationsCache.set(ATTENDANCE_CONV_ID, existing); return existing; }
    return (await mergeMembersCloud(ATTENDANCE_CONV_ID, missing)) || existing;
  }

  const newConv: Conversation = {
    id: ATTENDANCE_CONV_ID,
    type: 'group',
    name: 'Điểm danh',
    avatar: 'ĐD',
    color: '#27AE60',
    participantIds: memberIds,
    createdBy: 'system',
    createdAt: new Date().toISOString(),
    unreadCount: 0,
    pinned: true,
  };
  conversationsCache.set(ATTENDANCE_CONV_ID, newConv);
  await pushConversation(newConv);
  return newConv;
}

/**
 * Gọi SAU KHI lưu chấm công thành công cho 1 trong 4 slot chính. Claim "người
 * chấm đầu tiên" qua RPC `claim_attendance_chat` (server-side atomic); chỉ khi
 * trả về row (đúng người đầu tiên, không phải ngày nghỉ) mới gửi tin vào nhóm.
 * Mọi lỗi đều nuốt im lặng — không làm hỏng luồng chấm công.
 */
export async function maybeSendAttendanceChatMessage(params: {
  date: string;   // YYYY-MM-DD
  slot: string;   // timeInS/timeOutS/timeInC/timeOutC
  empId: string;
  empName: string;
}): Promise<void> {
  const content = ATTENDANCE_CHAT_CONTENT[params.slot];
  if (!content) return; // bỏ qua tăng ca & slot không thuộc 4 ca chính

  const supabase = getSupabase();
  if (!supabase) return;
  try {
    const { data, error } = await supabase.rpc('claim_attendance_chat', {
      p_date: params.date,
      p_slot: params.slot,
      p_emp_id: params.empId,
    });
    if (error) {
      console.warn('claim_attendance_chat error:', error.message);
      return;
    }
    // Chỉ người chấm ĐẦU TIÊN (RPC trả về 1 row) mới gửi tin nhắc
    if (!Array.isArray(data) || data.length === 0) return;

    await ensureAttendanceChatGroup([{ id: params.empId }]);
    await addMessage({
      conversationId: ATTENDANCE_CONV_ID,
      senderId: 'system',
      senderName: 'Hệ Thống',
      senderRole: 'system' as any,
      content,
      system: true,
    });
  } catch (err) {
    console.warn('maybeSendAttendanceChatMessage error (ignored):', err);
  }
}

// ─── Messages CRUD (async + cache) ────────────────────────────────────────

/**
 * @param onLocal gọi NGAY sau khi tin đã vào bộ nhớ đệm (trước mọi lệnh gọi mạng) → giao diện hiện tin của chính mình tức thì như Zalo,
 *                không phải chờ các lần ghi lên Supabase.
 */
export async function addMessage(msg: Omit<ChatMessage, 'id' | 'createdAt' | 'read'>, onLocal?: (m: ChatMessage) => void): Promise<ChatMessage> {
  const newMsg: ChatMessage = {
    ...msg,
    id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    createdAt: new Date().toISOString(),
    read: false,
  };

  // Update cache — KHÔNG increment unreadCount cho người gửi
  const existing = messagesCache.get(msg.conversationId) || [];
  messagesCache.set(msg.conversationId, [...existing, newMsg]);

  const conv = conversationsCache.get(msg.conversationId);
  if (conv) {
    conversationsCache.set(msg.conversationId, {
      ...conv,
      lastMessageAt: newMsg.createdAt,
      // Không tăng unreadCount — tin nhắn của chính mình không tính là chưa đọc
    });
  }
  try { onLocal?.(newMsg); } catch (e) { console.warn('addMessage onLocal lỗi (bỏ qua):', e); }

  // Tính sẵn bản hội thoại mới: +1 chưa đọc CHO TỪNG THÀNH VIÊN NHẬN (trừ người gửi — bug cũ: 1 số dùng chung, người này đọc thì người khác mất huy hiệu)
  // và denormalize lastMessage để danh sách hiện đúng tin cuối mà không cần tải lịch sử.
  let convForPush = conv;
  if (conv) {
    const nextCounts: Record<string, number> = { ...(conv.unreadCounts || {}) };
    (conv.participantIds || []).forEach(uid => {
      if (uid !== msg.senderId) nextCounts[uid] = (nextCounts[uid] || 0) + 1;
    });
    convForPush = {
      ...conv,
      lastMessageAt: newMsg.createdAt,
      unreadCounts: nextCounts,
      unreadCount: nextCounts[msg.senderId] || 0, // luôn 0 cho chính người gửi
      lastMessage: {
        content: newMsg.content,
        senderId: newMsg.senderId,
        senderName: newMsg.senderName,
        createdAt: newMsg.createdAt,
        deleted: false,
      },
    };
    conversationsCache.set(msg.conversationId, convForPush);
  }

  // GHI SONG SONG tin nhắn và hội thoại (trước đây 3 lệnh nối đuôi: upsert hội thoại → chèn tin → upsert hội thoại, tốn 3 lượt mạng
  // trước khi người nhận thấy tin). Tin nhắn có khóa ngoại tới hội thoại (conversation_id → conversations.id): nếu hội thoại CHƯA có
  // trên cloud thì chèn tin lỗi 23503 — khi đó đợi lệnh upsert hội thoại xong rồi chèn lại 1 lần (hiếm, chỉ hội thoại vừa tạo).
  const convPush = convForPush ? pushConversationMeta(convForPush) : Promise.resolve(null);
  let pushErr = await pushMessage(newMsg);
  if (pushErr && (pushErr.code === '23503' || (pushErr.message || '').toLowerCase().includes('foreign key'))) {
    await convPush;
    pushErr = await pushMessage(newMsg);
  }
  await convPush;
  if (pushErr) console.error('pushMessage failed (tin nhắn có thể không được lưu):', pushErr.message);

  // 🔔 Gửi Web Push cho người nhận (khi app đóng / background)
  // Gọi async, không block UI. Bỏ qua lỗi nếu Supabase chưa cấu hình.
  notifyChatPush(newMsg, convForPush);

  return newMsg;
}

// ─── Web Push bridge ────────────────────────────────────────────────────────

/**
 * Gửi push notification đến các participant của cuộc hội thoại (trừ người gửi)
 * qua Supabase Edge Function send-push.
 */
async function notifyChatPush(msg: ChatMessage, conv?: Conversation): Promise<void> {
  try {
    const supabase = getSupabase();
    if (!supabase || !conv) return;

    const target = pushTargetFromMessage(msg);
    const recipientIds = (conv.participantIds || []).filter(id => id !== msg.senderId);
    if (!recipientIds.length) return;

    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
    const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
    if (!supabaseUrl || !supabaseAnonKey) return;
    // Đa doanh nghiệp: gửi TOKEN ĐĂNG NHẬP (không phải khóa anon công khai) để hàm send-push biết người gửi thuộc công ty nào và
    // CHỈ gửi cho thiết bị của đúng công ty đó. Chưa đăng nhập thì không gửi.
    const accessToken = getCurrentAccessToken();
    if (!accessToken) return;

    const res = await fetch(`${supabaseUrl}/functions/v1/send-push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({
        userIds: recipientIds,
        // Tin hệ thống: tiêu đề = loại việc (+ tên nhóm), nội dung = dòng đầu có số liệu; tin người dùng gõ giữ nguyên (xem pushText.ts)
        ...buildPushText(msg, conv),
        data: {
          // ⚠️ TRƯỚC ĐÂY: '/messages?conversation=...'. Host phục vụ file tĩnh và
          // KHÔNG có SPA fallback → mở '/messages' trả về 404 (rõ nhất trên điện
          // thoại, vì app thường đã đóng nên service worker phải mở tab mới).
          // Nay dùng buildPushUrl → '/?conversation=...' (luôn là đường dẫn gốc).
          url: buildPushUrl({ conversationId: conv.id, ...target }),
          type: 'chat.message',
          conversationId: conv.id,
          senderId: msg.senderId,
          // Đích mở thẳng khi bấm (công việc / nhiệm vụ / phiếu cần duyệt); không có thì chỉ mở hội thoại
          ...target,
        },
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      console.warn('Chat Web Push failed:', res.status, text);
    }
  } catch (err) {
    console.warn('Chat Web Push error (ignored):', err);
  }
}

// Guard: đánh dấu đã đọc chỉ khi chưa đọc
let _lastMarkReadTime: Record<string, number> = {};
const MARK_READ_DEBOUNCE_MS = 1000; // Tối thiểu 1 giây giữa 2 lần gọi liên tiếp cho cùng 1 hội thoại

// Đánh dấu đã đọc CHO RIÊNG userId (chỉ set unread_counts[userId] = 0) — không
// đụng đến key của các thành viên khác trong cùng hội thoại (bug cũ: dùng 1
// cột unread_count chung, 1 người đọc xóa badge của tất cả).
export async function markConversationRead(convId: string, userId: string): Promise<void> {
  const sb = getSupabase();
  if (!sb) return;

  // Guard: nếu unreadCount của CHÍNH userId này đã = 0 trong cache thì bỏ qua
  const conv = conversationsCache.get(convId);
  if (conv && (conv.unreadCounts?.[userId] || 0) === 0) return;

  // Guard debounce: không gọi lại trong vòng 1 giây (theo từng cặp hội thoại+user)
  const debounceKey = `${convId}_${userId}`;
  const now = Date.now();
  if (_lastMarkReadTime[debounceKey] && now - _lastMarkReadTime[debounceKey] < MARK_READ_DEBOUNCE_MS) return;
  _lastMarkReadTime[debounceKey] = now;

  // Update cache trước để tránh race condition
  const nextCounts = { ...(conv?.unreadCounts || {}), [userId]: 0 };
  if (conv) conversationsCache.set(convId, { ...conv, unreadCounts: nextCounts, unreadCount: 0 });

  const { error: convErr } = await sb.from('conversations').update({ unread_counts: nextCounts }).eq('id', convId);
  if (convErr) console.error('markConversationRead error:', convErr.message);
  const { error: msgErr } = await sb.from('chat_messages').update({ read: true }).eq('conversation_id', convId);
  if (msgErr) console.error('mark messages read error:', msgErr.message);
}

// Đánh dấu "đã xem" (read_by) cho các tin do NGƯỜI KHÁC gửi trong hội thoại.
// Chỉ ghi 1 lần/user/tin; tin tự gửi không ghi. Dùng cho cơ chế hiển thị "người đã xem".
export async function markMessagesReadByUser(convId: string, userId: string): Promise<void> {
  const sb = getSupabase();
  const msgs = messagesCache.get(convId) || [];
  const toMark = msgs.filter(m =>
    m.senderId !== userId &&
    !(m.readBy || []).includes(userId) &&
    !m.deleted
  );
  if (toMark.length === 0) return;

  // Update cache trước
  const byId = new Map(toMark.map(m => [m.id, m]));
  messagesCache.set(convId, msgs.map(m => {
    if (!byId.has(m.id)) return m;
    const readBy = [...(m.readBy || []), userId];
    return { ...m, readBy };
  }));

  // Update Supabase (mỗi tin 1 update với read_by mới)
  if (sb) {
    for (const m of toMark) {
      const next = [...(m.readBy || []), userId];
      const { error } = await sb.from('chat_messages')
        .update({ read_by: next })
        .eq('id', m.id);
      if (error) { console.error('markMessagesReadByUser error:', error.message); break; }
    }
  }
}

// Lấy hội thoại của user (filter theo participantIds)
export function getUserConversations(convs: Conversation[], userId: string): Conversation[] {
  return convs
    .filter(c => c.participantIds.includes(userId) && !isWorkThreadId(c.id))   // luồng thảo luận của "Việc của tôi" không tính vào Tin nhắn thường
    .sort((a, b) => (b.lastMessageAt || b.createdAt).localeCompare(a.lastMessageAt || a.createdAt));
}

export function getConversationUnreadCount(convs: Conversation[], userId: string): number {
  return getUserConversations(convs, userId)
    .reduce((sum, c) => sum + (c.unreadCount || 0), 0);
}

// Kiểm tra user có tham gia hội thoại không
export function isUserInConversation(convs: Conversation[], userId: string, conversationId: string): boolean {
  const conv = convs.find(c => c.id === conversationId);
  return conv ? conv.participantIds.includes(userId) : false;
}

// Tìm kiếm tin nhắn trong hội thoại
export function searchMessagesInConversation(msgs: ChatMessage[], query: string): ChatMessage[] {
  const q = query.toLowerCase().trim();
  if (!q) return [];
  return msgs.filter(m =>
    m.content.toLowerCase().includes(q) ||
    m.senderName.toLowerCase().includes(q)
  );
}

// Cập nhật tin nhắn (edit)
export async function updateMessage(conversationId: string, messageId: string, newContent: string): Promise<ChatMessage | null> {
  const msgs = messagesCache.get(conversationId) || [];
  const idx = msgs.findIndex(m => m.id === messageId);
  if (idx === -1) return null;

  const updated: ChatMessage = {
    ...msgs[idx],
    content: newContent,
    edited: true,
    editedAt: new Date().toISOString(),
  };

  // Update cache
  const newMsgs = [...msgs];
  newMsgs[idx] = updated;
  messagesCache.set(conversationId, newMsgs);

  // Update lastMessageAt if this was the last message
  if (idx === msgs.length - 1) {
    const conv = conversationsCache.get(conversationId);
    if (conv) {
      conversationsCache.set(conversationId, { ...conv, lastMessageAt: updated.editedAt! });
    }
  }

  // Push to Supabase
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('chat_messages')
      .update({ content: newContent, edited: true, edited_at: updated.editedAt })
      .eq('id', messageId);
    if (error) console.error('updateMessage error:', error.message);
  }

  return updated;
}

// Xóa tin nhắn (soft delete - ẩn nội dung)
export async function softDeleteMessage(conversationId: string, messageId: string): Promise<boolean> {
  const deletedAt = new Date().toISOString();

  // Update cache
  const msgs = messagesCache.get(conversationId) || [];
  messagesCache.set(conversationId, msgs.map(m =>
    m.id === messageId ? { ...m, content: '🗑️ Tin nhắn này đã bị xóa', deleted: true, deletedAt } : m
  ));

  // Push to Supabase
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('chat_messages')
      .update({ content: '🗑️ Tin nhắn này đã bị xóa', deleted: true, deleted_at: deletedAt })
      .eq('id', messageId);
    if (error) console.error('softDeleteMessage error:', error.message);
  }
  return true;
}

// Gắn tin nhắn (pin/unpin)
export async function togglePinMessage(conversationId: string, messageId: string): Promise<ChatMessage | null> {
  const msgs = messagesCache.get(conversationId) || [];
  const idx = msgs.findIndex(m => m.id === messageId);
  if (idx === -1) return null;

  const updated: ChatMessage = {
    ...msgs[idx],
    pinned: !msgs[idx].pinned,
  };

  const newMsgs = [...msgs];
  newMsgs[idx] = updated;
  messagesCache.set(conversationId, newMsgs);

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('chat_messages').update({ pinned: updated.pinned }).eq('id', messageId);
    if (error) console.error('togglePinMessage error:', error.message);
  }
  return updated;
}

// Thả/bỏ thả tim (hoặc emoji) vào tin nhắn — toggle theo userId
export async function toggleMessageReaction(
  conversationId: string,
  messageId: string,
  userId: string,
  emoji: string
): Promise<ChatMessage | null> {
  const msgs = messagesCache.get(conversationId) || [];
  const idx = msgs.findIndex(m => m.id === messageId);
  if (idx === -1) return null;

  const reactions = [...(msgs[idx].reactions ?? [])];
  const groupIdx = reactions.findIndex(g => g.emoji === emoji);
  let hasEmoji = false;

  if (groupIdx === -1) {
    // Emoji chưa có → tạo nhóm mới với user hiện tại
    reactions.push({ emoji, users: [userId] });
    hasEmoji = true;
  } else {
    const users = reactions[groupIdx].users;
    if (users.includes(userId)) {
      // Đã thả rồi → gỡ user; nếu hết user thì xóa nhóm emoji
      const nextUsers = users.filter(u => u !== userId);
      if (nextUsers.length === 0) reactions.splice(groupIdx, 1);
      else reactions[groupIdx] = { emoji, users: nextUsers };
    } else {
      reactions[groupIdx] = { emoji, users: [...users, userId] };
      hasEmoji = true;
    }
  }

  const updated: ChatMessage = {
    ...msgs[idx],
    reactions,
  };

  // Update cache
  const newMsgs = [...msgs];
  newMsgs[idx] = updated;
  messagesCache.set(conversationId, newMsgs);

  // Push to Supabase
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.from('chat_messages')
      .update({ reactions })
      .eq('id', messageId);
    if (error) console.error('toggleMessageReaction error:', error.message);
  }
  return updated;
}

export async function deleteMessageFromConversation(convId: string, msgId: string): Promise<void> {
  // Update cache
  const msgs = messagesCache.get(convId) || [];
  messagesCache.set(convId, msgs.filter(m => m.id !== msgId));

  // Push to Supabase
  const sb = getSupabase();
  if (!sb) return;
  const { error } = await sb.from('chat_messages').delete().eq('id', msgId);
  if (error) console.error('deleteMessage error:', error.message);
}

// ─── Cloud sync: load + realtime ────────────────────────────────────────────

/** Kéo tất cả hội thoại từ Supabase về cache. */
export async function loadConversationsFromCloud(userId?: string): Promise<Conversation[]> {
  const sb = getSupabase();
  if (!sb) return [];
  try {
    let query = sb.from('conversations').select('*');
    if (userId) {
      query = query.contains('participant_ids', [userId]);
    }
    const { data, error } = await query;
    if (error) {
      console.error('loadConversationsFromCloud error:', error.message);
      return [];
    }
    // unreadCount được resolve THEO userId ngay từ unread_counts (map theo
    // từng người) — người gửi tin nhắn của chính mình không bao giờ được +1
    // vào key của họ (xem addMessage), nên không cần zero-out thủ công như
    // cách cũ (dò tin nhắn cuối trong cache để đoán "có phải mình gửi không").
    const convs = (data || []).map(r => convFromRow(r, userId));

    saveConversations(convs);
    return convs;
  } catch (e) {
    console.error('loadConversationsFromCloud exception:', e);
    return [];
  }
}

/** Kéo tin nhắn của 1 hội thoại từ Supabase về cache. */
// Biên giới cũ nhất (ISO) đã được load cho mỗi hội thoại. Dùng để realtime
// reload chỉ trong cửa sổ đang mở (không load lại toàn bộ tin nhắn).
const _loadedFromIso = new Map<string, string>();

/**
 * Tải tin nhắn từ cloud. Mặc định (không có opts) tải TẤT CẢ (giữ tương thích
 * ngược). Khi truyền opts.fromIso, chỉ tải tin nhắn có created_at >= fromIso
 * (cửa sổ theo ngày) → làm nhẹ app, không load 1 lần toàn bộ lịch sử.
 *
 * Kết quả được MERGE (union theo id) vào cache thay vì ghi đè, để các lần load
 * cũ hơn (vuốt lên) cộng dồn chứ không đè mất tin cũ đã có.
 */
export async function loadMessagesFromCloud(
  conversationId: string,
  opts?: { fromIso?: string },
): Promise<ChatMessage[]> {
  const sb = getSupabase();
  if (!sb) return getMessages(conversationId);
  try {
    let query = sb
      .from('chat_messages')
      .select('*')
      .eq('conversation_id', conversationId);
    if (opts?.fromIso) query = query.gte('created_at', opts.fromIso);
    query = query.order('created_at', { ascending: true });
    const { data, error } = await query;
    if (error) {
      console.error('loadMessagesFromCloud error:', error.message);
      return getMessages(conversationId);
    }
    const msgs = (data || []).map(msgFromRow);

    // Merge union theo id vào cache
    const existing = getMessages(conversationId);
    const byId = new Map<string, ChatMessage>();
    for (const m of existing) byId.set(m.id, m);
    for (const m of msgs) byId.set(m.id, m);
    const merged = Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    saveMessages(conversationId, merged);

    // Ghi nhớ biên cũ nhất để realtime reload đúng cửa sổ
    if (opts?.fromIso) {
      const prev = _loadedFromIso.get(conversationId);
      if (!prev || opts.fromIso < prev) _loadedFromIso.set(conversationId, opts.fromIso);
    }
    return merged;
  } catch (e) {
    console.error('loadMessagesFromCloud exception:', e);
    return getMessages(conversationId);
  }
}

// Các cột NHẸ của tin nhắn (không có `attachments` — ảnh/tệp có thể là chuỗi base64 rất nặng). att0 = mã tệp đính kèm đầu tiên (hoặc null)
// để biết tin nào có tệp mà không phải tải cả tệp.
const MSG_LIGHT_COLS = 'id,conversation_id,sender_id,sender_name,sender_role,content,created_at,read,system,edited,edited_at,deleted,deleted_at,pinned,reply_to,mentions,reactions,read_by,related_entity,att0:attachments->0->>id';

/**
 * Mở hội thoại NHANH: tải 2 bước. Bước 1 chỉ tải phần chữ (nhẹ) → gọi onLight để vẽ ngay; bước 2 mới tải ảnh/tệp của các tin có đính kèm rồi gắn vào.
 * Trước đây tải cả ảnh/tệp (base64) cùng lúc nên mở hội thoại có ảnh phải chờ lâu. Cột thiếu/lỗi → quay về cách tải cũ.
 */
export async function loadMessagesProgressive(
  conversationId: string,
  opts: { fromIso?: string } = {},
  onLight?: () => void,
): Promise<ChatMessage[]> {
  const sb = getSupabase();
  if (!sb) return getMessages(conversationId);
  try {
    let q = sb.from('chat_messages').select(MSG_LIGHT_COLS).eq('conversation_id', conversationId);
    if (opts.fromIso) q = q.gte('created_at', opts.fromIso);
    const { data, error } = await q.order('created_at', { ascending: true });
    if (error) return loadMessagesFromCloud(conversationId, opts);
    const rows: any[] = data || [];
    const byId = new Map(getMessages(conversationId).map(m => [m.id, m] as const));
    for (const r of rows) {
      const m = msgFromRow(r);
      byId.set(m.id, { ...m, attachments: byId.get(m.id)?.attachments ?? m.attachments });   // giữ tệp đã có trong bộ nhớ đệm
    }
    const sorted = () => Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    saveMessages(conversationId, sorted());
    if (opts.fromIso) { const prev = _loadedFromIso.get(conversationId); if (!prev || opts.fromIso < prev) _loadedFromIso.set(conversationId, opts.fromIso); }
    onLight?.();
    // Bước 2: tệp của các tin có đính kèm mà chưa có trong bộ nhớ đệm (chia lô nhỏ để mỗi lượt không quá nặng)
    const need = rows.filter(r => r.att0 && !(byId.get(r.id)?.attachments?.length)).map(r => r.id as string);
    for (let i = 0; i < need.length; i += 10) {
      const { data: atts, error: e2 } = await sb.from('chat_messages').select('id,attachments').in('id', need.slice(i, i + 10));
      if (e2) { console.error('loadMessagesProgressive attachments error:', e2.message); break; }
      for (const a of (atts || []) as any[]) { const cur = byId.get(a.id); if (cur) byId.set(a.id, { ...cur, attachments: a.attachments ?? undefined }); }
      saveMessages(conversationId, sorted());
    }
    return getMessages(conversationId);
  } catch (e) {
    console.error('loadMessagesProgressive exception:', e);
    return loadMessagesFromCloud(conversationId, opts);
  }
}

/** Số tin lấy thêm mỗi lần cuộn lên xem tin cũ. */
export const OLDER_PAGE_SIZE = 30;

/**
 * Tải THÊM TIN CŨ: lấy đúng `limit` tin liền trước mốc `beforeIso` (không dựa vào khoảng ngày).
 * Trước đây mỗi lần cuộn chỉ lùi 2 ngày: nhóm chat dự án thưa tin (nghỉ vài ngày không ai nhắn) gặp 1 đoạn trống là
 * khung không dài thêm → không còn sự kiện cuộn → kẹt, không xem được tin cũ. Lấy theo SỐ TIN thì không bao giờ gặp đoạn trống.
 * Trả về: ok=false khi lỗi (nơi gọi được thử lại), oldest = giờ của tin cũ nhất vừa lấy, hasMore = có thể còn tin cũ hơn.
 */
export async function loadOlderMessages(
  conversationId: string,
  beforeIso: string,
  limit: number = OLDER_PAGE_SIZE,
): Promise<{ ok: boolean; oldest?: string; hasMore: boolean }> {
  const sb = getSupabase();
  if (!sb) return { ok: true, hasMore: false };
  try {
    const q = () => sb.from('chat_messages').select(MSG_LIGHT_COLS).eq('conversation_id', conversationId)
      .lt('created_at', beforeIso).order('created_at', { ascending: false }).limit(limit);
    let res: any = await q();
    // Cột nhẹ lỗi (project thiếu cột) → tải đủ cột như cũ
    if (res.error) res = await sb.from('chat_messages').select('*').eq('conversation_id', conversationId)
      .lt('created_at', beforeIso).order('created_at', { ascending: false }).limit(limit);
    if (res.error) { console.error('loadOlderMessages error:', res.error.message); return { ok: false, hasMore: true }; }
    const rows: any[] = res.data || [];
    if (rows.length === 0) return { ok: true, hasMore: false };

    const byId = new Map(getMessages(conversationId).map(m => [m.id, m] as const));
    for (const r of rows) {
      const m = msgFromRow(r);
      byId.set(m.id, { ...m, attachments: m.attachments ?? byId.get(m.id)?.attachments });
    }
    const sorted = () => Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    saveMessages(conversationId, sorted());
    // Ảnh/tệp của các tin vừa lấy (chia lô nhỏ)
    const need = rows.filter(r => r.att0 && !(byId.get(r.id)?.attachments?.length)).map(r => r.id as string);
    for (let i = 0; i < need.length; i += 10) {
      const { data: atts, error: e2 } = await sb.from('chat_messages').select('id,attachments').in('id', need.slice(i, i + 10));
      if (e2) { console.error('loadOlderMessages attachments error:', e2.message); break; }
      for (const a of (atts || []) as any[]) { const cur = byId.get(a.id); if (cur) byId.set(a.id, { ...cur, attachments: a.attachments ?? undefined }); }
      saveMessages(conversationId, sorted());
    }
    // Ghi nhớ biên cũ nhất để realtime tải bù đúng cửa sổ (không bỏ mất tin cũ đã xem)
    const oldest = rows[rows.length - 1].created_at as string;
    const iso = new Date(oldest).toISOString();
    const prev = _loadedFromIso.get(conversationId);
    if (!prev || iso < prev) _loadedFromIso.set(conversationId, iso);
    return { ok: true, oldest, hasMore: rows.length >= limit };
  } catch (e) {
    console.error('loadOlderMessages exception:', e);
    return { ok: false, hasMore: true };
  }
}

/**
 * Subscribe realtime cho danh sách hội thoại.
 * Hỗ trợ N callback (multi-component): channel chỉ subscribe 1 lần duy nhất.
 * Khi unsubscribe callback cuối → cleanup channel.
 */
let _convChannel: any = null;
let _convCallbacks: Set<() => void> = new Set();
let _convUserId: string | null = null;
// ── Tự phục hồi khi kênh "chết êm" (tab để lâu/máy ngủ/đổi mạng) ───────────
// Trước đây .subscribe() không có callback trạng thái — nếu WebSocket chết
// êm, tab đó VĨNH VIỄN không nhận thêm hội thoại/tin nhắn mới, không log,
// không tự phục hồi (giống lỗi đã sửa ở kênh Realtime chính trong App.tsx,
// nhưng module chat này tách biệt hoàn toàn nên chưa được sửa). Thêm cùng
// pattern: backoff tăng dần, phân biệt đóng chủ động (cleanup) vs bất thường.
let _convReconnectTimer: ReturnType<typeof setTimeout> | null = null;
let _convReconnectAttempts = 0;
let _convIntentionalClose = false;

function createConvChannel(userId: string): any {
  const sb = getSupabase();
  if (!sb) return null;
  _convIntentionalClose = false;
  // Giai đoạn 5 (multi-tenant): lọc realtime theo company_id — sau khi RLS
  // thật (Giai đoạn 3) chặn anon/công ty khác, filter này còn giúp giảm tải
  // (không nhận broadcast của công ty khác dù RLS đã chặn ở tầng đọc dữ liệu).
  const companyId = getCurrentCompanyId();
  return sb
    .channel(uniqueTopic(`conversations_${userId}`))
    .on('postgres_changes', {
      event: '*', schema: 'public', table: 'conversations',
      ...(companyId ? { filter: `company_id=eq.${companyId}` } : {}),
    },
      async (payload: any) => {
        // ÁP THẲNG dòng realtime vào bộ nhớ đệm thay vì tải lại TOÀN BỘ hội thoại sau mỗi sự kiện (chậm, và là nguyên nhân tin mới hiện trễ).
        // Chỉ khi sự kiện thiếu dữ liệu mới tải lại như cũ.
        const row = payload?.new && payload.new.id ? payload.new : null;
        if (payload?.eventType === 'DELETE' && payload?.old?.id) {
          conversationsCache.delete(payload.old.id);
        } else if (row) {
          const c = convFromRow(row, userId);
          if (c.participantIds.includes(userId)) conversationsCache.set(c.id, c); else conversationsCache.delete(c.id);   // bị gỡ khỏi hội thoại → biến mất
        } else {
          await loadConversationsFromCloud(userId);
        }
        _convCallbacks.forEach(cb => cb());
      })
    .subscribe((status: string, err: any) => {
      if (status === 'SUBSCRIBED') {
        _convReconnectAttempts = 0;
        if (_convReconnectTimer) { clearTimeout(_convReconnectTimer); _convReconnectTimer = null; }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        if (status === 'CLOSED' && _convIntentionalClose) return; // cleanup chủ động — không phải sự cố
        if (err) console.error('[Chat] Kênh conversations lỗi:', status, err);
        if (_convReconnectTimer) clearTimeout(_convReconnectTimer);
        const attempt = _convReconnectAttempts + 1;
        _convReconnectAttempts = attempt;
        const delay = Math.min(3000 * 2 ** (attempt - 1), 30000);
        _convReconnectTimer = setTimeout(() => {
          if (_convCallbacks.size === 0 || !_convUserId) return; // không còn ai lắng nghe
          const sbNow = getSupabase();
          if (sbNow && _convChannel) sbNow.removeChannel(_convChannel);
          _convChannel = createConvChannel(_convUserId);
        }, delay);
      }
    });
}

export function subscribeConversations(userId: string, onChange: () => void): () => void {
  const sb = getSupabase();
  if (!sb) return () => {};

  // Nếu userId khác với channel đang active → cleanup channel cũ
  if (_convChannel && _convUserId !== userId) {
    _convIntentionalClose = true;
    if (_convReconnectTimer) { clearTimeout(_convReconnectTimer); _convReconnectTimer = null; }
    sb.removeChannel(_convChannel);
    _convChannel = null;
    _convCallbacks = new Set();
    _convUserId = null;
    _convReconnectAttempts = 0;
  }

  _convCallbacks.add(onChange);

  // Chỉ subscribe channel 1 lần
  if (!_convChannel) {
    _convUserId = userId;
    _convChannel = createConvChannel(userId);
  }

  // Trả về hàm unsubscribe: xóa callback, cleanup channel nếu không còn callback nào
  return () => {
    _convCallbacks.delete(onChange);
    if (_convCallbacks.size === 0 && _convChannel) {
      _convIntentionalClose = true;
      if (_convReconnectTimer) { clearTimeout(_convReconnectTimer); _convReconnectTimer = null; }
      const sb2 = getSupabase();
      if (sb2) sb2.removeChannel(_convChannel);
      _convChannel = null;
      _convUserId = null;
      _convReconnectAttempts = 0;
    }
  };
}

/**
 * Subscribe realtime cho tin nhắn của 1 hội thoại.
 * Trả về hàm unsubscribe. onChange(messages) được gọi mỗi khi có INSERT mới.
 * CHỈ lắng nghe INSERT — không lắng nghe UPDATE (tránh loop do markConversationRead).
 */
export function subscribeMessages(
  conversationId: string,
  onChange: (msgs: ChatMessage[], kind?: 'insert' | 'update') => void
): () => void {
  const sb = getSupabase();
  if (!sb) return () => {};

  // Cùng cơ chế tự phục hồi như subscribeConversations() — kênh này gắn với 1
  // lần gọi cụ thể (1 hội thoại đang mở) nên biến trạng thái để cục bộ trong
  // closure, không cần biến cấp module.
  let channel: any = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let reconnectAttempts = 0;
  let intentionalClose = false;

  // Tải lại cửa sổ đã load (dự phòng: sự kiện thiếu dữ liệu, hoặc vừa kết nối lại sau khi mất kênh)
  const reloadWindow = async (kind: 'insert' | 'update') => {
    const from = _loadedFromIso.get(conversationId);
    const msgs = await loadMessagesFromCloud(conversationId, from ? { fromIso: from } : undefined);
    onChange(msgs, kind);
  };
  // ÁP THẲNG dòng realtime vào bộ nhớ đệm → tin hiện NGAY, không phải chờ 1 lượt truy vấn tải lại (trước đây mỗi tin mới kéo lại cả cửa sổ
  // kèm ảnh/tệp nên trễ; thông báo đẩy tới trước tin trong khung chat). Dòng quá lớn (ảnh/tệp) bị Realtime cắt → dùng cách tải lại.
  const applyRow = (payload: any, kind: 'insert' | 'update') => {
    const row = payload?.new;
    if (!row || !row.id || row.conversation_id !== conversationId || (Array.isArray(payload?.errors) && payload.errors.length)) { reloadWindow(kind); return; }
    const m = msgFromRow(row);
    const byId = new Map(getMessages(conversationId).map(x => [x.id, x] as const));
    byId.set(m.id, kind === 'update' ? { ...byId.get(m.id), ...m } : m);
    saveMessages(conversationId, Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
    onChange(getMessages(conversationId), kind);
  };

  const createChannel = (): any => {
    intentionalClose = false;
    return sb
      .channel(uniqueTopic(`messages_${conversationId}`))
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `conversation_id=eq.${conversationId}` },
        (p: any) => applyRow(p, 'insert'))
      // Sửa / thu hồi / ghim / cảm xúc / "đã xem" của người khác cũng hiện ngay (kind='update' để nơi gọi KHÔNG đánh dấu đã đọc lại → không vòng lặp)
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_messages', filter: `conversation_id=eq.${conversationId}` },
        (p: any) => applyRow(p, 'update'))
      .subscribe((status: string, err: any) => {
        if (status === 'SUBSCRIBED') {
          // Kết nối LẠI sau khi mất kênh → có thể đã lỡ tin: tải bù 1 lần
          if (reconnectAttempts > 0) reloadWindow('insert');
          reconnectAttempts = 0;
          if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          if (status === 'CLOSED' && intentionalClose) return;
          if (err) console.error('[Chat] Kênh messages lỗi:', status, err);
          if (reconnectTimer) clearTimeout(reconnectTimer);
          const attempt = reconnectAttempts + 1;
          reconnectAttempts = attempt;
          const delay = Math.min(3000 * 2 ** (attempt - 1), 30000);
          reconnectTimer = setTimeout(() => {
            const sbNow = getSupabase();
            if (sbNow && channel) sbNow.removeChannel(channel);
            channel = createChannel();
          }, delay);
        }
      });
  };

  channel = createChannel();

  return () => {
    intentionalClose = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    sb.removeChannel(channel);
  };
}
