import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useMessageGestures } from '../hooks/useMessageGestures';
import * as MT from '../lib/messageTemplates';
import { createPortal } from 'react-dom';
import ProjectActivityModal from './ProjectActivityModal';
import ProjectTodayCard from './ProjectTodayCard';
import { loadUnreadSummary, markProjectSeen, projectIdOfConversation, type UnreadSummary } from '../lib/projectEventReads';
import { Star, ChevronsDown, Search, UserPlus, Users, X, Pin, BellOff, Bell, Send, Paperclip, Image as ImageIcon, Smile, ChevronLeft, PanelRight, MoreHorizontal, CornerUpLeft, Forward, ThumbsUp, Check, CheckCheck, Download, Trash2, ClipboardList, ChevronDown, Edit3, Copy, MessageSquare, MessagesSquare, MailWarning, ListFilter } from 'lucide-react';
import type { Employee, Task, Conversation, ChatMessage, ChatAttachment, SubTaskMission } from '../types';
import { useNotification, isRoleAdmin } from '../context';
import {
  loadMessagesProgressive,
  getConversations, getMessages, addMessage, getOrCreatePersonalConversation, createGroupConversation, deleteConversation,
  markConversationRead, markMessagesReadByUser, updateMessage, softDeleteMessage, togglePinMessage, toggleMessageReaction,
  addMemberToConversation, loadConversationsFromCloud, loadOlderMessages, subscribeConversations, subscribeMessages,
  searchMessagesInConversation, sendApprovalDirectMessage, updateConversationAvatar,
} from '../lib/chatStore';
import { usePresence } from '../lib/presence';
import { dbService } from '../lib/dbService';
import { companyScopedKey } from '../lib/supabase';
import {
  prefsKey, readPrefs, writePrefs, toggleIn, type ChatPrefs,
} from '../lib/chatPrefs';
import {
  scrollTopAfterPrepend, filterConversations, sortConversations, categoryOf, isPinnedConv, collectMedia, extractLinks, pinnedMessages, dayKey, dayLabel, listTime, isFirstOfRun,
  CATEGORY_LABEL, CATEGORY_MENU, isStarredConv, type Category, type ListTab,
} from '../lib/chatInfo';
import UserAvatar from './UserAvatar';
import ConvAvatar, { isAvatarImage } from './ConvAvatar';
import { WorkList, WorkDetail } from './MessagesWork';
import { WorkCardView, SendWorkDialog, CreateTaskDialog, cardOfEntry, type NewTaskInput, type NewMissionInput } from './MessagesWorkCards';
import { canDoTaskAction, loadTaskPermissionMatrix } from './hr/hrTaskPermissions';
import { can as canProjectAction, loadProjectPermissions } from './hr/hrProjectPermissions';
import type { InboxItem } from './MyWorkOverview';
import { buildWorkEntries, buildTalkEntries } from '../lib/workEntries';
import { workThreadId, isWorkThreadId, WORK_CONV_PREFIX } from '../lib/workThread';
import { todayYmd, type MyWorkItem } from '../lib/myWork';
import MiniLoader from './MiniLoader';
import ChatImageEditor from './ChatImageEditor';
import ScreenSnipIcon from './ScreenSnipIcon';
import { isImeComposing } from '../lib/ime';
import { screenshotName } from '../lib/imageMarkup';
import { capturePage, captureDisplay, canCaptureDisplay } from '../lib/screenCapture';

// GIAO DIỆN TIN NHẮN KIỂU MỚI (lấy cảm hứng từ Zalo): danh sách hội thoại | khung chat | thông tin hội thoại.
// Dùng lại toàn bộ hệ thống nhắn tin có sẵn (chatStore: realtime, đã xem, ghim tin, cảm xúc, trả lời, @nhắc tên, đính kèm...).
// Thêm: tab Chưa đọc, Phân loại, tắt thông báo / ghim hội thoại (lưu trình duyệt), chuyển tiếp tin, thanh tin đã ghim, ảnh-tệp-liên kết gom ở khung thông tin.

interface Props {
  currentUser: Employee;
  employees: Employee[];
  onNavigateTab?: (tab: string) => void;
  tasks?: Task[];
  /** Lưu thay đổi công việc (trả về false nếu lưu hỏng) — thiếu hàm này thì thẻ công việc trong chat KHÔNG có nút "Thêm nhiệm vụ" */
  onUpdateTask?: (taskId: string, updates: any) => void | Promise<boolean>;
  initialConversationId?: string;
  showBadgeCounts?: boolean;
  onToggleBadgeCounts?: (next: boolean) => void;
  /** Tab "Việc của tôi": việc/nhiệm vụ của tôi, các mục chờ xử lý và hành động (do App dựng theo đúng quy tắc quyền của menu Việc của tôi) */
  workItems?: MyWorkItem[];
  workInbox?: InboxItem[];
  onReceiveWork?: (it: MyWorkItem) => void;
  onOpenWorkTask?: (taskId: string) => void;
  /** Tạo công việc mới (lưu lên hệ thống) — dùng cho "Tạo công việc từ tin nhắn" */
  onCreateTask?: (t: Task) => Promise<void> | void;
  /** "Mở công trình" từ nhóm chat công trình: App kiểm tra quyền (truy cập phân hệ dự án) rồi mở thẳng chi tiết dự án */
  canOpenProject?: (projectId: string) => boolean;
  onOpenProject?: (projectId: string) => void;
  /** "Xuất Excel" trong Nhật ký dự án — App dựng file đầy đủ thông tin dự án; chỉ hiện cho người được xem dự án (canOpenProject) vì file có giá trị hợp đồng, khách hàng */
  onExportProjectLog?: (projectId: string) => void | Promise<void>;
  projects?: { id: string; name: string; pmId?: string; kanbanColumnId?: string }[];
  /** CHẾ ĐỘ CỬA SỔ NHỎ (khung chat dưới đáy): chỉ hiện đúng 1 hội thoại này, bỏ cột danh sách — mọi chức năng nhắn tin giữ nguyên */
  dockConvId?: string;
  /** Nút thu nhỏ / đóng / mở rộng của cửa sổ nhỏ, đặt trên thanh tiêu đề hội thoại */
  dockActions?: React.ReactNode;
}

