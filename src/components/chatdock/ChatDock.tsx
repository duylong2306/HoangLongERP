import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, X, Maximize2, Send, Search } from 'lucide-react';
import type { ChatMessage, Conversation, Employee } from '../../types';
import {
  getConversations, getMessages, addMessage, subscribeConversations, subscribeMessages, loadMessagesProgressive,
  markConversationRead, markMessagesReadByUser, getUserConversations,
} from '../../lib/chatStore';
import { filterConversations, sortConversations, listTime } from '../../lib/chatInfo';
import { prefsKey, readPrefs, type ChatPrefs } from '../../lib/chatPrefs';
import { companyScopedKey } from '../../lib/supabase';
import { usePresence } from '../../lib/presence';
import { isImeComposing } from '../../lib/ime';
import {
  type DockItem, openConv, closeConv, setMin, layout, addBubble, keepExisting, readDock, maxWindows, WINDOW_W, WINDOW_GAP,
} from '../../lib/chatDock';
import ConvAvatar from '../ConvAvatar';
import LoloChatIcon from '../LoloChatIcon';

// KHUNG CHAT DƯỚI ĐÁY (học Facebook web): làm việc ở bất kỳ menu nào vẫn chat được, không phải mở thêm cửa sổ LoLo.
//  • Nút chat ở thanh trên → danh sách "Đoạn chat" → chọn ai thì mở cửa sổ nhỏ ở góc phải dưới (tối đa 3 cái cạnh nhau).
//  • Thu nhỏ → bong bóng tròn xếp dọc bên phải; có tin mới ở hội thoại chưa mở → thêm bong bóng có số (không tự bung ra làm phiền).
//  • Điện thoại: chỉ một ngăn nửa màn hình phía trên thanh menu dưới.
//  • Ở menu Tin nhắn thì ẩn (đã có giao diện chat đầy đủ). Dữ liệu dùng chung chatStore với menu Tin nhắn nên tin luôn khớp nhau.
// Gửi được chữ; ảnh/tệp/thẻ việc… dùng nút "Mở trong Tin nhắn" (⤢) trên cửa sổ.

const BLUE = '#0d47c9';
const TWO_DAYS = 2 * 24 * 60 * 60 * 1000;
const POLL_MS = 8000;   // lưới an toàn khi kênh realtime chậm: hỏi nhẹ tin mới của cửa sổ đang bung

interface Props {
  currentUser: Employee;
  employees: Employee[];
  /** Menu đang mở — ở 'messages' thì ẩn các cửa sổ nổi */
  activeTab: string;
  /** Số tin chưa đọc hiện trên nút (đã tính theo cài đặt ẩn/hiện huy hiệu của App) */
  badge: number;
  /** Mở hội thoại trong menu Tin nhắn đầy đủ (null = chỉ mở menu) */
  onOpenMessages: (convId?: string) => void;
}