const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;
/** Nút lọc dạng biểu tượng ở đầu danh sách hội thoại (đang chọn: nền xanh nhạt LoLo) */
const filterChip = (on: boolean) => `relative inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-xl border px-2 text-[12px] font-bold cursor-pointer ${on ? 'bg-[#e8efff] border-[#bcd0ff] text-[#0d47c9]' : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'}`;
const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥'];
const PICKER_EMOJIS = ['😊', '😂', '🥰', '😍', '😉', '😎', '🤔', '😅', '😭', '😡', '👍', '👏', '🙏', '💪', '🎉', '🔥', '❤️', '✅', '⚠️', '📌'];
const hhmm = (iso: string) => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const fmtSize = (n?: number) => (!n ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function MessagesZalo({ currentUser, employees, tasks = [], onUpdateTask, onNavigateTab, initialConversationId, workItems = [], workInbox = [], onReceiveWork, onOpenWorkTask, onCreateTask, projects = [], canOpenProject, onOpenProject, onExportProjectLog, dockConvId, dockActions }: Props) {
  const dock = !!dockConvId;
  const rootRef = useRef<HTMLDivElement>(null);
  const { addToast } = useNotification();
  const me = currentUser.id;
  const { isOnline, getLastSeen, formatLastSeen } = usePresence();

  // ─── Dữ liệu ───
  const [conversations, setConversations] = useState<Conversation[]>(() => getConversations());
  const [selectedId, setSelectedId] = useState<string | null>(dockConvId ?? null);
  // Nhật ký dự án đang mở (mã dự án) — mọi thành viên nhóm chat dự án đều xem được
  const [activityPid, setActivityPid] = useState<string | null>(null);
  // Số hoạt động mới trong nhật ký của từng dự án (kể từ lần người dùng xem nhật ký gần nhất) — hiện chấm số + dải "Cập nhật mới"
  const [unreadAct, setUnreadAct] = useState<Record<string, UnreadSummary>>({});
  const [pendingEmpId, setPendingEmpId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [mobileView, setMobileView] = useState<'list' | 'chat'>(dockConvId ? 'chat' : 'list');
  // Màn rộng (≥1024px): khung thông tin là cột thứ 3 (mở sẵn); điện thoại: khung thông tin phủ toàn màn hình (đóng sẵn, mở bằng nút bảng)
  const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(min-width: 1024px)') : null;
  // Cửa sổ nhỏ luôn bố cục như điện thoại (khung thông tin phủ lên, đóng sẵn) dù màn hình rộng
  const [isDesktop, setIsDesktop] = useState(() => !dockConvId && (mq ? mq.matches : true));
  const [infoOpen, setInfoOpen] = useState(() => !dockConvId && (mq ? mq.matches : true));
  useEffect(() => {
    if (!mq || dockConvId) return;
    const on = (e: MediaQueryListEvent) => { setIsDesktop(e.matches); setInfoOpen(e.matches); };
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Tùy chọn riêng ───
  const pKey = useMemo(() => companyScopedKey(prefsKey(me)), [me]);
  const [prefs, setPrefs] = useState<ChatPrefs>(() => readPrefs(companyScopedKey(prefsKey(me))));
  const updatePrefs = (next: ChatPrefs) => { setPrefs(next); writePrefs(pKey, next); window.dispatchEvent(new CustomEvent('hl-chat-prefs-updated')); };
  const toggleMute = (id: string) => { const was = prefs.muted.includes(id); updatePrefs({ ...prefs, muted: toggleIn(prefs.muted, id) }); addToast({ title: was ? '🔔 Đã bật thông báo' : '🔕 Đã tắt thông báo', message: was ? 'Hội thoại này sẽ báo tin mới trở lại.' : 'Tin mới của hội thoại này không tính vào huy hiệu chưa đọc.', type: 'info' }); };
  // ⭐ Quan tâm: đánh dấu hội thoại cần theo dõi để lọc nhanh ở tab "Quan tâm" (thay cho nút ghim hội thoại)
  const toggleStar = (id: string) => { const was = isStarredConv({ id }, prefs); updatePrefs({ ...prefs, starred: toggleIn(prefs.starred || [], id) }); addToast({ title: was ? '☆ Đã bỏ quan tâm' : '⭐ Đã thêm vào Quan tâm', message: was ? 'Hội thoại không còn ở tab Quan tâm' : 'Xem nhanh ở tab Quan tâm', type: 'info' }); };

  // ─── Tab "Việc của tôi" (cột trái chuyển giữa Tin nhắn | Việc của tôi) ───
  const [leftMode, setLeftMode] = useState<'chat' | 'work'>('chat');
  const [workKey, setWorkKey] = useState<string | null>(null);
  const today = useMemo(() => todayYmd(), []);
  const workEntries = useMemo(() => buildWorkEntries({
    items: workItems, inbox: workInbox, tasks, me, today,
    onReceive: it => onReceiveWork?.(it), onOpenTask: id => onOpenWorkTask?.(id),
  }), [workItems, workInbox, tasks, me, today, onReceiveWork, onOpenWorkTask]);
  // Danh sách ở tab Việc của tôi = việc / đề xuất của tôi + các luồng người khác nhắn cho tôi về mục không nằm trong danh sách đó
  const talkEntries = useMemo(() => buildTalkEntries({ conversations, entries: workEntries, tasks, me, onOpenTask: id => onOpenWorkTask?.(id) }),
    [conversations, workEntries, tasks, me, onOpenWorkTask]);
  const listEntries = useMemo(() => [...workEntries, ...talkEntries], [workEntries, talkEntries]);
  // So theo mã luồng để mở được cả khi đi từ thông báo (chỉ biết mã hội thoại). Mục đã xử lý xong và chưa có trao đổi thì tự đóng.
  const workSel = useMemo(() => listEntries.find(e => e.key === workKey) || (workKey ? listEntries.find(e => workThreadId(e.key) === workThreadId(workKey)) : undefined) || null, [listEntries, workKey]);
  // Mục có thảo luận chưa đọc (luồng riêng của mục, không lẫn vào Tin nhắn thường)
  const workUnreadKeys = useMemo(() => {
    const unreadIds = new Set(conversations.filter(c => isWorkThreadId(c.id) && (c.unreadCount || 0) > 0).map(c => c.id));
    return new Set(listEntries.filter(e => unreadIds.has(workThreadId(e.key))).map(e => e.key));
  }, [conversations, listEntries]);

  // ─── Bộ lọc danh sách ───
  const [tab, setTab] = useState<ListTab>('all');
  const [category, setCategory] = useState<Category>('all');
  const [query, setQuery] = useState('');
  const [showCategory, setShowCategory] = useState(false);

  const selected = useMemo(() => conversations.find(c => c.id === selectedId) || null, [conversations, selectedId]);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [reloadTick, setReloadTick] = useState(0);   // bấm lại hội thoại đang mở → tải lại + đánh dấu đã đọc
  const empName = useCallback((id?: string) => employees.find(e => e.id === id)?.name || '', [employees]);
  const convName = useCallback((c: Conversation) => (c.type === 'personal' ? (empName(c.participantIds.find(i => i !== me)) || c.name) : c.name).replace('📁 ', ''), [empName, me]);
  const otherOf = (c: Conversation) => employees.find(e => e.id === c.participantIds.find(i => i !== me));

  const mine = useMemo(() => conversations.filter(c => c.participantIds.includes(me)), [conversations, me]);
  // Các dự án mà người dùng có nhóm chat — khóa chuỗi để effect bên dưới không chạy lại khi mảng đổi tham chiếu
  const actProjectKey = useMemo(() => Array.from(new Set(mine.map(projectIdOfConversation).filter(Boolean) as string[])).sort().join(','), [mine]);
  // Tải số hoạt động mới: lúc mở, mỗi 60 giây, khi quay lại cửa sổ, và khi vừa đánh dấu đã xem (chưa có realtime cho nhật ký)
  useEffect(() => {
    const ids = actProjectKey ? actProjectKey.split(',') : [];
    if (ids.length === 0) { setUnreadAct({}); return; }
    let alive = true;
    const refresh = () => { loadUnreadSummary(me, ids).then(r => { if (alive) setUnreadAct(r); }); };
    refresh();
    const timer = setInterval(refresh, 60000);
    window.addEventListener('focus', refresh);
    window.addEventListener('hl-project-seen', refresh);
    return () => { alive = false; clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('hl-project-seen', refresh); };
  }, [actProjectKey, me]);
  const listed = useMemo(() => sortConversations(filterConversations(conversations, { userId: me, tab, category, query, prefs, nameOf: convName }), prefs), [conversations, me, tab, category, query, prefs, convName]);
  // Số trên tab "Chưa đọc" chỉ đếm hội thoại thường — luồng "Việc của tôi" không nằm trong danh sách này (có chấm đỏ riêng ở nút Việc của tôi)
  const unreadTotal = useMemo(() => mine.filter(c => (c.unreadCount || 0) > 0 && !isWorkThreadId(c.id)).length, [mine]);

  // ─── Tải hội thoại + realtime ───
  useEffect(() => {
    let alive = true;
    (async () => { await loadConversationsFromCloud(me); if (alive) setConversations(getConversations()); })();
    const unsub = subscribeConversations(me, () => {
      if (!alive) return;
      const all = getConversations();
      setConversations(all);
      // Đang mở sẵn đúng hội thoại này mà có tin mới → đánh dấu đã đọc NGAY (trước đây tin tới trước khi số chưa đọc kịp cập nhật nên huy hiệu kẹt lại, bấm vào không hết)
      const sid = selectedIdRef.current; const cur = sid ? all.find(c => c.id === sid) : null;
      if (cur && (cur.unreadCount || 0) > 0 && document.visibilityState === 'visible') { markConversationRead(cur.id, me); markMessagesReadByUser(cur.id, me); }
    });
    const onVisible = () => { if (document.visibilityState === 'visible') loadConversationsFromCloud(me).then(() => alive && setConversations(getConversations())); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; unsub(); document.removeEventListener('visibilitychange', onVisible); };
  }, [me]);

  // Mở hội thoại theo yêu cầu từ nơi khác (thông báo, nhóm công trình…)
  useEffect(() => {
    if (!initialConversationId) return;
    // Luồng thảo luận "Việc của tôi" (bấm thông báo) → mở đúng tab Việc của tôi, không mở như hội thoại thường
    if (isWorkThreadId(initialConversationId)) { setLeftMode('work'); setWorkKey(initialConversationId.slice(WORK_CONV_PREFIX.length)); setMobileView('chat'); return; }
    const c = getConversations().find(x => x.id === initialConversationId);
    if (c) { setSelectedId(c.id); setPendingEmpId(null); setMobileView('chat'); }
  }, [initialConversationId]);

  // ─── Tin nhắn của hội thoại đang mở (cửa sổ 2 ngày, cuộn lên để tải thêm) ───
  const windowRef = useRef<string | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const loadingOlderRef = useRef(false);   // chặn gọi trùng (cuộn liên tục phát nhiều sự kiện trước khi state kịp đổi)
  const olderFailedRef = useRef(false);    // lượt tải tin cũ vừa lỗi → KHÔNG tự thử lại (tránh gọi dồn khi mất mạng); người dùng cuộn / bấm nút mới thử
  // Hội thoại đã tải xong lượt đầu — chỉ sau đó mới tự lấy thêm tin cũ cho đầy khung
  const [readyConv, setReadyConv] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const applyWindow = useCallback((msgs: ChatMessage[]) => {
    const cutoff = windowRef.current ? new Date(windowRef.current).getTime() : -Infinity;
    // tin đã thu hồi vẫn hiện dòng "Tin nhắn đã được thu hồi" như Zalo
    return msgs.filter(m => new Date(m.createdAt).getTime() >= cutoff);
  }, []);

  useEffect(() => {
    if (!selected) { setMessages([]); return; }
    if (!selected.participantIds.includes(me)) { setSelectedId(null); return; }
    const convId = selected.id;
    const latest = selected.lastMessageAt ? new Date(selected.lastMessageAt).getTime() : Date.now();
    const start = new Date(Math.min(Date.now() - TWO_DAYS, latest - TWO_DAYS)).toISOString();
    windowRef.current = start; setHasMoreOlder(true); setReadyConv(null);
    loadingOlderRef.current = false; olderFailedRef.current = false; setLoadingOlder(false);
    let alive = true;
    const refresh = (msgs?: ChatMessage[], kind?: 'insert' | 'update') => {
      if (!alive) return;
      setMessages(applyWindow(msgs || getMessages(convId)));
      // Sự kiện CẬP NHẬT (sửa/thu hồi/cảm xúc/đã xem) chỉ vẽ lại — không đánh dấu đã đọc lại (tránh vòng lặp ghi → sự kiện → ghi)
      if (kind !== 'update') { markConversationRead(convId, me); markMessagesReadByUser(convId, me); }
      setConversations(getConversations());
    };
    refresh();
    // Tải 2 bước: chữ trước (vẽ ngay), ảnh/tệp sau — mở hội thoại có ảnh vẫn nhanh
    // Cửa sổ 2 ngày có thể trống (nhóm dự án lâu không ai nhắn) nên KHÔNG kết luận "hết tin cũ" ở đây — để lượt tải tin cũ tự quyết
    loadMessagesProgressive(convId, { fromIso: start }, () => refresh(undefined, 'update')).then(() => { if (!alive) return; refresh(undefined, 'update'); setReadyConv(convId); markConversationRead(convId, me); markMessagesReadByUser(convId, me); });
    const unsub = subscribeMessages(convId, (msgs, kind) => {
      if (kind === 'insert') { const last = msgs[msgs.length - 1]; if (last) console.info('[Chat] tin mới qua realtime, trễ', Math.max(0, Date.now() - new Date(last.createdAt).getTime()), 'ms'); }
      refresh(msgs, kind);
    });
    // LƯỚI AN TOÀN: nếu kênh realtime chậm/rớt, cứ ~4 giây (khi đang xem tab) hỏi nhẹ tin mới hơn tin cuối đang có → tin không bao giờ trễ quá vài giây
    let polling = false;
    const timer = setInterval(async () => {
      if (polling || document.visibilityState !== 'visible') return;
      polling = true;
      try {
        const before = getMessages(convId); const lastAt = before[before.length - 1]?.createdAt || start;
        await loadMessagesProgressive(convId, { fromIso: lastAt });
        if (alive && getMessages(convId).length !== before.length) refresh();
      } finally { polling = false; }
    }, 4000);
    return () => { alive = false; unsub(); clearInterval(timer); };
  }, [selectedId, reloadTick]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Tự cuộn xuống cuối như Zalo ───
  // pinned = đang ở sát đáy (người dùng chưa cuộn lên xem tin cũ). Khi pinned: tin mới / ảnh tải xong làm khung cao thêm đều tự kéo xuống đáy.
  // Mở hội thoại khác luôn nhảy xuống cuối; tin của CHÍNH MÌNH vừa gửi cũng luôn xuống cuối.
  const pinnedRef = useRef(true);
  // Nút "xuống cuối" (như Zalo): hiện khi đã cuộn lên xa đáy; kèm số tin mới đến trong lúc đang xem tin cũ
  const [showJump, setShowJump] = useState(false);
  const [newWhileUp, setNewWhileUp] = useState(0);
  // Trong lúc cuộn mượt xuống đáy sau khi bấm nút, các sự kiện cuộn trung gian KHÔNG được coi là "người dùng rời đáy" (jumpLock), và cuối cùng chốt xuống đáy thật.
  const jumpLockUntil = useRef(0);
  const jumpToBottom = () => {
    pinnedRef.current = true; setShowJump(false); setNewWhileUp(0); jumpLockUntil.current = Date.now() + 800;
    const el = listRef.current; if (!el) return;
    if (el.scrollTo) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); else el.scrollTop = el.scrollHeight;
    setTimeout(() => { if (pinnedRef.current) toBottom(); }, 450);
  };
  const innerRef = useRef<HTMLDivElement>(null);
  const toBottom = () => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; };
  useEffect(() => { pinnedRef.current = true; setShowJump(false); setNewWhileUp(0); }, [selectedId]);
  const lastLenRef = useRef(0);
  const lastLenBefore = useRef(0);
  useEffect(() => {
    lastLenBefore.current = lastLenRef.current;
    const last = messages[messages.length - 1];
    const changed = messages.length !== lastLenRef.current;
    lastLenRef.current = messages.length;
    if (changed && (pinnedRef.current || last?.senderId === me)) { pinnedRef.current = true; setShowJump(false); setNewWhileUp(0); toBottom(); requestAnimationFrame(toBottom); }
    else if (changed && messages.length > 0 && lastLenBefore.current < messages.length) setNewWhileUp(n => n + 1);   // tin mới đến khi đang đọc tin cũ → đếm để hiện trên nút
  }, [messages.length, selectedId]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const inner = innerRef.current; if (!inner || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { if (pinnedRef.current) toBottom(); });   // ảnh/tệp tải xong làm cao thêm → vẫn dính đáy
    ro.observe(inner);
    return () => ro.disconnect();
  }, [selectedId, leftMode]);

  // Tải thêm tin cũ theo SỐ TIN (mỗi lượt 30 tin liền trước tin cũ nhất đang hiện) — không bị kẹt ở những khoảng ngày không ai nhắn
  const loadOlder = async () => {
    if (!selected || !windowRef.current || loadingOlderRef.current || !hasMoreOlder) return;
    const convId = selected.id;
    loadingOlderRef.current = true; setLoadingOlder(true);
    const el = listRef.current; const prevH = el?.scrollHeight ?? 0;
    const r = await loadOlderMessages(convId, windowRef.current);
    if (selectedIdRef.current !== convId) return;   // đã chuyển sang hội thoại khác trong lúc chờ → bỏ qua kết quả
    loadingOlderRef.current = false; setLoadingOlder(false);
    olderFailedRef.current = !r.ok;
    if (!r.ok) { addToast({ title: '⚠️ Chưa tải được tin cũ', message: 'Kiểm tra kết nối rồi bấm "Xem tin nhắn cũ hơn".', type: 'warning' }); return; }
    if (r.oldest) windowRef.current = r.oldest;
    setHasMoreOlder(r.hasMore); setMessages(applyWindow(getMessages(convId)));
    // Chỉnh vị trí theo chỗ ĐANG đọc lúc tải xong (không phải lúc bắt đầu tải) → bấm "xuống cuối" khi đang tải tin cũ không bị kéo ngược lại
    requestAnimationFrame(() => { if (!el) return; const t = scrollTopAfterPrepend({ pinned: pinnedRef.current, scrollTop: el.scrollTop, prevHeight: prevH, newHeight: el.scrollHeight }); if (t !== null) el.scrollTop = t; });
  };
  // Ít tin quá, khung chưa có thanh cuộn (không thể "cuộn lên" được) → tự lấy thêm tin cũ cho tới khi cuộn được hoặc hết
  useEffect(() => {
    const el = listRef.current;
    if (!el || !selected || readyConv !== selected.id || loadingOlder || !hasMoreOlder || olderFailedRef.current) return;
    if (el.clientHeight > 0 && el.scrollHeight <= el.clientHeight + 4) loadOlder();   // clientHeight = 0: khung đang ẩn (điện thoại đang ở danh sách)
  }, [readyConv, messages.length, hasMoreOlder, loadingOlder, mobileView]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Soạn tin ───
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<{ id: string; senderName: string; content: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [mention, setMention] = useState<string | null>(null);   // chuỗi đang gõ sau @
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const [sending, setSending] = useState(false);
  const avatarRef = useRef<HTMLInputElement>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);

  // Số tệp đang tải lên Storage — chặn nút Gửi cho đến khi xong để tin không đi thiếu tệp
  const [uploading, setUploading] = useState(0);
  // Đổi / gỡ ảnh đại diện NHÓM (thành viên nào của nhóm cũng đổi được, như Zalo): nén → tải lên kho → lưu vào dòng hội thoại, mọi người thấy ngay
  const changeGroupAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file || !selected || selected.type === 'personal') return;
    if (!file.type.startsWith('image/')) { addToast({ title: '⚠️ Chưa phải ảnh', message: 'Hãy chọn tệp ảnh (JPG, PNG…).', type: 'warning' }); return; }
    if (file.size > 10 * 1024 * 1024) { addToast({ title: '⚠️ Ảnh quá lớn', message: `"${file.name}" > 10MB`, type: 'warning' }); return; }
    setAvatarBusy(true);
    try {
      const url = await dbService.uploadConversationAvatar(selected.id, file);
      if (!url) { addToast({ title: '❌ Không tải được ảnh', message: 'Vui lòng thử lại sau.', type: 'error' }); return; }
      const ok = await updateConversationAvatar(selected.id, url);
      if (ok) { setConversations(getConversations()); addToast({ title: '✅ Đã đổi ảnh nhóm', message: 'Mọi thành viên sẽ thấy ảnh mới.', type: 'success' }); }
      else addToast({ title: '❌ Không lưu được ảnh nhóm', message: 'Vui lòng thử lại sau.', type: 'error' });
    } finally { setAvatarBusy(false); }
  };
  const removeGroupAvatar = async () => {
    if (!selected || selected.type === 'personal') return;
    setAvatarBusy(true);
    try { if (await updateConversationAvatar(selected.id, '')) { setConversations(getConversations()); addToast({ title: 'Đã gỡ ảnh nhóm', message: 'Nhóm trở về ảnh mặc định.', type: 'info' }); } }
    finally { setAvatarBusy(false); }
  };

  // Bản gốc (tệp cục bộ) của từng ảnh đang chờ gửi, để mở lại trình sửa mà không phải tải ảnh về (tránh lỗi CORS khi vẽ lại)
  const localImages = useRef(new Map<string, File>());
  const [imgEdit, setImgEdit] = useState<{ id: string; file: File } | null>(null);
  // Ảnh chụp màn hình có chữ → nén nhẹ tay hơn mặc định (1920px/0,8) để chữ không bị mờ
  const HQ_IMAGE = { maxEdge: 2560, quality: 0.92 };

  // Nhận danh sách tệp từ mọi nguồn (chọn tệp, dán Ctrl+V, kéo-thả): tải lên kho rồi đưa vào danh sách chờ gửi
  const addFiles = (files: File[], source: 'image' | 'file', hq = false) => {
    files.forEach((file, i) => {
      if (file.size > 10 * 1024 * 1024) { addToast({ title: '⚠️ File quá lớn', message: `"${file.name}" > 10MB`, type: 'warning' }); return; }
      const id = `att_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`;
      const isImg = source === 'image' && file.type.startsWith('image/');
      setUploading(n => n + 1);
      // Ảnh được nén rồi tải lên kho lưu trữ; trong tin chỉ giữ đường dẫn (không nhúng base64 làm nặng chat)
      dbService.uploadChatAttachment(selected?.id || 'new', file, hq ? HQ_IMAGE : undefined)
        .then(up => {
          if (isImg) localImages.current.set(id, file);
          setAttachments(prev => [...prev, { id, type: isImg ? 'image' : 'file', name: file.name, url: up.url, size: up.size, mimeType: up.mimeType }]);
        })
        .catch(() => addToast({ title: '⚠️ Không đọc được tệp', message: `"${file.name}"`, type: 'warning' }))
        .finally(() => setUploading(n => n - 1));
    });
  };
  const onFiles = (e: React.ChangeEvent<HTMLInputElement>, source: 'image' | 'file') => {
    addFiles(Array.from(e.target.files || []), source);
    e.target.value = '';
  };
  // Dán ảnh (Ctrl/Cmd+V) vào ô soạn tin, như ảnh chụp bằng phím tắt của hệ điều hành. Dán chữ thường thì để trình duyệt xử lý.
  const onPasteComposer = (e: React.ClipboardEvent) => {
    const imgs = Array.from(e.clipboardData?.files || []).filter(f => f.type.startsWith('image/'));
    if (!imgs.length) return;
    e.preventDefault();
    // Ảnh dán từ clipboard luôn tên "image.png" → đặt tên theo giờ để mỗi ảnh một tên
    addFiles(imgs.map((f, i) => new File([f], f.name && f.name !== 'image.png' ? f.name : screenshotName(new Date(Date.now() + i * 1000), (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')), { type: f.type })), 'image', true);
  };
  const onDropComposer = (e: React.DragEvent) => {
    const files = Array.from(e.dataTransfer?.files || []);
    if (!files.length) return;
    e.preventDefault();
    addFiles(files.filter(f => f.type.startsWith('image/')), 'image', true);
    addFiles(files.filter(f => !f.type.startsWith('image/')), 'file');
  };
  // ─── Chụp màn hình (kiểu Zalo): chụp xong mở trình sửa (sẵn công cụ Cắt); bấm Xong → ảnh vào danh sách chờ gửi ───
  const [shotMenu, setShotMenu] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [shot, setShot] = useState<File | null>(null);
  const takeShot = async (mode: 'page' | 'display') => {
    setShotMenu(false); setCapturing(true);
    try {
      await new Promise(r => setTimeout(r, 120));   // chờ menu đóng hẳn để không lọt vào ảnh chụp trang
      const f = mode === 'page' ? await capturePage() : await captureDisplay();
      if (f) setShot(f);
      else if (mode === 'page') addToast({ title: '⚠️ Không chụp được', message: 'Vui lòng thử lại.', type: 'warning' });
    } catch (e: any) {
      addToast({ title: '⚠️ Không chụp được màn hình', message: String(e?.message || 'Vui lòng thử lại.'), type: 'warning' });
    } finally { setCapturing(false); }
  };

  // Trình sửa ảnh trả về ảnh mới → tải lên và THAY ảnh cũ trong danh sách (giữ nguyên vị trí). Bản đã tải của ảnh cũ bị bỏ lại trong kho.
  const applyEditedImage = (id: string, file: File) => {
    setImgEdit(null);
    setUploading(n => n + 1);
    dbService.uploadChatAttachment(selected?.id || 'new', file, HQ_IMAGE)
      .then(up => {
        localImages.current.set(id, file);
        setAttachments(prev => prev.map(a => a.id === id ? { ...a, name: file.name, url: up.url, size: up.size, mimeType: up.mimeType } : a));
      })
      .catch(() => addToast({ title: '⚠️ Không lưu được ảnh đã sửa', message: 'Ảnh gốc vẫn được giữ.', type: 'warning' }))
      .finally(() => setUploading(n => n - 1));
  };

  const send = async (override?: string) => {
    const body = (override ?? text).trim();
    if (editing) {
      if (!body) return;
      await updateMessage(selected!.id, editing.id, body);
      setMessages(applyWindow(getMessages(selected!.id))); setEditing(null); setText(''); return;
    }
    if (!body && attachments.length === 0) return;
    if (sending || uploading > 0) return;   // còn tệp đang tải lên → chờ xong
    setSending(true);
    try {
      let conv = selected;
      if (!conv && pendingEmpId) {
        const emp = employees.find(e => e.id === pendingEmpId); if (!emp) return;
        conv = await getOrCreatePersonalConversation(me, emp.id, currentUser.name, emp.name);
        setSelectedId(conv.id); setPendingEmpId(null); setConversations(getConversations());
      }
      if (!conv) return;
      const names: string[] = []; const re = /@([^\s,.:;!?]+)/g; let m;
      while ((m = re.exec(body)) !== null) if (!names.includes(m[1])) names.push(m[1]);
      const convId = conv.id;
      // Hiện tin của mình và xóa ô soạn NGAY (như Zalo) — việc ghi lên máy chủ chạy sau, không bắt người dùng chờ
      await addMessage({
        conversationId: convId, senderId: me, senderName: currentUser.name, senderRole: currentUser.role || 'member',
        content: body || (attachments[0] ? `📎 ${attachments[0].name}` : ''), attachments: attachments.length ? [...attachments] : undefined,
        replyTo: replyTo ?? undefined, mentions: names.length ? names : undefined,
      }, () => {
        setMessages(applyWindow(getMessages(convId))); setConversations(getConversations());
        setText(''); setAttachments([]); setReplyTo(null); setMention(null); setEmojiOpen(false);
        setSending(false);   // cho phép gõ và gửi tin kế tiếp ngay, không chờ máy chủ
      });
      setConversations(getConversations());
    } finally { setSending(false); }
  };

  // ─── Việc trong chat: gửi thẻ việc/đề xuất, tạo công việc từ tin nhắn ───
  const [sendWorkOpen, setSendWorkOpen] = useState(false);
  const [createFrom, setCreateFrom] = useState<ChatMessage | null>(null);
  /** Hội thoại đang mở; nếu mới chọn người (chưa có hội thoại) thì tạo luôn. */
  const ensureConv = async (): Promise<Conversation | null> => {
    if (selected) return selected;
    if (!pendingEmpId) return null;
    const emp = employees.find(e => e.id === pendingEmpId); if (!emp) return null;
    const c = await getOrCreatePersonalConversation(me, emp.id, currentUser.name, emp.name);
    setSelectedId(c.id); setPendingEmpId(null); setConversations(getConversations());
    return c;
  };
  const pushCard = async (conv: Conversation, entity: { type: any; id: string }, card: any, lead: string) => {
    await addMessage({
      conversationId: conv.id, senderId: me, senderName: currentUser.name, senderRole: currentUser.role || 'member',
      content: lead, relatedEntity: { ...entity, card },
    });
    setMessages(applyWindow(getMessages(conv.id))); setConversations(getConversations());
  };
  /** "Gửi việc vào hội thoại": đưa 1 việc/đề xuất của tôi vào hội thoại dưới dạng thẻ có nút xử lý. */
  const sendWorkCard = async (e: (typeof workEntries)[number]) => {
    setSendWorkOpen(false);
    const conv = await ensureConv(); if (!conv) return;
    const { card, entity } = cardOfEntry(e);
    await pushCard(conv, entity, card, `📌 ${e.chip}: ${e.title}`);
  };
  /** "Tạo công việc từ tin nhắn": tạo công việc thật, rồi gửi thẻ việc vào hội thoại (và nhắn riêng người nhận nếu họ không ở trong hội thoại này). */
  const createTaskFromMessage = async (v: NewTaskInput) => {
    if (!onCreateTask) return;
    // Chốt quyền lần nữa lúc tạo (hộp thoại đã lọc dự án, đây là lớp bảo vệ cuối)
    if (v.projectId && !canCreateTaskIn(v.projectId)) {
      addToast({ title: '⛔ Không có quyền', message: 'Tài khoản của bạn không có quyền TẠO công việc trong dự án này.', type: 'error' });
      return;
    }
    setCreateFrom(null);
    const conv = await ensureConv(); if (!conv) return;
    const n = tasks.length + 1;
    const task: Task = {
      id: `task_${Date.now()}`, code: `CV-${n < 10 ? `00${n}` : n < 100 ? `0${n}` : n}`, projectId: v.projectId,
      // Công việc thuộc dự án → xếp vào đúng giai đoạn (cột Kanban) hiện tại của dự án, như khi tạo công việc ở màn hình dự án
      columnId: v.projectId ? projects.find(p => p.id === v.projectId)?.kanbanColumnId : undefined, name: v.name,
      description: createFrom?.content ? `Tạo từ tin nhắn của ${createFrom.senderName}: ${createFrom.content}`.slice(0, 500) : '',
      assignerId: me, assigneeId: v.assigneeId, department: '', deadline: v.deadline, priority: v.priority || 'medium', status: 'todo', completionRate: 0,
      notes: v.note,
      approvals: [],
      workLogs: [{ id: `wl_init_${Date.now()}`, actorId: me, actorName: currentUser.name, action: 'Khởi tạo công việc từ tin nhắn.', timestamp: new Date().toISOString() }],
    };
    await onCreateTask(task);
    const assignee = employees.find(e => e.id === v.assigneeId);
    const proj = projects.find(p => p.id === v.projectId)?.name;
    const card = { kind: 'task' as const, key: `task:${task.id}`, title: task.name, sub: `${assignee?.name || ''}${proj ? ` · ${proj}` : ''} · hạn ${v.deadline.slice(8, 10)}/${v.deadline.slice(5, 7)}`, chip: 'Công việc' };
    await pushCard(conv, { type: 'task', id: task.id }, card, MT.giaoViec({ task: task.name, assignee: assignee?.name, deadline: v.deadline, project: proj }));
    // Người nhận việc chưa có trong hội thoại này → nhắn riêng để họ thấy ngay (cùng cách giao việc ở menu Công việc)
    if (assignee && v.assigneeId !== me && !conv.participantIds.includes(v.assigneeId)) {
      sendApprovalDirectMessage({ senderId: me, senderName: currentUser.name, senderRole: currentUser.role, recipientId: assignee.id, recipientName: assignee.name,
        content: MT.giaoViec({ task: task.name, deadline: v.deadline, project: proj }), relatedEntity: { type: 'task', id: task.id } });
    }
    addToast({ title: '✅ Đã tạo công việc', message: `"${task.name}" đã được giao${assignee ? ` cho ${assignee.name}` : ''}.`, type: 'success' });
  };

  /** Quyền TẠO công việc trong 1 dự án — đúng quyền "Tạo công việc" (createTask) của Quyền Dự Án, như màn hình dự án. */
  const canCreateTaskIn = (projectId: string) => {
    const pj = projects.find(p => p.id === projectId);
    return !!pj && canProjectAction('createTask', currentUser, pj as any, undefined, loadProjectPermissions());
  };
  /** Dự án của hội thoại đang mở (nhóm chat công trình có thể chỉ có mã dạng conv_project_<mã> mà không có trường projectId). */
  const convProjectId = selected ? projectIdOfConversation(selected as any) : undefined;
  /** Dự án được chọn trong hộp "Tạo công việc": chỉ những dự án người dùng có quyền tạo việc (còn lại không cho chọn). */
  const creatableProjects = useMemo(() => projects.filter(p => canCreateTaskIn(p.id)), [projects, currentUser]);   // eslint-disable-line react-hooks/exhaustive-deps
  /** Hiện mục "Tạo công việc" trong menu tin nhắn: nhóm chat dự án → phải có quyền tạo việc ở CHÍNH dự án đó; hội thoại khác → như trước (việc nội bộ). */
  const canCreateTaskHere = !convProjectId || canCreateTaskIn(convProjectId);

  /** "Thêm nhiệm vụ" ngay trên thẻ công việc trong chat: tạo nhiệm vụ THẬT (Task.missions) rồi báo vào hội thoại + nhắn riêng người phụ trách nếu họ chưa ở trong hội thoại. */
  const addMissionFromCard = async (task: Task, v: NewMissionInput): Promise<boolean> => {
    if (!onUpdateTask) return false;
    const mission: SubTaskMission = {
      id: `mission_${Date.now()}`, name: v.name, memberIds: [v.assigneeId], mainAssigneeId: v.assigneeId,
      status: 'todo', workReports: '', evidence: '', createdAt: new Date().toISOString(),
      // Hạn rỗng → thừa hưởng hạn công việc (cùng quy tắc form "Tạo nhiệm vụ")
      deadline: v.deadline ? new Date(v.deadline).toISOString() : (task.deadline || new Date().toISOString()),
    };
    // Chỉ GỬI THÊM 1 nhiệm vụ mới (App chỉ upsert phần có mặt) — an toàn dù danh sách cục bộ đang cũ
    const ok = await onUpdateTask(task.id, { missions: [...(task.missions || []), mission] });
    if ((ok as any) === false) return false;
    const conv = selected;
    const assignee = employees.find(e => e.id === v.assigneeId);
    if (conv) {
      await addMessage({
        conversationId: conv.id, senderId: me, senderName: currentUser.name, senderRole: currentUser.role || 'member',
        content: MT.nk.taoNhiemVu({ mission: mission.name, task: task.name }), relatedEntity: { type: 'task', id: task.id },
      });
      setMessages(applyWindow(getMessages(conv.id))); setConversations(getConversations());
    }
    if (assignee && v.assigneeId !== me && !(conv?.participantIds || []).includes(v.assigneeId)) {
      sendApprovalDirectMessage({ senderId: me, senderName: currentUser.name, senderRole: currentUser.role, recipientId: assignee.id, recipientName: assignee.name,
        content: MT.nk.taoNhiemVu({ mission: mission.name, task: task.name }), relatedEntity: { type: 'task', id: task.id } });
    }
    addToast({ title: '✅ Đã thêm nhiệm vụ', message: `"${mission.name}" đã giao${assignee ? ` cho ${assignee.name}` : ''}.`, type: 'success' });
    return true;
  };
  /** Người dùng có được thêm nhiệm vụ vào công việc này không — dùng đúng quyền "Quản lý nhiệm vụ con" của ma trận quyền công việc. */
  const canAddMission = (task: Task) => {
    const pj = projects.find(p => p.id === task.projectId);
    return canDoTaskAction(currentUser, task, pj as any, 'manageSubTask', loadTaskPermissionMatrix());
  };

  const onTextChange = (v: string) => {
    setText(v);
    const m = /@([^\s@]*)$/.exec(v);
    setMention(m && (selected?.type !== 'personal') ? m[1] : null);
  };
  const mentionCandidates = useMemo(() => {
    if (mention === null || !selected) return [];
    const q = mention.toLowerCase();
    return selected.participantIds.filter(id => id !== me).map(id => employees.find(e => e.id === id)).filter((e): e is Employee => !!e && e.name.toLowerCase().includes(q)).slice(0, 6);
  }, [mention, selected, employees, me]);
  const pickMention = (e: Employee) => { setText(prev => prev.replace(/@([^\s@]*)$/, `@${e.name.replace(/\s+/g, '')} `)); setMention(null); };

  // ─── Thao tác trên tin ───
  const [menuFor, setMenuFor] = useState<string | null>(null);
  // Menu "⋯" mở LÊN trên (mặc định) hay XUỐNG dưới: tin sát mép trên khung thì mở xuống, kẻo menu bị khung cuộn cắt mất (menu cao ~300px)
  const [menuDown, setMenuDown] = useState(false);
  const toggleMenu = (e: React.MouseEvent<HTMLElement>, id: string) => {
    if (menuFor === id) { setMenuFor(null); return; }
    const list = listRef.current;
    if (list) { const b = e.currentTarget.getBoundingClientRect(), l = list.getBoundingClientRect(); const above = b.top - l.top, below = l.bottom - b.bottom; setMenuDown(above < 320 && below > above); }
    setMenuFor(id);
  };
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [pinsOpen, setPinsOpen] = useState(false);
  // Menu mở bằng chuột phải (máy tính), bảng thao tác mở bằng nhấn giữ (điện thoại), thanh cảm xúc khi rê chuột
  const [ctxMenu, setCtxMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const [reactFor, setReactFor] = useState<string | null>(null);
  const composerRef = useRef<HTMLInputElement>(null);
  const closeMenus = () => { setMenuFor(null); setCtxMenu(null); setSheetFor(null); setReactFor(null); };
  useEffect(() => { closeMenus(); }, [selectedId]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Bấm ra ngoài hoặc nhấn Esc → đóng menu
  useEffect(() => {
    if (!menuFor && !ctxMenu && !sheetFor) return;
    const onDown = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.('[data-msg-popup]')) { setMenuFor(null); setCtxMenu(null); } };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeMenus(); };
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menuFor, ctxMenu, sheetFor]);   // eslint-disable-line react-hooks/exhaustive-deps

  /** Trả lời 1 tin: gắn trích dẫn rồi đặt con trỏ vào ô soạn (đang sửa tin khác thì bỏ chế độ sửa). */
  const startReply = (m: ChatMessage) => {
    closeMenus();
    if (editing) { setEditing(null); setText(''); }
    setReplyTo({ id: m.id, senderName: m.senderName, content: m.content });
    composerRef.current?.focus();
  };
  const react = async (m: ChatMessage, emoji: string) => { closeMenus(); await toggleMessageReaction(selected!.id, m.id, me, emoji); setMessages(applyWindow(getMessages(selected!.id))); };
  const pinMsg = async (m: ChatMessage) => { closeMenus(); await togglePinMessage(selected!.id, m.id); setMessages(applyWindow(getMessages(selected!.id))); addToast({ title: m.pinned ? '📌 Đã bỏ ghim' : '📌 Đã ghim tin nhắn', message: '', type: 'info' }); };
  const recall = async (m: ChatMessage) => { closeMenus(); if (!confirm('Thu hồi tin nhắn này với mọi người?')) return; await softDeleteMessage(selected!.id, m.id); setMessages(applyWindow(getMessages(selected!.id))); setConversations(getConversations()); };
  const copyMsg = async (m: ChatMessage) => { closeMenus(); try { await navigator.clipboard.writeText(m.content); addToast({ title: '📋 Đã sao chép', message: '', type: 'info' }); } catch { /* bỏ qua */ } };

  // Cử chỉ chạm trên điện thoại (xem hooks/useMessageGestures): nhấn giữ → bảng thao tác, vuốt ngang → trả lời, chạm 2 lần → tim
  const gestures = useMessageGestures<ChatMessage>({
    longPress: m => { closeMenus(); setSheetFor(m.id); },
    reply: startReply,
    doubleTap: m => { react(m, '❤️'); },
  });
  /** Chuột phải (máy tính) → menu thao tác ngay tại con trỏ; sự kiện do nhấn giữ trên Android → mở bảng thao tác như điện thoại. */
  const onMsgContextMenu = (e: React.MouseEvent, m: ChatMessage) => {
    const t = e.target as HTMLElement;
    if (m.deleted || t.closest('input,textarea,select')) return;
    if (gestures.isTouchContext()) { e.preventDefault(); gestures.fireLongPress(m); return; }
    // Trên liên kết / ảnh, hoặc đang bôi đen chữ → giữ menu của trình duyệt (mở tab mới, lưu ảnh, sao chép đoạn đã chọn)
    if (t.closest('a,img') || window.getSelection?.()?.toString()) return;
    e.preventDefault(); closeMenus(); setCtxMenu({ id: m.id, x: e.clientX, y: e.clientY });
  };

  // Chuyển tiếp tin sang các hội thoại khác (tin được gửi như tin của bạn, giữ nguyên nội dung và tệp đính kèm)
  const [fwdTargets, setFwdTargets] = useState<string[]>([]);
  const doForward = async () => {
    if (!forwardMsg || fwdTargets.length === 0) return;
    for (const id of fwdTargets) {
      await addMessage({ conversationId: id, senderId: me, senderName: currentUser.name, senderRole: currentUser.role || 'member', content: forwardMsg.content, attachments: forwardMsg.attachments });
    }
    setConversations(getConversations());
    addToast({ title: '↪ Đã chuyển tiếp', message: `Đã gửi tới ${fwdTargets.length} hội thoại`, type: 'success' });
    setForwardMsg(null); setFwdTargets([]);
  };

  // Mở thực thể liên quan trong tin (công việc, duyệt…)
  const openRelated = (m: ChatMessage) => {
    const re = m.relatedEntity; if (!re) return;
    if (re.type === 'task') window.dispatchEvent(new CustomEvent('hl-open-task', { detail: { taskId: re.id } }));
    else if (re.type === 'mission') { const t = tasks.find(x => x.missions?.some(mm => mm.id === re.id)); if (t) window.dispatchEvent(new CustomEvent('hl-open-task', { detail: { taskId: t.id } })); }
    else if (re.type === 'project') window.dispatchEvent(new CustomEvent('hl-open-conversation', { detail: { conversationId: `conv_project_${re.id}` } }));
    else window.dispatchEvent(new CustomEvent('hl-open-approval', { detail: { kind: re.type, id: re.id } }));
  };

  // ─── Hộp thoại: nhắn mới, tạo nhóm, thêm thành viên ───
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState(''); const [groupMembers, setGroupMembers] = useState<string[]>([]);
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [contactQ, setContactQ] = useState('');
  const contacts = useMemo(() => employees.filter(e => e.id !== me && e.hasSystemAccount && (!contactQ.trim() || e.name.toLowerCase().includes(contactQ.toLowerCase()))), [employees, me, contactQ]);
  const openDirect = (emp: Employee) => {
    const ex = conversations.find(c => c.type === 'personal' && c.participantIds.includes(me) && c.participantIds.includes(emp.id));
    if (ex) { setSelectedId(ex.id); setPendingEmpId(null); } else { setSelectedId(null); setPendingEmpId(emp.id); setMessages([]); }
    setMobileView('chat'); setNewChatOpen(false); setContactQ('');
  };
  const createGroup = async () => {
    if (!groupName.trim()) { addToast({ title: '⚠️ Thiếu tên nhóm', message: 'Vui lòng nhập tên nhóm', type: 'warning' }); return; }
    if (groupMembers.length < 1) { addToast({ title: '⚠️ Thiếu thành viên', message: 'Cần ít nhất 1 thành viên khác', type: 'warning' }); return; }
    const conv = await createGroupConversation(groupName.trim(), [me, ...groupMembers], me);
    setConversations(getConversations()); setGroupOpen(false); setGroupName(''); setGroupMembers([]); setSelectedId(conv.id); setMobileView('chat');
    addToast({ title: '✅ Đã tạo nhóm', message: `Nhóm "${conv.name}" đã được tạo`, type: 'success' });
  };
  const addMember = async (empId: string) => { if (!selected) return; await addMemberToConversation(selected.id, empId); setConversations(getConversations()); setAddMemberOpen(false); };
  const deleteConv = async () => {
    if (!selected) return;
    if (selected.type === 'task') { addToast({ title: '🔒 Không thể xóa', message: 'Nhóm này liên kết với Công việc, chỉ xóa khi Công việc bị xóa', type: 'warning' }); return; }
    if (selected.type === 'group' && selected.createdBy !== me && !isRoleAdmin(me)) { addToast({ title: '⛔ Không đủ quyền', message: 'Chỉ người tạo nhóm hoặc Admin mới được xóa hội thoại nhóm này.', type: 'warning' }); return; }
    if (!confirm(`Xóa toàn bộ cuộc trò chuyện "${convName(selected)}"?`)) return;
    await deleteConversation(selected.id); setSelectedId(null); setConversations(getConversations()); setMobileView('list');
  };
  const markAllRead = async () => { for (const c of mine.filter(x => (x.unreadCount || 0) > 0)) await markConversationRead(c.id, me); setConversations(getConversations()); setShowCategory(false); };

  // ─── Dữ liệu dẫn xuất cho khung chat/thông tin ───
  const pins = useMemo(() => pinnedMessages(messages), [messages]);
  const media = useMemo(() => collectMedia(messages), [messages]);
  const links = useMemo(() => extractLinks(messages), [messages]);
  const searchHits = useMemo(() => (selected && searchQ.trim() ? searchMessagesInConversation(getMessages(selected.id), searchQ.trim()) : []), [selected, searchQ, messages]);
  const lastMine = useMemo(() => [...messages].reverse().find(m => m.senderId === me && !m.deleted), [messages, me]);
  const jumpTo = (id: string) => { rootRef.current?.querySelector(`[id="zmsg-${id}"]`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' }); };
  const mutedSel = selected ? prefs.muted.includes(selected.id) : false;

  const statusLine = (c: Conversation) => {
    if (c.type === 'personal') { const o = otherOf(c); return isOnline(o?.id) ? 'Đang hoạt động' : formatLastSeen(getLastSeen(o?.id)); }
    return `${new Set(c.participantIds).size} thành viên${categoryOf(c) === 'project' ? ' · Nhóm dự án' : categoryOf(c) === 'task' ? ' · Nhóm công việc' : ''}`;
  };
  const previewOf = (c: Conversation) => {
    // Nhóm dự án chưa có tin thảo luận (các tin hệ thống đã chuyển sang Nhật ký dự án) cũng hiện "Chưa có tin nhắn" thay vì "Nhóm mới tạo"
    const lm = c.lastMessage; if (!lm) return c.type === 'personal' || categoryOf(c) === 'project' ? 'Chưa có tin nhắn' : 'Nhóm mới tạo';
    const body = lm.deleted ? 'Tin nhắn đã được thu hồi' : lm.content;
    const who = lm.senderId === me ? 'Bạn: ' : c.type === 'personal' ? '' : `${(lm.senderName || '').split(' ').pop()}: `;
    return `${who}${body}`;
  };

  const renderContent = (content: string) => {
    const parts: React.ReactNode[] = []; const re = /@([^\s,.:;!?]+)/g; let last = 0, m;
    while ((m = re.exec(content)) !== null) { if (m.index > last) parts.push(content.slice(last, m.index)); parts.push(<span key={m.index} className="text-[#0d47c9] font-semibold">@{m[1]}</span>); last = m.index + m[0].length; }
    if (last < content.length) parts.push(content.slice(last));
    return parts;
  };

  // ─── Giao diện ───
  const showList = mobileView === 'list';
  const showChat = mobileView === 'chat';
  const inChat = !!selected || !!pendingEmpId;
  const pendingEmp = pendingEmpId ? employees.find(e => e.id === pendingEmpId) : null;

  // ─── Các thao tác trên 1 tin — DÙNG CHUNG cho menu "⋯", menu chuột phải và bảng thao tác điện thoại để ba nơi luôn giống nhau ───
  type MsgAction = { key: string; label: string; short: string; Icon: typeof Pin; run: () => void; strong?: boolean; danger?: boolean };
  /** withQuick: kèm Trả lời / Chuyển tiếp (menu "⋯" không cần vì đã có nút riêng bên cạnh tin). */
  const actionsOf = (m: ChatMessage, withQuick: boolean): MsgAction[] => {
    const mineMsg = m.senderId === me;
    const list: (MsgAction | false)[] = [
      withQuick && { key: 'reply', label: 'Trả lời', short: 'Trả lời', Icon: CornerUpLeft, run: () => startReply(m) },
      withQuick && { key: 'forward', label: 'Chuyển tiếp', short: 'Chuyển tiếp', Icon: Forward, run: () => { closeMenus(); setForwardMsg(m); setFwdTargets([]); } },
      { key: 'pin', label: m.pinned ? 'Bỏ ghim tin nhắn' : 'Ghim tin nhắn', short: m.pinned ? 'Bỏ ghim' : 'Ghim', Icon: Pin, run: () => pinMsg(m) },
      !!(onCreateTask && canCreateTaskHere && m.content && !m.relatedEntity?.card) && { key: 'createtask', label: 'Tạo công việc từ tin nhắn', short: 'Tạo công việc', Icon: ClipboardList, strong: true, run: () => { closeMenus(); setCreateFrom(m); } },
      workEntries.length > 0 && { key: 'sendwork', label: 'Gửi việc vào hội thoại', short: 'Gửi việc', Icon: Paperclip, strong: true, run: () => { closeMenus(); setSendWorkOpen(true); } },
      { key: 'copy', label: 'Sao chép', short: 'Sao chép', Icon: Copy, run: () => copyMsg(m) },
      mineMsg && !m.attachments?.length && { key: 'edit', label: 'Chỉnh sửa', short: 'Chỉnh sửa', Icon: Edit3, run: () => { closeMenus(); setReplyTo(null); setEditing({ id: m.id, text: m.content }); setText(m.content); composerRef.current?.focus(); } },
      mineMsg && { key: 'recall', label: 'Thu hồi', short: 'Thu hồi', Icon: Trash2, danger: true, run: () => recall(m) },
    ];
    return list.filter(Boolean) as MsgAction[];
  };
  /** Thân menu thả xuống (máy tính): hàng cảm xúc nhanh + các thao tác. */
  const menuBody = (m: ChatMessage, withQuick: boolean) => (<>
    <div className="flex justify-around px-2 py-1.5 border-b border-slate-100">{QUICK_EMOJIS.map(e => <button key={e} type="button" onClick={() => react(m, e)} className="text-lg hover:scale-125 transition cursor-pointer" aria-label={`Thả ${e}`}>{e}</button>)}</div>
    {actionsOf(m, withQuick).map(a => <button key={a.key} type="button" role="menuitem" onClick={a.run} data-testid={`zalo-menu-${a.key}`}
      className={`w-full text-left px-3 py-1.5 text-[13px] flex items-center gap-2 cursor-pointer ${a.strong ? 'bg-[#e8efff] text-[#0d47c9] font-bold hover:bg-[#d6e2ff]' : a.danger ? 'text-rose-600 hover:bg-rose-50' : 'hover:bg-slate-50'}`}><a.Icon className="w-4 h-4" />{a.label}</button>)}
  </>);
  const ctxMsg = ctxMenu ? messages.find(m => m.id === ctxMenu.id) : undefined;
  const sheetMsg = sheetFor ? messages.find(m => m.id === sheetFor) : undefined;

  const infoPanel = selected && (
    <aside className="bg-white border-l border-slate-200 overflow-y-auto min-h-0 h-full" data-testid="zalo-info">
      <div className="text-center font-bold py-3.5 border-b border-slate-100 flex items-center justify-center relative">Thông tin hội thoại
        <button type="button" onClick={() => setInfoOpen(false)} className={`${dock ? '' : 'lg:hidden '}absolute right-3 text-slate-500`} aria-label={dock ? 'Đóng thông tin' : 'Đóng'}><X className="w-5 h-5" /></button>
      </div>
      <div className="flex flex-col items-center gap-1 pt-4 pb-1 px-3">
        <ConvAvatar conv={selected} employees={employees} me={me} size={64} />
        {selected.type !== 'personal' && (
          <div className="flex items-center gap-3 text-[12px]" data-testid="zalo-avatar-actions">
            <button type="button" onClick={() => avatarRef.current?.click()} disabled={avatarBusy} data-testid="zalo-change-avatar" className="font-bold text-[#0d47c9] cursor-pointer disabled:opacity-50">{avatarBusy ? 'Đang tải…' : 'Đổi ảnh nhóm'}</button>
            {isAvatarImage(selected.avatar) && !avatarBusy && <button type="button" onClick={removeGroupAvatar} data-testid="zalo-remove-avatar" className="font-semibold text-slate-500 cursor-pointer">Gỡ ảnh</button>}
            <input ref={avatarRef} type="file" accept="image/*" hidden onChange={changeGroupAvatar} data-testid="zalo-avatar-input" />
          </div>)}
        <b className="text-[15px] text-center">{convName(selected)}</b>
        {selected.type === 'personal' && otherOf(selected)?.position && <small className="text-slate-500">{otherOf(selected)?.position}</small>}
      </div>
      <div className="grid grid-cols-3 gap-1 px-3 pt-2 pb-4 text-center text-[11.5px] text-slate-600">
        <button type="button" onClick={() => toggleMute(selected.id)} className="cursor-pointer" data-testid="zalo-mute"><span className={`mx-auto mb-1 grid place-items-center w-9 h-9 rounded-xl ${mutedSel ? 'bg-[#e8efff] text-[#0d47c9]' : 'bg-slate-100'}`}>{mutedSel ? <BellOff className="w-4 h-4" /> : <Bell className="w-4 h-4" />}</span>{mutedSel ? 'Bật thông báo' : 'Tắt thông báo'}</button>
        <button type="button" onClick={() => toggleStar(selected.id)} className="cursor-pointer" data-testid="zalo-star" aria-pressed={isStarredConv(selected, prefs)}><span className={`mx-auto mb-1 grid place-items-center w-9 h-9 rounded-xl ${isStarredConv(selected, prefs) ? 'bg-amber-100 text-amber-500' : 'bg-slate-100'}`}><Star className="w-4 h-4" fill={isStarredConv(selected, prefs) ? 'currentColor' : 'none'} /></span>{isStarredConv(selected, prefs) ? 'Bỏ quan tâm' : 'Quan tâm'}</button>
        <button type="button" onClick={() => (selected.type === 'personal' ? (setGroupMembers([otherOf(selected)?.id || '']), setGroupOpen(true)) : setAddMemberOpen(true))} className="cursor-pointer"><span className="mx-auto mb-1 grid place-items-center w-9 h-9 rounded-xl bg-slate-100"><UserPlus className="w-4 h-4" /></span>{selected.type === 'personal' ? 'Tạo nhóm' : 'Thêm thành viên'}</button>
      </div>
      {(selected.projectId || selected.taskId) && (
        <div className="mx-3 mb-3 px-3.5 py-3 border border-slate-200 rounded-2xl">
          <div className="font-extrabold text-[13px] text-slate-800 mb-1.5">{selected.taskId ? 'Công việc liên quan' : 'Dự án'}</div>
          {selected.taskId ? (
            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('hl-open-task', { detail: { taskId: selected.taskId } }))} className="text-[12px] font-bold text-[#0d47c9] bg-[#e8efff] border border-[#bcd0ff] rounded-lg px-3 py-1.5 cursor-pointer">Mở công việc</button>
          ) : (() => {
            // Mở thẳng chi tiết công trình — chỉ khi người dùng được vào phân hệ dự án đó (phân quyền do App kiểm); không thì nút bị khóa kèm lý do
            const pid = selected.projectId || String(selected.id).replace('conv_project_', '');
            const allowed = canOpenProject ? canOpenProject(pid) : true;
            return allowed
              ? <button type="button" onClick={() => onOpenProject ? onOpenProject(pid) : onNavigateTab?.('projects-construction')} className="text-[12px] font-bold text-[#0d47c9] bg-[#e8efff] border border-[#bcd0ff] rounded-lg px-3 py-1.5 cursor-pointer" data-testid="zalo-open-project">Mở dự án</button>
              : <span className="inline-block text-[12px] font-semibold text-slate-500 bg-slate-100 border border-slate-200 rounded-lg px-3 py-1.5" data-testid="zalo-open-project-denied" title="Bạn không có quyền xem dự án này hoặc dự án không còn tồn tại">Bạn không có quyền xem dự án này</span>;
          })()}
          {/* Nhật ký dự án — mọi thành viên nhóm chat theo dõi được (kể cả người không có quyền mở dự án) */}
          {!selected.taskId && (
            <button type="button" onClick={() => setActivityPid(selected.projectId || String(selected.id).replace('conv_project_', ''))}
              className="relative ml-2 text-[12px] font-bold text-slate-700 bg-white border border-slate-300 rounded-lg px-3 py-1.5 cursor-pointer" data-testid="zalo-open-activity">🕘 Nhật ký dự án
              {(unreadAct[selected.projectId || String(selected.id).replace('conv_project_', '')]?.count || 0) > 0 && <span className="absolute -top-2 -right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-[11px] font-bold grid place-items-center" style={{ color: '#ffffff' }} data-testid="zalo-activity-badge">{Math.min(unreadAct[selected.projectId || String(selected.id).replace('conv_project_', '')].count, 99)}{unreadAct[selected.projectId || String(selected.id).replace('conv_project_', '')].count > 99 ? '+' : ''}</span>}</button>
          )}
          {/* Thẻ "Hôm nay": dòng thời gian thu nhỏ các hoạt động của Nhật ký trong ngày; "Xem thêm" mở khung Nhật ký */}
          {!selected.taskId && (() => { const pid = selected.projectId || String(selected.id).replace('conv_project_', ''); return <ProjectTodayCard projectId={pid} onOpen={() => setActivityPid(pid)} />; })()}
        </div>
      )}
      {selected.type !== 'personal' && (
        <div className="mx-3 mb-3 px-3.5 py-3 border border-slate-200 rounded-2xl" data-testid="zalo-members">
          <div className="font-extrabold text-[13px] text-slate-800 mb-2">Thành viên ({new Set(selected.participantIds).size})</div>
          {Array.from(new Set(selected.participantIds)).slice(0, 8).map(id => { const e = employees.find(x => x.id === id); return (
            <div key={id} className="flex items-center gap-2.5 my-1.5 text-[13px]"><UserAvatar employee={e || null} name={e?.name || id} size="sm" noRing /><span className="truncate">{e?.name || id}{id === me ? ' (Bạn)' : ''}</span>{isOnline(id) && <i className="w-2 h-2 rounded-full bg-emerald-500 ml-auto" />}</div>); })}
        </div>
      )}
      <div className="mx-3 mb-3 px-3.5 py-3 border border-slate-200 rounded-2xl" data-testid="zalo-media">
        <div className="font-extrabold text-[13px] text-slate-800 mb-2">Ảnh/Video</div>
        {media.images.length === 0 ? <small className="text-slate-400">Chưa có ảnh/video</small> : (
          <div className="grid grid-cols-4 gap-1">{media.images.slice(0, 8).map(i => <button key={i.id} type="button" onClick={() => setExpanded(i.url)} className="aspect-square rounded-md overflow-hidden bg-slate-100 cursor-pointer"><img src={i.url} alt={i.name} className="w-full h-full object-cover" /></button>)}</div>)}
        {media.images.length > 8 && <div className="text-[11.5px] text-slate-500 mt-1.5">+{media.images.length - 8} ảnh khác</div>}
      </div>
      <div className="mx-3 mb-3 px-3.5 py-3 border border-slate-200 rounded-2xl" data-testid="zalo-files">
        <div className="font-extrabold text-[13px] text-slate-800 mb-2">File</div>
        {media.files.length === 0 ? <small className="text-slate-400">Chưa có tệp</small> : media.files.slice(0, 6).map(f => (
          <a key={f.id} href={f.url} download={f.name} className="flex items-center gap-2.5 my-2 hover:bg-slate-50 rounded-lg">
            <span className="w-9 h-9 rounded-lg bg-sky-100 text-sky-700 grid place-items-center text-[10px] font-extrabold shrink-0">{(f.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase()}</span>
            <span className="min-w-0"><b className="block text-[12.5px] font-semibold truncate">{f.name}</b><small className="text-slate-500">{new Date(f.at).toLocaleDateString('vi-VN')}</small></span><Download className="w-4 h-4 ml-auto text-slate-400" />
          </a>))}
      </div>
      <div className="mx-3 mb-3 px-3.5 py-3 border border-slate-200 rounded-2xl" data-testid="zalo-links">
        <div className="font-extrabold text-[13px] text-slate-800 mb-2">Link</div>
        {links.length === 0 ? <small className="text-slate-400">Chưa có link</small> : links.slice(0, 6).map(l => <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="block text-[12.5px] text-[#0d47c9] truncate my-1.5">{l.url}</a>)}
      </div>
      <div className="mx-3 mb-3 px-3.5 py-3 border border-slate-200 rounded-2xl">
        <button type="button" onClick={deleteConv} className="flex items-center gap-2 text-[12.5px] font-bold text-rose-600 cursor-pointer"><Trash2 className="w-4 h-4" />Xóa cuộc trò chuyện</button>
      </div>
    </aside>
  );

  return (
    <div ref={rootRef} className={`relative bg-white overflow-hidden text-slate-900 h-full min-h-0 ${dock ? '' : 'border border-slate-200 rounded-2xl'}`} data-testid="zalo-root">
      {/* Độ rộng 3 cột theo Zalo: danh sách 340px · khung chat co giãn · Thông tin hội thoại 340px (trước đây 300px, hẹp hơn Zalo) */}
      <div className={`grid h-full min-h-0 ${dock ? 'grid-rows-[minmax(0,1fr)]' : leftMode === 'chat' && infoOpen && selected ? 'lg:grid-cols-[340px_minmax(0,1fr)_340px]' : 'lg:grid-cols-[340px_minmax(0,1fr)]'} grid-cols-1`}>
        {/* ── DANH SÁCH ── */}
        {!dock && (
        <section className={`${showList ? 'flex' : 'hidden'} lg:flex flex-col min-h-0 border-r border-slate-200`}>
          <div className="flex items-center gap-2 px-3 pt-3 pb-2">
            <label className="flex-1 flex items-center gap-2 bg-white border border-slate-200 focus-within:border-[#0d47c9] rounded-xl px-3 h-9 text-[13px] text-slate-500">
              <Search className="w-4 h-4 shrink-0" />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Tìm kiếm" aria-label="Tìm kiếm hội thoại" className="chat-plain-input bg-transparent outline-none w-full text-slate-900" />
            </label>
            <button type="button" title="Nhắn tin mới" aria-label="Nhắn tin mới" onClick={() => setNewChatOpen(true)} className="w-9 h-9 grid place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"><UserPlus className="w-[18px] h-[18px]" /></button>
            <button type="button" title="Tạo nhóm" aria-label="Tạo nhóm" onClick={() => { setGroupMembers([]); setGroupOpen(true); }} className="w-9 h-9 grid place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"><Users className="w-[18px] h-[18px]" /></button>
          </div>
          {/* Chuyển Tin nhắn | Việc của tôi */}
          <div className="grid grid-cols-2 gap-1.5 mx-3 mb-2" role="group" aria-label="Chọn danh sách" data-testid="zalo-left-switch">
            <button type="button" aria-pressed={leftMode === 'chat'} onClick={() => setLeftMode('chat')} data-testid="zalo-mode-chat" className={`flex items-center justify-center gap-1.5 h-9 rounded-xl border text-[13px] font-bold cursor-pointer ${leftMode === 'chat' ? 'bg-[#e8efff] border-[#bcd0ff] text-[#0d47c9]' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}><MessageSquare className="w-4 h-4" />Tin nhắn</button>
            <button type="button" aria-pressed={leftMode === 'work'} onClick={() => setLeftMode('work')} data-testid="zalo-mode-work" className={`flex items-center justify-center gap-1.5 h-9 rounded-xl border text-[13px] font-bold cursor-pointer ${leftMode === 'work' ? 'bg-[#e8efff] border-[#bcd0ff] text-[#0d47c9]' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}><ClipboardList className="w-4 h-4" />Việc của tôi{workEntries.length > 0 && <span className="min-w-[17px] h-[17px] px-1 rounded-full bg-red-500 text-[10.5px] grid place-items-center" style={{ color: '#ffffff' }} data-testid="zalo-work-badge">{workEntries.length}</span>}{workUnreadKeys.size > 0 && <i className="w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-white" aria-label="Có tin trao đổi mới" data-testid="zalo-work-dot" />}</button>
          </div>
          {leftMode === 'work' && <div className="flex-1 overflow-y-auto min-h-0" data-testid="zalo-worklist"><WorkList entries={listEntries} selectedKey={workSel?.key ?? null} unreadKeys={workUnreadKeys} today={today} query={query} onSelect={k => { setWorkKey(k); setMobileView('chat'); }} /></div>}
          {leftMode === 'chat' && <>
          {/* Bộ lọc dạng biểu tượng: nhãn đang chọn mới hiện chữ (nhãn khác giữ chữ ẩn cho trình đọc màn hình + gợi ý khi rê chuột) */}
          <div className="relative flex items-center gap-1.5 px-3 pb-2 border-b border-slate-100" data-testid="zalo-filters">
            {([['all', 'Tất cả', MessagesSquare], ['unread', 'Chưa đọc', MailWarning], ['starred', 'Quan tâm', Star]] as const).map(([k, l, Icon]) => (
              <button key={k} type="button" onClick={() => setTab(k)} aria-pressed={tab === k} title={l} className={filterChip(tab === k)}>
                <Icon className="w-4 h-4" />
                <span className={tab === k ? '' : 'sr-only'}>{l}</span>
                {k === 'unread' && unreadTotal > 0 && <span className={`inline-grid place-items-center min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-[10px] font-bold ${tab === k ? '' : 'absolute -right-1 -top-1 ring-2 ring-white'}`} style={{ color: '#ffffff' }}>{unreadTotal}</span>}
              </button>))}
            <span className="flex-1" />
            <button type="button" onClick={() => setShowCategory(v => !v)} title="Phân loại" aria-expanded={showCategory} className={filterChip(category !== 'all')} data-testid="zalo-category-btn">
              <ListFilter className="w-4 h-4" />
              <span className={category === 'all' ? 'sr-only' : ''}>{category === 'all' ? 'Phân loại' : CATEGORY_LABEL[category]}</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {showCategory && (
              <div className="absolute right-2 top-full mt-1 z-30 bg-white rounded-xl shadow-xl border border-slate-200 py-1 w-52" role="menu" data-testid="zalo-category-menu">
                {CATEGORY_MENU.map(k => <button key={k} type="button" role="menuitem" onClick={() => { setCategory(k); setShowCategory(false); }} className={`w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50 cursor-pointer ${category === k ? 'font-bold text-[#0d47c9]' : ''}`}>{CATEGORY_LABEL[k]}</button>)}
                <div className="border-t border-slate-100 my-1" />
                <button type="button" role="menuitem" onClick={markAllRead} className="w-full text-left px-3.5 py-2 text-[13px] hover:bg-slate-50 cursor-pointer flex items-center gap-2"><CheckCheck className="w-4 h-4" />Đánh dấu tất cả đã đọc</button>
              </div>)}
          </div>
          <div className="flex-1 overflow-y-auto min-h-0" data-testid="zalo-list">
            {workEntries.length > 0 && !query.trim() && (
              <button type="button" onClick={() => setLeftMode('work')} data-testid="zalo-today" style={{ color: '#ffffff' }} className="w-[calc(100%-1.5rem)] mx-3 mt-2 mb-1 flex items-center justify-between gap-3 rounded-2xl bg-[#0d47c9] hover:bg-[#0a3aa8] px-3.5 py-2.5 text-left cursor-pointer">
                <span><b className="block text-[14px]">Hôm nay</b><span className="block text-[12px] opacity-95">{workEntries.filter(e => e.section === 'today').length} việc đến hạn · {workEntries.filter(e => e.section === 'late').length} quá hạn · {workEntries.filter(e => e.section === 'inbox').length} mục chờ bạn xử lý</span></span>
                <span className="text-[12px] font-bold bg-white/20 rounded-full px-3 py-1 whitespace-nowrap">Xem →</span>
              </button>)}
            {listed.length === 0 && <div className="py-14 text-center text-slate-500 text-[13px]"><MessageSquare className="w-8 h-8 mx-auto mb-2 text-slate-300" />{tab === 'unread' ? 'Không có tin chưa đọc 🎉' : 'Không có hội thoại nào'}</div>}
            {listed.map(c => {
              const unread = c.unreadCount || 0; const muted = prefs.muted.includes(c.id); const starred = isStarredConv(c, prefs); const o = otherOf(c);
              return (
                <button key={c.id} type="button" data-testid="zalo-conv" data-conv={c.id} onClick={() => { if (selectedId === c.id) setReloadTick(t => t + 1); setSelectedId(c.id); setPendingEmpId(null); setMobileView('chat'); }}
                  className={`group w-[calc(100%-1rem)] mx-2 my-0.5 rounded-xl grid grid-cols-[auto_minmax(0,1fr)] gap-2.5 px-2.5 py-1.5 text-left items-center cursor-pointer border ${selectedId === c.id ? 'bg-[#e8efff] border-[#bcd0ff]' : 'border-transparent hover:bg-slate-50'}`}>
                  <span className="relative"><ConvAvatar conv={c} employees={employees} me={me} size={40} />{c.type === 'personal' && isOnline(o?.id) && <i className="absolute right-0 bottom-0 w-3 h-3 rounded-full bg-emerald-500 border-2 border-white" />}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5"><b className={`truncate text-[13px] leading-5 ${unread > 0 && !muted ? 'font-extrabold' : 'font-medium'}`}>{convName(c)}</b>
                      {categoryOf(c) === 'project' && <span className="text-[10px] font-bold text-[#0d47c9] bg-[#e8efff] rounded-full px-1.5 shrink-0">Dự án</span>}
                      <span className="ml-auto text-[10.5px] text-slate-500 shrink-0 flex items-center gap-1">{muted && <BellOff className="w-3 h-3" aria-label="Đã tắt thông báo" />}{listTime(c.lastMessageAt)}</span></span>
                    <span className="flex items-center gap-2"><span className={`truncate text-[11.5px] leading-4 ${unread > 0 && !muted ? 'text-slate-900 font-semibold' : 'text-slate-500'}`}>{previewOf(c)}</span>
                      {/* Bên phải: số chưa đọc + ⭐ Quan tâm (thay cho biểu tượng ghim). Sao tô vàng = đã quan tâm; chưa quan tâm chỉ hiện mờ khi rê chuột (điện thoại luôn hiện mờ). Bấm sao KHÔNG mở hội thoại. */}
                      <span className="ml-auto flex items-center gap-1.5 shrink-0">
                        {/* Nhật ký dự án mới: đặt ở DÒNG DƯỚI (cạnh số chưa đọc) và chỉ hiện "🕘 số" để dòng tên hội thoại không bị chiếm chỗ, tên đọc được nhiều hơn. */}
                        {(unreadAct[projectIdOfConversation(c) || '']?.count || 0) > 0 && <span className="text-[10px] font-extrabold text-red-600 bg-red-50 rounded px-1 py-px shrink-0" title="Nhật ký dự án có hoạt động mới" aria-label={`${unreadAct[projectIdOfConversation(c) || ''].count} hoạt động mới`} data-testid="zalo-conv-activity">🕘{unreadAct[projectIdOfConversation(c) || ''].count}</span>}
                        {unread > 0 && <span data-testid="zalo-unread" className={`shrink-0 min-w-[18px] h-[18px] px-1 rounded-full text-white text-[11px] font-bold grid place-items-center ${muted ? 'bg-slate-400' : 'bg-red-500'}`}>{unread}</span>}
                        <span role="button" tabIndex={0} aria-label={starred ? 'Bỏ quan tâm' : 'Đánh dấu quan tâm'} aria-pressed={starred} title={starred ? 'Bỏ quan tâm' : 'Quan tâm'} data-testid={starred ? 'zalo-row-star' : 'zalo-row-star-off'}
                          onClick={e => { e.stopPropagation(); toggleStar(c.id); }}
                          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleStar(c.id); } }}
                          className={`p-0.5 rounded cursor-pointer ${starred ? '' : 'opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:opacity-50'}`}>
                          <Star className={`w-3.5 h-3.5 ${starred ? 'text-amber-500' : 'text-slate-400 hover:text-amber-500'}`} fill={starred ? 'currentColor' : 'none'} />
                        </span>
                      </span>
                    </span>
                  </span>
                </button>);
            })}
          </div>
          </>}
        </section>
        )}

        {/* ── KHUNG CHAT ── */}
        <section className={`${showChat ? 'flex' : 'hidden'} lg:flex flex-col min-h-0 bg-[#f3f6fc]`} data-testid="zalo-chat">
          {leftMode === 'work' ? (
            workSel
              ? <WorkDetail key={workSel.key} entry={workSel} me={me} meName={currentUser.name} employees={employees} today={today} onBack={() => setMobileView('list')} />
              : <div className="flex-1 grid place-items-center text-center p-6 bg-slate-50" data-testid="work-placeholder"><div><ClipboardList className="w-12 h-12 mx-auto text-slate-300 mb-3" /><b className="block text-[15px]">Việc của tôi</b><p className="text-[13px] text-slate-500 mt-1">Chọn một việc hoặc đề xuất bên trái để xử lý và trao đổi.</p></div></div>
          ) : !inChat ? (
            <div className="flex-1 grid place-items-center text-center p-6 bg-slate-50"><div><MessageSquare className="w-12 h-12 mx-auto text-slate-300 mb-3" /><b className="block text-[15px]">Chào mừng đến với Tin nhắn</b><p className="text-[13px] text-slate-500 mt-1">Chọn một hội thoại bên trái hoặc bấm biểu tượng thêm người để bắt đầu.</p></div></div>
          ) : (<>
            <header className={`bg-white flex items-center border-b border-slate-200 ${dock ? 'gap-2 px-2 py-1.5' : 'gap-3 px-3 sm:px-4 py-2.5'}`}>
              {!dock && <button type="button" onClick={() => setMobileView('list')} className="lg:hidden p-1 -ml-1 text-slate-700 cursor-pointer" aria-label="Quay lại danh sách"><ChevronLeft className="w-6 h-6" /></button>}
              {selected ? <ConvAvatar conv={selected} employees={employees} me={me} size={dock ? 32 : 44} /> : <UserAvatar employee={pendingEmp || null} size="lg" noRing />}
              <div className="min-w-0"><b className={`block truncate ${dock ? 'text-[13px]' : 'text-[16px]'}`}>{selected ? convName(selected) : pendingEmp?.name}</b><small className={`block text-slate-500 truncate ${dock ? 'text-[10.5px]' : 'text-[12px]'}`}>{selected ? statusLine(selected) : 'Nhắn tin mới'}</small></div>
              <div className="ml-auto flex items-center gap-1">
                {selected && <button type="button" onClick={() => { setSearchOpen(v => !v); setSearchQ(''); }} title="Tìm trong hội thoại" aria-label="Tìm trong hội thoại" className={`${dock ? 'w-7 h-7' : 'w-9 h-9'} grid place-items-center rounded-xl border cursor-pointer ${searchOpen ? 'bg-[#e8efff] border-[#bcd0ff] text-[#0d47c9]' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}><Search className="w-[18px] h-[18px]" /></button>}
                {selected && <button type="button" onClick={() => setInfoOpen(v => !v)} title="Thông tin hội thoại" aria-label="Thông tin hội thoại" aria-pressed={infoOpen} className={`${dock ? 'w-7 h-7' : 'w-9 h-9'} grid place-items-center rounded-xl border cursor-pointer ${infoOpen ? 'bg-[#e8efff] border-[#bcd0ff] text-[#0d47c9]' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}><PanelRight className="w-[18px] h-[18px]" /></button>}
                {dockActions}
              </div>
            </header>
            {/* Dải "Cập nhật mới": tóm tắt hoạt động dự án chưa xem, bấm mở nhật ký; đã xem thì tự ẩn */}
            {selected && (() => {
              const pid = projectIdOfConversation(selected);
              const u = pid ? unreadAct[pid] : undefined;
              if (!pid || !u || u.count === 0 || activityPid === pid) return null;
              return (
                <div className="mx-3 mt-2 bg-[#e8efff] border border-[#bcd0ff] rounded-xl px-3 py-2 flex items-center gap-2.5 text-[12.5px]" style={{ color: '#0b3aa8' }} data-testid="zalo-activity-bar">
                  <span aria-hidden>🕘</span>
                  <button type="button" onClick={() => setActivityPid(pid)} className="flex-1 min-w-0 text-left cursor-pointer">
                    <b>{u.count} hoạt động mới</b>
                    <span className="block truncate opacity-90">{u.latest.map(l => (l.actorName ? `${l.actorName} ` : '') + l.text).join(' · ')}</span>
                  </button>
                  <button type="button" onClick={() => setActivityPid(pid)} className="font-bold whitespace-nowrap cursor-pointer" style={{ color: '#0d47c9' }}>Xem ›</button>
                  <button type="button" onClick={() => markProjectSeen(me, pid)} aria-label="Bỏ qua" title="Đánh dấu đã xem" className="p-1 cursor-pointer"><X className="w-4 h-4" /></button>
                </div>);
            })()}
            {mutedSel && (
              <div className="mx-3 mt-2 bg-white rounded-xl px-3 py-2 flex items-center gap-2.5 text-[12.5px] text-slate-600 shadow-sm" data-testid="zalo-mutebar"><BellOff className="w-4 h-4 text-slate-500 shrink-0" /><span className="flex-1 truncate">Tin nhắn trong hội thoại sẽ KHÔNG được thông báo cho bạn</span><button type="button" onClick={() => toggleMute(selected!.id)} className="bg-[#e8efff] text-[#0d47c9] font-bold rounded-lg px-3 py-1 cursor-pointer">Mở lại</button></div>)}
            {pins.length > 0 && (
              <div className="mx-3 mt-2 bg-white rounded-xl shadow-sm" data-testid="zalo-pinbar">
                <div className="px-3 py-2 flex items-center gap-2.5"><Pin className="w-4 h-4 text-[#0d47c9] shrink-0" />
                  <button type="button" onClick={() => jumpTo(pins[0].id)} className="flex-1 min-w-0 text-left cursor-pointer"><b className="block text-[12.5px]">Tin nhắn đã ghim</b><span className="block text-[12.5px] text-slate-600 truncate">{pins[0].senderName}: {pins[0].content}</span></button>
                  {pins.length > 1 && <button type="button" onClick={() => setPinsOpen(v => !v)} className="border border-slate-300 rounded-lg px-2.5 py-1 text-[12px] font-semibold cursor-pointer">+{pins.length - 1} ghim ⌄</button>}</div>
                {pinsOpen && <div className="border-t border-slate-100 max-h-40 overflow-y-auto">{pins.slice(1).map(p => <button key={p.id} type="button" onClick={() => { jumpTo(p.id); setPinsOpen(false); }} className="w-full text-left px-3 py-1.5 text-[12.5px] hover:bg-slate-50 truncate cursor-pointer"><b>{p.senderName}:</b> {p.content}</button>)}</div>}
              </div>)}
            {searchOpen && (
              <div className="mx-3 mt-2 bg-white rounded-xl shadow-sm p-2" data-testid="zalo-search">
                <input autoFocus value={searchQ} onChange={e => setSearchQ(e.target.value)} placeholder="Tìm tin nhắn trong hội thoại…" className="w-full bg-slate-100 rounded-lg px-3 py-1.5 text-[13px] outline-none" />
                {searchQ.trim() && <div className="max-h-40 overflow-y-auto mt-1.5">{searchHits.length === 0 ? <div className="text-[12px] text-slate-500 px-1 py-1">Không tìm thấy</div> : searchHits.slice(0, 20).map(h => <button key={h.id} type="button" onClick={() => jumpTo(h.id)} className="w-full text-left px-2 py-1 text-[12.5px] hover:bg-slate-50 rounded truncate cursor-pointer"><b>{h.senderName}</b> · {hhmm(h.createdAt)} — {h.content}</button>)}</div>}
              </div>)}

            <div className="relative flex-1 min-h-0 flex flex-col">
            <div ref={listRef} onScroll={e => { const el = e.currentTarget as HTMLDivElement; if (Date.now() < jumpLockUntil.current) return;   // đang cuộn mượt xuống đáy theo nút → bỏ qua
                const dist = el.scrollHeight - el.scrollTop - el.clientHeight; pinnedRef.current = dist < 120; setShowJump(dist > 320); if (dist < 120) setNewWhileUp(0); if (ctxMenu) setCtxMenu(null); if (el.scrollTop < 80) loadOlder(); }} className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-3 min-h-0 overscroll-contain" data-testid="zalo-messages">
              <div ref={innerRef}>
              {loadingOlder && <div className="text-center text-[12px] text-slate-600 py-2"><MiniLoader size={16} className="inline mr-1" />Đang tải tin cũ hơn…</div>}
              {/* Nút bấm dự phòng: trên điện thoại, khi đã ở đỉnh khung thì vuốt thêm không phát sự kiện cuộn */}
              {selected && !loadingOlder && hasMoreOlder && readyConv === selected.id && (
                <div className="flex justify-center py-1.5"><button type="button" onClick={loadOlder} data-testid="zalo-load-older" className="text-[12px] font-bold text-[#0d47c9] bg-white border border-[#bcd0ff] rounded-full px-3.5 py-1 shadow-sm cursor-pointer">Xem tin nhắn cũ hơn</button></div>)}
              {messages.length === 0 && !loadingOlder && <div className="text-center text-[13px] text-slate-600 py-10">Chưa có tin nhắn. Hãy gửi lời chào 👋</div>}
              {messages.map((m, i) => {
                const mineMsg = m.senderId === me; const first = isFirstOfRun(messages, i); const newDay = i === 0 || dayKey(messages[i - 1].createdAt) !== dayKey(m.createdAt);
                const group = selected ? selected.type !== 'personal' : false;
                const reacts = (m.reactions || []).filter(r => r.users.length > 0);
                const showSeen = mineMsg && lastMine?.id === m.id;
                return (
                  <React.Fragment key={m.id}>
                    {newDay && <div className="flex justify-center my-3"><span className="bg-slate-700/50 text-white text-[11.5px] rounded-full px-3 py-0.5">{dayLabel(m.createdAt)}</span></div>}
                    {m.system ? <div className="flex justify-center my-2"><span className="bg-white/60 text-slate-600 text-[12px] rounded-full px-3 py-0.5">{m.content}</span></div> : (
                      // touch-pan-y: trình duyệt chỉ giành cuộn DỌC, vuốt ngang để mình xử lý. Màn cảm ứng tắt bôi đen / menu hệ thống để nhấn giữ mở bảng thao tác.
                      <div id={`zmsg-${m.id}`} data-testid="zalo-msg" {...(m.deleted ? {} : gestures.bind(m))} onContextMenu={e => onMsgContextMenu(e, m)} className={`group relative touch-pan-y [@media(hover:none)]:select-none [@media(hover:none)]:[-webkit-touch-callout:none] flex gap-2 items-end ${mineMsg ? 'justify-end' : ''} ${first ? 'mt-3' : 'mt-0.5'} ${reacts.length ? 'mb-3' : ''}`}>
                        {/* Mũi tên hiện dần khi đang vuốt tin để trả lời */}
                        <span data-swipe-hint aria-hidden className="pointer-events-none absolute top-1/2 -mt-4 right-1 w-8 h-8 rounded-full bg-white shadow grid place-items-center text-[#0d47c9] opacity-0"><CornerUpLeft className="w-4 h-4" /></span>
                        {!mineMsg && (first ? <UserAvatar employee={employees.find(e => e.id === m.senderId) || null} name={m.senderName} size="sm" noRing className="shrink-0" /> : <span className="w-7 shrink-0" />)}
                        <div data-swipe-body className={`relative ${dock ? 'max-w-[78%]' : 'max-w-[78%] sm:max-w-[70%]'} ${mineMsg ? 'order-2' : ''}`}>
                          <div className={`${sheetFor === m.id ? 'ring-2 ring-[#0d47c9]/50 ' : ''}rounded-xl px-3 py-2 shadow-sm text-[14px] leading-snug break-words [overflow-wrap:anywhere] min-w-0 ${m.deleted ? 'bg-white/55 text-slate-500 italic shadow-none' : mineMsg ? 'bg-[#e8efff] border border-[#bcd0ff]' : 'bg-white'}`}>
                            {group && !mineMsg && first && !m.deleted && <div className="text-[12px] text-slate-500 mb-0.5">{m.senderName}</div>}
                            {m.deleted ? 'Tin nhắn đã được thu hồi' : (<>
                              {m.replyTo && <div className="border-l-[3px] border-[#0d47c9] bg-slate-500/10 rounded-md px-2.5 py-1.5 mb-1.5 text-[12.5px]"><b className="block font-semibold">{m.replyTo.senderName}</b><span className="text-slate-600 line-clamp-2">{m.replyTo.content}</span></div>}
                              {(m.attachments || []).filter(a => a.type !== 'file' && (a.mimeType || 'image/').startsWith('image/')).map(a => <button key={a.id} type="button" onClick={() => setExpanded(a.url)} className="block mb-1 cursor-pointer"><img src={a.url} alt={a.name} className="max-w-[240px] max-h-[200px] rounded-lg object-cover" /></button>)}
                              {(m.attachments || []).filter(a => a.type === 'file' || !(a.mimeType || 'image/').startsWith('image/')).map(a => <a key={a.id} href={a.url} download={a.name} className="flex items-center gap-2 bg-slate-100 rounded-lg px-2.5 py-1.5 mb-1 text-[12.5px]"><Paperclip className="w-4 h-4 text-slate-500" /><span className="truncate max-w-[200px]">{a.name}</span><small className="text-slate-500">{fmtSize(a.size)}</small></a>)}
                              {m.content && !(m.attachments?.length && m.content.startsWith('📎')) && <div>{renderContent(m.content)}</div>}
                              {m.relatedEntity?.card && (() => {
                          // Thẻ CÔNG VIỆC lấy công việc thật (tasks) để hiện nhiệm vụ bên trong; nút "Thêm nhiệm vụ" chỉ hiện khi có quyền
                          const liveTask = m.relatedEntity!.type === 'task' && m.relatedEntity!.card!.kind === 'task' ? tasks.find(t => t.id === m.relatedEntity!.id) : undefined;
                          return <WorkCardView card={m.relatedEntity!.card!} entry={workEntries.find(e => e.key === m.relatedEntity!.card!.key)} onOpen={m.relatedEntity!.type === 'task' ? () => onOpenWorkTask?.(m.relatedEntity!.id) : undefined}
                            task={liveTask} employees={employees} onAddMission={liveTask && onUpdateTask && canAddMission(liveTask) ? (v) => addMissionFromCard(liveTask, v) : undefined} />;
                        })()}
                              {m.relatedEntity && !m.relatedEntity.card && <button type="button" onClick={() => openRelated(m)} className="mt-1.5 text-[12px] font-bold text-[#0d47c9] bg-[#e8efff] border border-[#bcd0ff] rounded-lg px-2.5 py-1 cursor-pointer inline-flex items-center gap-1"><ClipboardList className="w-3.5 h-3.5" />Mở chi tiết</button>}
                            </>)}
                            {(first || m.edited) && !m.deleted && <div className="text-[10.5px] text-slate-500 mt-0.5">{hhmm(m.createdAt)}{m.edited ? ' · đã chỉnh sửa' : ''}{m.pinned ? ' · 📌' : ''}</div>}
                          </div>
                          {reacts.length > 0 && <span className="absolute -bottom-3 right-2 bg-white rounded-full shadow px-2 py-0.5 text-[11.5px] whitespace-nowrap" data-testid="zalo-react">{reacts.map(r => `${r.emoji}${r.users.length > 1 ? r.users.length : ''}`).join(' ')}</span>}
                          {/* Cửa sổ nhỏ: một nút "⋯" NỔI cạnh tin (không chiếm chỗ làm hẹp bong bóng), mở cùng menu chuột phải (cảm xúc, trả lời, chuyển tiếp, ghim, sửa, thu hồi…) */}
                          {dock && !m.deleted && (
                            <button type="button" data-msg-popup title="Thao tác với tin" aria-label="Thao tác với tin" data-testid="zalo-dock-msgmore" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setCtxMenu({ id: m.id, x: r.left, y: r.bottom + 4 }); }}   /* neo theo nút: bấm bằng phím cũng mở đúng chỗ */
                              className={`absolute top-1 ${mineMsg ? '-left-8' : '-right-8'} w-7 h-7 rounded-full bg-white shadow grid place-items-center text-slate-600 cursor-pointer opacity-0 group-hover:opacity-100 focus:opacity-100 [@media(hover:none)]:hidden`}><MoreHorizontal className="w-3.5 h-3.5" /></button>
                          )}
                          {showSeen && <div className="text-right mt-0.5"><span className="inline-flex items-center gap-1 text-[10.5px] text-slate-600 bg-white/60 rounded-full px-2" data-testid="zalo-seen">{(m.readBy || []).length > 0 ? <><CheckCheck className="w-3 h-3" />Đã xem</> : <><Check className="w-3 h-3" />Đã nhận</>}</span></div>}
                        </div>
                        {/* Nút thao tác khi rê chuột (máy tính). Màn cảm ứng ẩn hẳn — dùng nhấn giữ / vuốt */}
                        {!dock && !m.deleted && (
                          <div data-testid="zalo-msgtools" className={`self-center flex gap-1 [@media(hover:none)]:hidden ${menuFor === m.id || reactFor === m.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'} ${mineMsg ? 'order-1' : ''}`}>
                            <div className="relative" onMouseEnter={() => setReactFor(m.id)} onMouseLeave={() => setReactFor(null)}>
                              <button type="button" title="Thả tim" aria-label="Thả tim" onClick={() => react(m, '❤️')} className="w-7 h-7 rounded-full bg-white/90 shadow grid place-items-center cursor-pointer"><Smile className="w-3.5 h-3.5" /></button>
                              {reactFor === m.id && (
                                <div className={`absolute z-30 bottom-full pb-1 ${mineMsg ? 'right-0' : 'left-0'}`}>
                                  <div className="flex gap-1 bg-white rounded-full shadow-xl border border-slate-200 px-2.5 py-1" data-testid="zalo-reactbar">{QUICK_EMOJIS.map(e => <button key={e} type="button" onClick={() => react(m, e)} className="text-lg hover:scale-125 transition cursor-pointer" aria-label={`Thả ${e}`}>{e}</button>)}</div>
                                </div>)}
                            </div>
                            <button type="button" title="Trả lời" aria-label="Trả lời" onClick={() => startReply(m)} className="w-7 h-7 rounded-full bg-white/90 shadow grid place-items-center cursor-pointer"><CornerUpLeft className="w-3.5 h-3.5" /></button>
                            <button type="button" title="Chuyển tiếp" aria-label="Chuyển tiếp" onClick={() => { setForwardMsg(m); setFwdTargets([]); }} className="w-7 h-7 rounded-full bg-white/90 shadow grid place-items-center cursor-pointer"><Forward className="w-3.5 h-3.5" /></button>
                            <div className="relative" data-msg-popup>
                              <button type="button" title="Thêm" aria-label="Thêm" onClick={e => { setCtxMenu(null); toggleMenu(e, m.id); }} className="w-7 h-7 rounded-full bg-white/90 shadow grid place-items-center cursor-pointer"><MoreHorizontal className="w-3.5 h-3.5" /></button>
                              {menuFor === m.id && (
                                <div className={`absolute z-30 ${menuDown ? 'top-full mt-1' : 'bottom-full mb-1'} ${mineMsg ? 'right-0' : 'left-0'} bg-white rounded-xl shadow-xl border border-slate-200 py-1 w-56`} role="menu" data-testid="zalo-msgmenu">{menuBody(m, false)}</div>)}
                            </div>
                          </div>)}
                      </div>)}
                  </React.Fragment>);
              })}
              <div ref={endRef} />
              </div>
            </div>
            {showJump && (
              <button type="button" onClick={jumpToBottom} aria-label="Xuống tin mới nhất" title="Xuống tin mới nhất" data-testid="zalo-jump-bottom"
                className="absolute right-3 bottom-3 w-11 h-11 rounded-full bg-white shadow-lg border border-slate-200 grid place-items-center text-slate-600 hover:text-[#0d47c9] cursor-pointer z-10">
                <ChevronsDown className="w-6 h-6" />
                {newWhileUp > 0 && <span className="absolute -top-1.5 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-[11px] font-bold grid place-items-center" style={{ color: '#ffffff' }} data-testid="zalo-jump-count">{newWhileUp > 99 ? '99+' : newWhileUp}</span>}
              </button>)}
            </div>

            <footer className="bg-white border-t border-slate-200 relative" data-testid="zalo-composer" onDragOver={e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); }} onDrop={onDropComposer}>
              {(replyTo || editing) && (
                <div className="flex items-center gap-2 px-4 py-1.5 bg-slate-50 border-b border-slate-100 text-[12.5px]"><span className="border-l-[3px] border-[#0d47c9] pl-2 min-w-0 flex-1">{editing ? <b>Đang chỉnh sửa tin nhắn</b> : <><b>Trả lời {replyTo!.senderName}</b><span className="block truncate text-slate-500">{replyTo!.content}</span></>}</span><button type="button" onClick={() => { setReplyTo(null); setEditing(null); setText(''); }} aria-label="Hủy" className="cursor-pointer"><X className="w-4 h-4" /></button></div>)}
              {(attachments.length > 0 || uploading > 0) && (
                <div className="px-4 py-2" data-testid="zalo-pending">
                  {attachments.some(a => a.type === 'image') && <div className="text-[11.5px] font-semibold text-slate-600 mb-1">{attachments.filter(a => a.type === 'image').length} ảnh</div>}
                  <div className="flex gap-2 overflow-x-auto items-center">
                    {uploading > 0 && <span className="shrink-0 bg-[#e8efff] text-[#0d47c9] rounded-lg px-2.5 py-1.5 text-[12px] flex items-center gap-1.5" data-testid="zalo-uploading"><MiniLoader size={14} />Đang tải lên…</span>}
                    {attachments.map(a => a.type === 'image'
                      // Ảnh: hiện ảnh nhỏ; bấm vào để sửa (cắt/vẽ/làm mờ) nếu còn bản gốc cục bộ
                      ? <span key={a.id} className="relative shrink-0" data-testid="zalo-thumb">
                          <button type="button" onClick={() => { const f = localImages.current.get(a.id); if (f) setImgEdit({ id: a.id, file: f }); }} aria-label={`Sửa ảnh ${a.name}`} title="Bấm để sửa ảnh" className="block cursor-pointer">
                            <img src={a.url} alt={a.name} className="h-14 w-14 rounded-lg object-cover border border-slate-200" />
                          </button>
                          <button type="button" onClick={() => { localImages.current.delete(a.id); setAttachments(p => p.filter(x => x.id !== a.id)); }} aria-label="Bỏ tệp" className="absolute -top-1.5 -right-1.5 bg-white border border-slate-300 rounded-full p-0.5 cursor-pointer"><X className="w-3 h-3" /></button>
                        </span>
                      : <span key={a.id} className="relative shrink-0 bg-slate-100 rounded-lg px-2.5 py-1.5 text-[12px] flex items-center gap-1.5"><Paperclip className="w-3.5 h-3.5" /><span className="max-w-[120px] truncate">{a.name}</span><button type="button" onClick={() => setAttachments(p => p.filter(x => x.id !== a.id))} aria-label="Bỏ tệp"><X className="w-3.5 h-3.5" /></button></span>)}
                    {attachments.some(a => a.type === 'image') && <button type="button" onClick={() => imgRef.current?.click()} aria-label="Thêm ảnh" title="Thêm ảnh" className="shrink-0 h-14 w-14 rounded-lg border-2 border-dashed border-slate-300 text-slate-400 hover:text-slate-600 hover:border-slate-400 text-xl cursor-pointer">+</button>}
                  </div>
                </div>)}
              {mention !== null && mentionCandidates.length > 0 && (
                <div className="absolute bottom-full left-3 mb-1 bg-white rounded-xl shadow-xl border border-slate-200 py-1 w-56 z-30" data-testid="zalo-mention">{mentionCandidates.map(e => <button key={e.id} type="button" onClick={() => pickMention(e)} className="w-full text-left px-3 py-1.5 text-[13px] hover:bg-slate-50 flex items-center gap-2 cursor-pointer"><UserAvatar employee={e} size="xs" noRing />{e.name}</button>)}</div>)}
              {emojiOpen && (
                <div className="absolute bottom-full left-3 mb-1 bg-white rounded-xl shadow-xl border border-slate-200 p-2 grid grid-cols-10 gap-1 z-30 w-[330px]" data-testid="zalo-emoji">{PICKER_EMOJIS.map(e => <button key={e} type="button" onClick={() => setText(t => t + e)} className="text-lg hover:bg-slate-100 rounded cursor-pointer">{e}</button>)}</div>)}
              <div className="flex items-center gap-1 px-3 pt-1.5">
                <button type="button" title="Biểu tượng cảm xúc" aria-label="Biểu tượng cảm xúc" onClick={() => setEmojiOpen(v => !v)} className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"><Smile className="w-5 h-5" /></button>
                <button type="button" title="Gửi ảnh" aria-label="Gửi ảnh" onClick={() => imgRef.current?.click()} className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"><ImageIcon className="w-5 h-5" /></button>
                <button type="button" title="Đính kèm tệp" aria-label="Đính kèm tệp" onClick={() => fileRef.current?.click()} className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"><Paperclip className="w-5 h-5" /></button>
                {/* Nút chụp kiểu Zalo: bấm biểu tượng = khoanh vùng chụp NGAY trên màn hình LoLo; mũi tên ▾ (chỉ máy tính) chọn chụp cửa sổ/màn hình khác */}
                <span className="relative inline-flex items-center" data-no-capture>
                  <button type="button" title="Chụp màn hình — kéo chuột khoanh vùng cần chụp" aria-label="Chụp màn hình" disabled={capturing} onClick={() => takeShot('page')} className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-50">{capturing ? <MiniLoader size={18} /> : <ScreenSnipIcon />}</button>
                  {canCaptureDisplay() && <button type="button" title="Chọn cách chụp" aria-label="Chọn cách chụp" aria-expanded={shotMenu} disabled={capturing} onClick={() => setShotMenu(v => !v)} className="-ml-1 p-0.5 rounded text-slate-500 hover:bg-slate-100 cursor-pointer disabled:opacity-50"><ChevronDown className="w-3.5 h-3.5" /></button>}
                  {shotMenu && (<>
                    <button type="button" aria-label="Đóng menu chụp" className="fixed inset-0 z-30 cursor-default" onClick={() => setShotMenu(false)} />
                    <div role="menu" className="absolute bottom-full left-0 mb-1 z-40 bg-white rounded-xl shadow-xl border border-slate-200 py-1 w-72" data-testid="zalo-shot-menu">
                      <button type="button" role="menuitem" onClick={() => takeShot('page')} className="w-full text-left px-3 py-2 text-[13px] hover:bg-slate-50 cursor-pointer"><b className="block">Chụp màn hình LoLo</b><span className="text-[11.5px] text-slate-500">Khoanh vùng cần chụp ngay trên trang đang xem</span></button>
                      <button type="button" role="menuitem" onClick={() => takeShot('display')} className="w-full text-left px-3 py-2 text-[13px] hover:bg-slate-50 cursor-pointer"><b className="block">Chụp cửa sổ / màn hình khác</b><span className="text-[11.5px] text-slate-500">Chọn cửa sổ hoặc màn hình, rồi khoanh vùng cần chụp</span></button>
                    </div>
                  </>)}
                </span>
                {workEntries.length > 0 && <button type="button" title="Gửi việc vào hội thoại" aria-label="Gửi việc vào hội thoại" onClick={() => setSendWorkOpen(true)} data-testid="zalo-sendwork-btn" className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"><ClipboardList className="w-[18px] h-[18px]" /></button>}
                <input ref={imgRef} type="file" accept="image/*" multiple hidden onChange={e => onFiles(e, 'image')} data-testid="zalo-img-input" />
                <input ref={fileRef} type="file" multiple hidden onChange={e => onFiles(e, 'file')} data-testid="zalo-file-input" />
              </div>
              <div className="flex items-center gap-2 mx-3 mb-3 mt-1 pl-3 pr-1.5 border border-slate-200 focus-within:border-[#0d47c9] rounded-xl bg-white">
                <input ref={composerRef} value={text} onChange={e => onTextChange(e.target.value)} onPaste={onPasteComposer} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !isImeComposing(e)) { e.preventDefault(); send(); } }}   /* đang ghép chữ tiếng Việt thì Enter chỉ chốt chữ, chưa gửi */
                  placeholder={`Nhập @, tin nhắn tới ${selected ? convName(selected) : pendingEmp?.name || ''}`} aria-label="Nhập tin nhắn" className="chat-plain-input flex-1 outline-none text-[14px] py-1.5" />
                {text.trim() || attachments.length || uploading > 0 || editing
                  ? <button type="button" onClick={() => send()} disabled={sending || uploading > 0} aria-label="Gửi" style={{ color: '#ffffff' }} className="w-8 h-8 grid place-items-center rounded-lg bg-[#0d47c9] hover:bg-[#0a3aa8] cursor-pointer disabled:opacity-50"><Send className="w-4 h-4" /></button>
                  : <button type="button" onClick={() => send('👍')} aria-label="Gửi 👍" className="p-2 rounded-lg text-amber-500 hover:bg-amber-50 cursor-pointer"><ThumbsUp className="w-5 h-5" /></button>}
              </div>
            </footer>
          </>)}
        </section>

        {/* ── THÔNG TIN (màn rộng: cột thứ 3; điện thoại: phủ toàn màn hình) ── */}
        {leftMode === 'chat' && isDesktop && infoOpen && selected && <div className="min-h-0">{infoPanel}</div>}
      </div>
      {leftMode === 'chat' && !isDesktop && infoOpen && selected && showChat && <div className="absolute inset-0 z-40 bg-white overflow-y-auto" data-testid="zalo-info-mobile">{infoPanel}</div>}

      {/* Menu chuột phải (máy tính) — đặt theo con trỏ, tự lật lên / sang trái khi sát mép */}
      {ctxMenu && ctxMsg && createPortal(
        <div data-msg-popup data-testid="zalo-ctxmenu" role="menu" className="fixed z-[150] bg-white rounded-xl shadow-xl border border-slate-200 py-1 w-60 max-h-[90vh] overflow-y-auto text-slate-900"
          style={{ left: Math.max(8, Math.min(ctxMenu.x, window.innerWidth - 248)), ...(ctxMenu.y > window.innerHeight / 2 ? { bottom: window.innerHeight - ctxMenu.y } : { top: ctxMenu.y }) }}>
          {menuBody(ctxMsg, true)}
        </div>, document.body)}
      {/* Bảng thao tác khi nhấn giữ tin (điện thoại) — trượt từ dưới lên như Zalo */}
      {sheetMsg && createPortal(
        <div className="fixed inset-0 z-[150] bg-black/40 flex items-end justify-center text-slate-900" onClick={closeMenus} role="dialog" aria-label="Thao tác với tin nhắn" data-testid="zalo-msgsheet">
          <div className="w-full max-w-md bg-white rounded-t-2xl px-3 pt-2.5 select-none" style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }} onClick={e => e.stopPropagation()}>
            <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto mb-2.5" />
            <div className="bg-slate-100 rounded-xl px-3 py-2 text-[13px] text-slate-600 line-clamp-2 break-words"><b>{sheetMsg.senderName}:</b> {sheetMsg.content}</div>
            <div className="flex justify-around py-2.5">{QUICK_EMOJIS.map(e => <button key={e} type="button" onClick={() => react(sheetMsg, e)} className="w-11 h-11 rounded-full text-2xl grid place-items-center active:bg-slate-100 cursor-pointer" aria-label={`Thả ${e}`}>{e}</button>)}</div>
            <div className="grid grid-cols-4 gap-y-3 border-t border-slate-100 pt-3">
              {actionsOf(sheetMsg, true).map(a => (
                <button key={a.key} type="button" onClick={a.run} data-testid={`zalo-sheet-${a.key}`} className={`flex flex-col items-center gap-1 text-[11.5px] leading-tight text-center cursor-pointer ${a.strong ? 'text-[#0d47c9] font-bold' : a.danger ? 'text-rose-600' : 'text-slate-700'}`}>
                  <span className={`w-12 h-12 rounded-2xl grid place-items-center ${a.strong ? 'bg-[#e8efff]' : a.danger ? 'bg-rose-50' : 'bg-slate-100'}`}><a.Icon className="w-5 h-5" /></span>{a.short}
                </button>))}
            </div>
          </div>
        </div>, document.body)}

      {sendWorkOpen && <SendWorkDialog entries={workEntries} onPick={sendWorkCard} onClose={() => setSendWorkOpen(false)} />}
      {createFrom && <CreateTaskDialog initialName={createFrom.content} employees={employees} me={me} projects={creatableProjects}
        defaultAssigneeId={selected?.type === 'personal' ? selected.participantIds.find(i => i !== me) : undefined} defaultProjectId={convProjectId && creatableProjects.some(p => p.id === convProjectId) ? convProjectId : undefined}
        onCreate={createTaskFromMessage} onClose={() => setCreateFrom(null)} />}

      {/* ── Hộp thoại ── */}
      {newChatOpen && (
        <div className="absolute inset-0 z-50 bg-black/50 grid place-items-center p-4" role="dialog" aria-label="Nhắn tin mới" data-testid="zalo-newchat">
          <div className="bg-white border border-slate-200 shadow-xl rounded-2xl overflow-hidden w-full max-w-sm max-h-[80%] flex flex-col"><div className="flex items-center justify-between px-4 py-3 border-b border-slate-200"><b className="font-extrabold text-[14px] text-slate-800">Nhắn tin mới</b><button type="button" onClick={() => setNewChatOpen(false)} aria-label="Đóng" className="w-8 h-8 grid place-items-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button></div>
            <div className="p-3"><input autoFocus value={contactQ} onChange={e => setContactQ(e.target.value)} placeholder="Tìm đồng nghiệp…" className="w-full h-9 bg-white border border-slate-300 focus:border-[#0d47c9] rounded-xl px-3 text-[13px] outline-none" /></div>
            <div className="overflow-y-auto pb-2">{contacts.map(e => <button key={e.id} type="button" onClick={() => openDirect(e)} className="w-[calc(100%-1rem)] mx-2 flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-[#e8efff] text-left cursor-pointer"><span className="relative"><UserAvatar employee={e} size="md" noRing />{isOnline(e.id) && <i className="absolute right-0 bottom-0 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />}</span><span className="min-w-0"><b className="block text-[13.5px] truncate">{e.name}</b><small className="text-slate-500">{e.position || e.department}</small></span></button>)}</div></div></div>)}
      {groupOpen && (
        <div className="absolute inset-0 z-50 bg-black/50 grid place-items-center p-4" role="dialog" aria-label="Tạo nhóm" data-testid="zalo-newgroup">
          <div className="bg-white border border-slate-200 shadow-xl rounded-2xl overflow-hidden w-full max-w-sm max-h-[85%] flex flex-col"><div className="flex items-center justify-between px-4 py-3 border-b border-slate-200"><b className="font-extrabold text-[14px] text-slate-800">Tạo nhóm trò chuyện</b><button type="button" onClick={() => setGroupOpen(false)} aria-label="Đóng" className="w-8 h-8 grid place-items-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button></div>
            <div className="p-3"><input value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="Tên nhóm" aria-label="Tên nhóm" className="w-full h-9 bg-white border border-slate-300 focus:border-[#0d47c9] rounded-xl px-3 text-[13px] outline-none" /></div>
            <div className="overflow-y-auto flex-1">{employees.filter(e => e.id !== me && e.hasSystemAccount).map(e => <label key={e.id} className="mx-2 flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-[#e8efff] cursor-pointer"><input type="checkbox" className="accent-[#0d47c9]" checked={groupMembers.includes(e.id)} onChange={() => setGroupMembers(toggleIn(groupMembers, e.id))} /><UserAvatar employee={e} size="sm" noRing /><span className="text-[13.5px]">{e.name}</span></label>)}</div>
            <div className="p-3 border-t border-slate-200 flex justify-end gap-2"><button type="button" onClick={() => setGroupOpen(false)} className="h-9 px-4 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 text-[13px] font-bold cursor-pointer">Hủy</button><button type="button" onClick={createGroup} style={{ color: '#ffffff' }} className="h-9 px-4 rounded-xl bg-[#0d47c9] hover:bg-[#0a3aa8] text-[13px] font-bold cursor-pointer">Tạo nhóm ({groupMembers.length})</button></div></div></div>)}
      {addMemberOpen && selected && (
        <div className="absolute inset-0 z-50 bg-black/50 grid place-items-center p-4" role="dialog" aria-label="Thêm thành viên">
          <div className="bg-white border border-slate-200 shadow-xl rounded-2xl overflow-hidden w-full max-w-sm max-h-[80%] flex flex-col"><div className="flex items-center justify-between px-4 py-3 border-b border-slate-200"><b className="font-extrabold text-[14px] text-slate-800">Thêm thành viên</b><button type="button" onClick={() => setAddMemberOpen(false)} aria-label="Đóng" className="w-8 h-8 grid place-items-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button></div>
            <div className="overflow-y-auto py-1">{employees.filter(e => e.hasSystemAccount && !selected.participantIds.includes(e.id)).map(e => <button key={e.id} type="button" onClick={() => addMember(e.id)} className="w-[calc(100%-1rem)] mx-2 flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-[#e8efff] text-left cursor-pointer"><UserAvatar employee={e} size="sm" noRing /><span className="text-[13.5px]">{e.name}</span></button>)}</div></div></div>)}
      {forwardMsg && (
        <div className="absolute inset-0 z-50 bg-black/50 grid place-items-center p-4" role="dialog" aria-label="Chuyển tiếp tin nhắn" data-testid="zalo-forward">
          <div className="bg-white border border-slate-200 shadow-xl rounded-2xl overflow-hidden w-full max-w-sm max-h-[85%] flex flex-col"><div className="flex items-center justify-between px-4 py-3 border-b border-slate-200"><b className="font-extrabold text-[14px] text-slate-800">Chuyển tiếp tin nhắn</b><button type="button" onClick={() => setForwardMsg(null)} aria-label="Đóng" className="w-8 h-8 grid place-items-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button></div>
            <div className="mx-3 mt-3 border-l-[3px] border-[#0d47c9] bg-[#e8efff] rounded-xl px-3 py-1.5 text-[12.5px] text-slate-600 line-clamp-2">{forwardMsg.content}</div>
            <div className="overflow-y-auto flex-1 py-1">{sortConversations(mine, prefs).map(c => <label key={c.id} className="mx-2 flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-[#e8efff] cursor-pointer"><input type="checkbox" className="accent-[#0d47c9]" checked={fwdTargets.includes(c.id)} onChange={() => setFwdTargets(toggleIn(fwdTargets, c.id))} data-testid="zalo-fwd-target" /><ConvAvatar conv={c} employees={employees} me={me} size={32} /><span className="text-[13.5px] truncate">{convName(c)}</span></label>)}</div>
            <div className="p-3 border-t border-slate-200 flex justify-end gap-2"><button type="button" onClick={() => setForwardMsg(null)} className="h-9 px-4 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 text-[13px] font-bold cursor-pointer">Hủy</button><button type="button" onClick={doForward} disabled={fwdTargets.length === 0} style={{ color: '#ffffff' }} className="h-9 px-4 rounded-xl bg-[#0d47c9] hover:bg-[#0a3aa8] text-[13px] font-bold disabled:opacity-40 cursor-pointer">Gửi ({fwdTargets.length})</button></div></div></div>)}
      {shot && <ChatImageEditor file={shot} variant="snip" initialTool="crop" onCancel={() => setShot(null)} onDone={f => { setShot(null); addFiles([f], 'image', true); }} />}
      {imgEdit && <ChatImageEditor file={imgEdit.file} onCancel={() => setImgEdit(null)} onDone={f => applyEditedImage(imgEdit.id, f)} />}
      {expanded && <div className="absolute inset-0 z-[60] bg-black/80 grid place-items-center p-4" onClick={() => setExpanded(null)} role="dialog" aria-label="Xem ảnh"><img src={expanded} alt="" className="max-w-full max-h-full rounded-lg" /></div>}
      {activityPid && createPortal(
        <ProjectActivityModal
          projectId={activityPid}
          viewerId={me}
          projectName={projects.find(p => p.id === activityPid)?.name || (selected ? convName(selected) : '')}
          onClose={() => setActivityPid(null)}
          onExport={onExportProjectLog && (canOpenProject ? canOpenProject(activityPid) : true) ? () => onExportProjectLog(activityPid) : undefined}
        />, document.body)}
    </div>
  );
}