const useIsMobile = () => {
  const mq = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(max-width: 767px)') : null;
  const [m, setM] = useState(() => (mq ? mq.matches : false));
  useEffect(() => {
    if (!mq) return;
    const on = (e: MediaQueryListEvent) => setM(e.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return m;
};

const useViewportWidth = () => {
  const [w, setW] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  useEffect(() => { const on = () => setW(window.innerWidth); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  return w;
};

/** Tên hiển thị của hội thoại: 1-1 lấy tên người kia, còn lại lấy tên nhóm */
const nameOfConv = (c: Conversation, me: string, employees: Employee[]) =>
  (c.type === 'personal' ? (employees.find(e => e.id === c.participantIds.find(i => i !== me))?.name || c.name) : c.name).replace('📁 ', '');

export default function ChatDock({ currentUser, employees, activeTab, badge, onOpenMessages }: Props) {
  const me = currentUser.id;
  const isMobile = useIsMobile();
  const vw = useViewportWidth();
  const { isOnline } = usePresence();

  // ─── Dữ liệu hội thoại (dùng chung bộ nhớ đệm với menu Tin nhắn) ───
  const [convs, setConvs] = useState<Conversation[]>(() => getConversations());
  const [prefs, setPrefs] = useState<ChatPrefs>(() => readPrefs(companyScopedKey(prefsKey(me))));
  useEffect(() => {
    const unsub = subscribeConversations(me, () => setConvs(getConversations()));
    const reloadPrefs = () => setPrefs(readPrefs(companyScopedKey(prefsKey(me))));
    window.addEventListener('hl-chat-prefs-updated', reloadPrefs);
    setConvs(getConversations());   // đồng bộ lại: App có thể đã tải xong trước khi khung này gắn vào
    return () => { unsub(); window.removeEventListener('hl-chat-prefs-updated', reloadPrefs); };
  }, [me]);
  // Bộ nhớ đệm đổi mà không có sự kiện (vd vừa tải từ máy chủ xong): hỏi lại nhẹ mỗi 3 giây khi đang xem tab
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') setConvs(prev => { const n = getConversations(); return n.length === prev.length && n.every((c, i) => c === prev[i]) ? prev : n; }); }, 3000);
    return () => clearInterval(t);
  }, []);
  const mine = useMemo(() => getUserConversations(convs, me), [convs, me]);
  const byId = useMemo(() => new Map(mine.map(c => [c.id, c] as const)), [mine]);

  // ─── Danh sách cửa sổ: nhớ qua lần tải lại trang (theo người + công ty) ───
  const dockKey = useMemo(() => companyScopedKey(`hl_chat_dock_${me}`), [me]);
  const [items, setItems] = useState<DockItem[]>(() => readDock(localStorage.getItem(companyScopedKey(`hl_chat_dock_${me}`))));
  const update = useCallback((fn: (i: DockItem[]) => DockItem[]) => setItems(prev => { const next = fn(prev); try { localStorage.setItem(dockKey, JSON.stringify(next)); } catch { /* đầy bộ nhớ: bỏ qua */ } return next; }), [dockKey]);
  // Hội thoại đã bị xóa / không còn tham gia thì gỡ khỏi khung (chỉ khi đã có dữ liệu để so)
  useEffect(() => { if (mine.length) update(i => { const n = keepExisting(i, id => byId.has(id)); return n.length === i.length ? i : n; }); }, [byId]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Tin mới ở hội thoại CHƯA mở (và không tắt thông báo): thêm bong bóng có số. Chỉ phản ứng khi số chưa đọc TĂNG, nên lần tải đầu không bật loạt bong bóng.
  const lastUnread = useRef<Map<string, number> | null>(null);
  useEffect(() => {
    const cur = new Map(mine.map(c => [c.id, c.unreadCount || 0] as const));
    const prev = lastUnread.current;
    lastUnread.current = cur;
    if (!prev) return;
    const muted = new Set(prefs.muted);
    cur.forEach((n, id) => {
      if (n > (prev.get(id) || 0) && !muted.has(id) && byId.get(id)?.lastMessage?.senderId !== me) update(i => addBubble(i, id));
    });
  }, [mine]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ─── Danh sách "Đoạn chat" (hộp thả từ nút trên thanh trên) ───
  const [menuOpen, setMenuOpen] = useState(false);
  const [q, setQ] = useState('');
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const away = (e: MouseEvent) => { const t = e.target as Node; if (!menuRef.current?.contains(t) && !btnRef.current?.contains(t)) setMenuOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [menuOpen]);
  const nameOf = useCallback((c: Conversation) => nameOfConv(c, me, employees), [me, employees]);
  const listed = useMemo(() => sortConversations(filterConversations(mine, { userId: me, tab: 'all', category: 'all', query: q, prefs, nameOf }), prefs).slice(0, 30), [mine, me, q, prefs, nameOf]);

  const open = (id: string) => { update(i => openConv(i, id)); setMenuOpen(false); setQ(''); };
  // Mở từ nơi khác trong ứng dụng (vd nút "Nhắn tin" ở thẻ nhân sự) qua sự kiện, nếu về sau cần: hl-dock-open { conversationId }
  useEffect(() => {
    const on = (e: Event) => { const id = (e as CustomEvent).detail?.conversationId; if (id) open(id); };
    window.addEventListener('hl-dock-open', on);
    return () => window.removeEventListener('hl-dock-open', on);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const max = isMobile ? 1 : maxWindows(vw);
  const visibleItems = items.filter(i => byId.has(i.id));
  const { windows, bubbles } = layout(visibleItems, max);
  const hideFloating = activeTab === 'messages';   // menu Tin nhắn đã là giao diện chat đầy đủ

  const trigger = (
    <button ref={btnRef} type="button" className="lx-hbtn" title="Tin nhắn" id="notification_bell_btn" aria-label="Đoạn chat" aria-expanded={menuOpen} data-testid="chat-dock-button"
      onClick={() => setMenuOpen(o => !o)}>
      <LoloChatIcon solid={menuOpen} />
      {badge > 0 ? <span className="lx-hbadge" data-testid="chat-dock-badge">{badge > 99 ? '99+' : badge}</span> : null}
    </button>
  );

  const floating = hideFloating ? null : (
    <>
      {/* Hộp thả "Đoạn chat" */}
      {menuOpen && (
        <div ref={menuRef} data-testid="chat-dock-menu" className="fixed z-[60] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl"
          style={isMobile ? { left: 8, right: 8, top: 56, maxHeight: '70vh' } : { right: 16, top: 56, width: 360, maxHeight: 'min(560px, 80vh)' }}>
          <div className="flex items-center justify-between px-4 pt-3">
            <b className="text-[15px] text-slate-900">Đoạn chat</b>
            <button type="button" className="text-xs font-bold text-[#0d47c9] hover:underline" onClick={() => { setMenuOpen(false); onOpenMessages(); }}>Mở trong Tin nhắn</button>
          </div>
          <div className="px-3 py-2">
            <div className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 focus-within:border-[#bcd0ff]">
              <Search className="h-4 w-4 text-slate-400" />
              <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Tìm người, nhóm, dự án…" aria-label="Tìm đoạn chat" className="chat-plain-input min-w-0 flex-1 bg-transparent text-[13px] outline-none" />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
            {listed.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-slate-500">{q ? 'Không tìm thấy đoạn chat nào.' : 'Chưa có đoạn chat nào.'}</p>}
            {listed.map(c => {
              const unread = prefs.muted.includes(c.id) ? 0 : (c.unreadCount || 0);
              const lm = c.lastMessage;
              return (
                <button key={c.id} type="button" onClick={() => open(c.id)} data-testid="chat-dock-item"
                  className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-[#e8efff]">
                  <ConvAvatar conv={c} employees={employees} me={me} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2"><b className={`truncate text-[13.5px] ${unread ? 'font-extrabold text-slate-900' : 'font-semibold text-slate-800'}`}>{nameOf(c)}</b>
                      <span className="ml-auto shrink-0 text-[11px] text-slate-500">{listTime(c.lastMessageAt)}</span></span>
                    <span className={`block truncate text-[12px] ${unread ? 'font-bold text-slate-800' : 'text-slate-500'}`}>
                      {lm ? `${lm.senderId === me ? 'Bạn: ' : (c.type === 'personal' ? '' : `${lm.senderName.split(' ').slice(-1)[0]}: `)}${lm.deleted ? 'Tin nhắn đã được thu hồi' : lm.content}` : 'Chưa có tin nhắn'}
                    </span>
                  </span>
                  {unread > 0 && <span className="shrink-0 rounded-full bg-[#0d47c9] px-1.5 text-[10px] font-extrabold leading-4 text-white">{unread > 99 ? '99+' : unread}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Cửa sổ chat + cột bong bóng ở góc phải dưới. Điện thoại: nằm trên thanh menu dưới. */}
      <div className="pointer-events-none fixed z-[48] flex items-end" style={{ bottom: isMobile ? 'calc(var(--lx-bnav, 56px) + var(--lx-bsafe, 0px))' : 0, gap: WINDOW_GAP, left: isMobile ? 0 : undefined, right: isMobile ? 0 : 12 }}>
        {/* Mới mở nằm sát mép phải (như Facebook), cái cũ đẩy sang trái */}
        {[...windows].reverse().map(id => {
          const c = byId.get(id)!;
          return (
            <ChatWindow key={id} conv={c} me={me} currentUser={currentUser} employees={employees} name={nameOf(c)} mobile={isMobile}
              online={c.type === 'personal' && isOnline(c.participantIds.find(i => i !== me))}
              onMin={() => update(i => setMin(i, id, true))} onClose={() => update(i => closeConv(i, id))}
              onExpand={() => { update(i => closeConv(i, id)); onOpenMessages(id); }} />
          );
        })}
        {bubbles.length > 0 && !(isMobile && windows.length > 0) && (
          <div className="pointer-events-auto flex flex-col items-center gap-2.5 pb-3" style={isMobile ? { marginLeft: 'auto', paddingRight: 4 } : undefined}>
            {bubbles.map(id => {
              const c = byId.get(id)!; const unread = prefs.muted.includes(id) ? 0 : (c.unreadCount || 0);
              return (
                <div key={id} className="group relative">
                  <button type="button" title={nameOf(c)} aria-label={`Mở chat ${nameOf(c)}`} data-testid="chat-dock-bubble" onClick={() => update(i => setMin(openConv(i, id), id, false))}
                    className="grid h-11 w-11 place-items-center overflow-hidden rounded-full border-2 border-white bg-white shadow-lg hover:scale-105 transition-transform">
                    <ConvAvatar conv={c} employees={employees} me={me} size={40} showCount={false} />
                  </button>
                  {unread > 0 && <span className="absolute -right-1 -top-1 grid min-w-[18px] place-items-center rounded-full bg-[#ff3b30] px-1 text-[10px] font-extrabold leading-[18px] text-white ring-2 ring-white">{unread > 99 ? '99+' : unread}</span>}
                  <button type="button" aria-label={`Đóng chat ${nameOf(c)}`} onClick={() => update(i => closeConv(i, id))}
                    className="absolute -left-1.5 -top-1.5 hidden h-5 w-5 place-items-center rounded-full bg-slate-700 text-white shadow group-hover:grid"><X className="h-3 w-3" /></button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );

  return <>{trigger}{typeof document !== 'undefined' && floating ? createPortal(floating, document.body) : null}</>;
}

/** Một cửa sổ chat: tiêu đề (thu nhỏ / mở rộng / đóng), danh sách tin, ô nhập. */
function ChatWindow({ conv, me, currentUser, employees, name, online, mobile, onMin, onClose, onExpand }: {
  conv: Conversation; me: string; currentUser: Employee; employees: Employee[]; name: string; online: boolean; mobile: boolean;
  onMin: () => void; onClose: () => void; onExpand: () => void;
}) {
  const convId = conv.id;
  const [msgs, setMsgs] = useState<ChatMessage[]>(() => getMessages(convId));
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);   // đang ở sát đáy thì tin mới tự cuộn xuống; đang đọc tin cũ thì không giật
  const cutoff = useRef(new Date(Date.now() - TWO_DAYS).toISOString());

  useEffect(() => {
    let alive = true;
    const refresh = (m?: ChatMessage[], kind?: 'insert' | 'update') => {
      if (!alive) return;
      setMsgs(m || getMessages(convId));
      // Chỉ tin mới (insert) mới đánh dấu đã đọc lại — sự kiện cập nhật không (tránh vòng lặp ghi → sự kiện → ghi)
      if (kind !== 'update' && document.visibilityState === 'visible') { markConversationRead(convId, me); markMessagesReadByUser(convId, me); }
    };
    refresh();
    // Lấy mốc 2 ngày quanh tin cuối (nhóm lâu không nhắn thì vẫn thấy vài tin gần nhất)
    const latest = conv.lastMessageAt ? new Date(conv.lastMessageAt).getTime() : Date.now();
    const from = new Date(Math.min(Date.now() - TWO_DAYS, latest - TWO_DAYS)).toISOString();
    cutoff.current = from;
    loadMessagesProgressive(convId, { fromIso: from }, () => refresh(undefined, 'update')).then(() => { refresh(undefined, 'update'); markConversationRead(convId, me); markMessagesReadByUser(convId, me); });
    const unsub = subscribeMessages(convId, (m, kind) => refresh(m, kind));
    const timer = setInterval(() => { if (document.visibilityState === 'visible') loadMessagesProgressive(convId, { fromIso: cutoff.current }).then(() => refresh(undefined, 'update')).catch(() => {}); }, POLL_MS);
    return () => { alive = false; unsub(); clearInterval(timer); };
  }, [convId, me]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Tự cuộn xuống đáy khi có tin mới (nếu đang ở đáy)
  useEffect(() => { const el = listRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [msgs]);

  const shown = useMemo(() => msgs.filter(m => new Date(m.createdAt).getTime() >= new Date(cutoff.current).getTime()), [msgs]);
  const group = conv.type !== 'personal';

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    stick.current = true;
    // Bắt @tên như menu Tin nhắn để người được nhắc nhận thông báo
    const names: string[] = []; const re = /@([^\s,.:;!?]+)/g; let m;
    while ((m = re.exec(body)) !== null) if (!names.includes(m[1])) names.push(m[1]);
    try {
      await addMessage({
        conversationId: convId, senderId: me, senderName: currentUser.name, senderRole: currentUser.role || 'member',
        content: body, mentions: names.length ? names : undefined,
      }, () => { setMsgs(getMessages(convId)); setText(''); setSending(false); });   // hiện tin và xóa ô nhập ngay, ghi lên máy chủ chạy sau
    } finally { setSending(false); }
  };

  const wrapStyle: React.CSSProperties = mobile
    ? { width: '100%', height: '62vh', borderRadius: '16px 16px 0 0' }
    : { width: WINDOW_W, height: 440, borderRadius: '14px 14px 0 0' };

  return (
    <section className="pointer-events-auto flex flex-col overflow-hidden border border-slate-300 bg-white shadow-2xl" style={wrapStyle} data-testid="chat-dock-window" aria-label={`Chat với ${name}`}>
      <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white px-2.5 py-2">
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={onMin} title="Thu nhỏ">
          <span className="relative shrink-0"><ConvAvatar conv={conv} employees={employees} me={me} size={32} showCount={false} />
            {online && <i className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-green-500" />}</span>
          <span className="min-w-0"><b className="block truncate text-[13px] text-slate-900">{name}</b>
            {online ? <small className="block text-[10.5px] font-semibold text-green-600">Đang hoạt động</small> : group ? <small className="block text-[10.5px] text-slate-500">{conv.participantIds.length} thành viên</small> : null}</span>
        </button>
        <button type="button" onClick={onExpand} title="Mở trong Tin nhắn (gửi ảnh, tệp, thẻ việc…)" aria-label="Mở trong Tin nhắn" className="grid h-7 w-7 place-items-center rounded-full text-[#0d47c9] hover:bg-[#e8efff]"><Maximize2 className="h-3.5 w-3.5" /></button>
        <button type="button" onClick={onMin} title="Thu nhỏ" aria-label="Thu nhỏ" className="grid h-7 w-7 place-items-center rounded-full text-[#0d47c9] hover:bg-[#e8efff]"><Minus className="h-4 w-4" /></button>
        <button type="button" onClick={onClose} title="Đóng" aria-label="Đóng" className="grid h-7 w-7 place-items-center rounded-full text-[#0d47c9] hover:bg-[#e8efff]"><X className="h-4 w-4" /></button>
      </header>

      <div ref={listRef} className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto bg-white px-2.5 py-2"
        onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60; }}>
        {shown.length === 0 && <p className="m-auto text-center text-[12px] text-slate-400">Chưa có tin nhắn gần đây.<br />Gõ tin đầu tiên bên dưới.</p>}
        {shown.map((m, i) => <DockMessage key={m.id} m={m} mine={m.senderId === me} showName={group && m.senderId !== me && shown[i - 1]?.senderId !== m.senderId} />)}
      </div>

      <div className="flex shrink-0 items-end gap-2 border-t border-slate-200 p-2">
        <textarea value={text} rows={1} aria-label="Nhập tin nhắn" placeholder={`Nhắn tới ${name}`}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !isImeComposing(e)) { e.preventDefault(); send(); } }}   // Enter gửi; Shift+Enter xuống dòng; đang gõ dấu tiếng Việt thì Enter chỉ chốt chữ
          className="chat-plain-input max-h-24 min-h-[34px] min-w-0 flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-[13px] outline-none focus:border-[#bcd0ff]" />
        <button type="button" onClick={send} disabled={!text.trim() || sending} aria-label="Gửi" title="Gửi"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white disabled:opacity-40" style={{ background: BLUE }}><Send className="h-4 w-4" /></button>
      </div>
    </section>
  );
}

/** Một tin trong cửa sổ nhỏ: chữ, ảnh/tệp (xem nhanh), thẻ việc (chỉ tiêu đề), tin hệ thống, tin đã thu hồi. */
function DockMessage({ m, mine, showName }: { m: ChatMessage; mine: boolean; showName: boolean }) {
  const time = new Date(m.createdAt);
  const stamp = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')} ${time.getDate()}/${time.getMonth() + 1}`;
  if (m.system) return <p className="self-center rounded-full bg-slate-100 px-2.5 py-0.5 text-center text-[11px] text-slate-500">{m.content}</p>;
  if (m.deleted) return <p className={`max-w-[80%] rounded-2xl border border-dashed border-slate-300 px-3 py-1.5 text-[12px] italic text-slate-400 ${mine ? 'self-end' : 'self-start'}`}>Tin nhắn đã được thu hồi</p>;
  const card = m.relatedEntity?.card;
  return (
    <div className={`flex max-w-[82%] flex-col ${mine ? 'items-end self-end' : 'items-start self-start'}`} title={stamp}>
      {showName && <small className="mb-0.5 ml-2 text-[10.5px] font-semibold text-slate-500">{m.senderName}</small>}
      {m.replyTo && <small className="mb-0.5 max-w-full truncate rounded-lg bg-slate-100 px-2 py-0.5 text-[10.5px] text-slate-500">↪ {m.replyTo.senderName}: {m.replyTo.content}</small>}
      {(m.attachments || []).map(a => a.type === 'image' || a.type === 'camera'
        ? <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="mb-1 block overflow-hidden rounded-xl border border-slate-200"><img src={a.url} alt={a.name} loading="lazy" className="max-h-40 max-w-full object-cover" /></a>
        : <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="mb-1 truncate rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[12px] font-semibold text-[#0d47c9] hover:underline">📎 {a.name}</a>)}
      {card && <div className="mb-1 rounded-xl border border-[#bcd0ff] bg-[#e8efff] px-2.5 py-1.5 text-[12px]"><b className="block text-[#0d47c9]">{card.title}</b>{card.sub && <span className="text-slate-600">{card.sub}</span>}<span className="mt-0.5 block text-[10.5px] text-slate-500">Mở trong Tin nhắn để xử lý</span></div>}
      {m.content && !(m.attachments?.length && /^📎 /.test(m.content)) && (
        <p className={`whitespace-pre-wrap break-words rounded-2xl px-3 py-1.5 text-[13px] leading-snug ${mine ? 'bg-[#0d47c9] text-white' : 'bg-slate-100 text-slate-900'}`} style={mine ? { color: '#ffffff' } : undefined}>{m.content}</p>
      )}
    </div>
  );
}
