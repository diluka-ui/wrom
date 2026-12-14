// ====== CONFIG: Supabase project values (publishable key is safe in the browser) ======
const SUPABASE_URL = 'https://zosztejvjpphdyqcgcdy.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_nTfE1I3wAvN8cgY7I0_Jkw_WbBYsxVt';
// ========================================================

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);
const PAGE = 40;

// ---------- icons ----------
const P = {
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L3 21l1.9-6.2A8 8 0 1 1 21 12z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  dots: '<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  back: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  clip: '<path d="M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
  smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  send: '<path d="M3 20l18-8L3 4v6l11 2-11 2z" fill="currentColor"/>',
};
const svg = (n, s = 22) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`;
document.querySelectorAll('[data-i]').forEach((el) => { el.innerHTML = svg(el.dataset.i, +el.dataset.s || 22); });
const TICK1 = '<svg viewBox="0 0 16 11" width="16" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6l3.5 3.5L12 1.5"/></svg>';
const TICK2 = '<svg viewBox="0 0 20 11" width="20" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6l3.5 3.5L12 1.5M8 9.5l.5.5L16 1.5"/></svg>';

// ---------- state ----------
let me = null, myName = '', active = null, channel = null, presence = null, pstate = {};
let signup = false, typingTimer = null, isTyping = false, replyTo = null, groupMode = false;
let loadingOlder = false, lastLoad = 0, lastDay = '', lastSender = '';
const chats = new Map();   // id -> { c, last, unread, cleared }
const store = new Map();   // id -> { msgs, more }
const els = new Map();     // message id -> element (active chat)
const nameOf = {};
let contacts = [];

// ---------- helpers ----------
const COLORS = ['#00a884', '#53bdeb', '#e26ab6', '#d99a1c', '#9b7bff', '#ff7a59', '#2fb5a0'];
const colorOf = (s) => COLORS[[...(s || '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
function paint(el, name) { el.textContent = (name || '?').trim()[0] || '?'; el.style.background = colorOf(name); }
const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const note = (t) => { $('side-msg').textContent = t || ''; if (t) setTimeout(() => { if ($('side-msg').textContent === t) note(); }, 6000); };
function dayLabel(d) {
  const x = new Date(d), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1);
  return sameDay(x, t) ? 'Today' : sameDay(x, y) ? 'Yesterday' : x.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}
function listTime(d) {
  const x = new Date(d), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1);
  return sameDay(x, t) ? fmtTime(d) : sameDay(x, y) ? 'Yesterday' : x.toLocaleDateString([], { day: 'numeric', month: 'short' });
}
const otherOf = (c) => c.conversation_members.find((m) => m.user_id !== me.id);
function chatName(c) {
  if (c.title) return c.title;
  const o = otherOf(c);
  return o ? (o.profile.display_name || o.profile.username) : 'Chat';
}
const previewOf = (m) => (m.deleted_at ? 'This message was deleted' : m.body || 'Photo');
const CHAT_SELECT = 'id,title,is_group,conversation_members(user_id,last_read_at,profile:profiles(username,display_name))';

try { document.documentElement.dataset.theme = localStorage.getItem('wrom-theme') || 'dark'; } catch (_) {}

// ---------- popup menu ----------
function hideMenu() { $('menu').hidden = true; }
function showMenu(ev, items) {
  ev.stopPropagation();
  const m = $('menu');
  m.innerHTML = '';
  items.filter(Boolean).forEach((it) => {
    const b = document.createElement('button');
    b.textContent = it.label; if (it.danger) b.className = 'danger';
    b.onclick = () => { hideMenu(); it.fn(); };
    m.appendChild(b);
  });
  if (!m.children.length) return;
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(ev.clientX, innerWidth - r.width - 8)) + 'px';
  m.style.top = Math.max(8, Math.min(ev.clientY, innerHeight - r.height - 8)) + 'px';
}
document.addEventListener('click', hideMenu);

// ---------- Auth ----------
$('toggle').onclick = (e) => {
  e.preventDefault();
  signup = !signup;
  $('username').hidden = !signup; $('username').required = signup;
  $('auth-btn').textContent = signup ? 'Sign up' : 'Sign in';
  $('auth-sub').textContent = signup ? 'Create your account' : 'Sign in to continue';
  $('toggle').textContent = signup ? 'Have an account? Sign in' : 'No account? Sign up';
  $('auth-msg').textContent = '';
};
$('auth-form').onsubmit = async (e) => {
  e.preventDefault();
  const email = $('email').value.trim(), password = $('password').value;
  $('auth-msg').textContent = '...';
  let res;
  if (signup) {
    const username = $('username').value.trim().toLowerCase();
    res = await sb.auth.signUp({ email, password, options: { data: { username, display_name: username } } });
    if (!res.error && !res.data.session) { $('auth-msg').textContent = 'Check your email to confirm, then sign in.'; return; }
  } else res = await sb.auth.signInWithPassword({ email, password });
  $('auth-msg').textContent = res.error ? res.error.message : '';
  if (!res.error && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
};
sb.auth.onAuthStateChange((_e, session) => { if (session) start(session.user); else stop(); });

async function start(user) {
  if (me && me.id === user.id) return;
  me = user;
  $('auth-view').hidden = true; $('app-view').hidden = false;
  const { data: prof } = await sb.from('profiles').select('username,display_name').eq('id', me.id).maybeSingle();
  myName = prof ? (prof.display_name || prof.username) : '';
  paint($('me-btn'), myName);
  loadChats(true); loadContacts();
  channel = sb.channel('wrom-all')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => onMessage(p.new))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (p) => {
      const m = store.get(p.new.conversation_id)?.msgs.find((x) => x.id === p.new.id);
      if (m) { Object.assign(m, p.new); if (p.new.conversation_id === active) updateBubble(m); }
      const e = chats.get(p.new.conversation_id);
      if (e?.last?.id === p.new.id) { Object.assign(e.last, p.new); renderList(); }
    })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversation_members' }, (p) => {
      const e = chats.get(p.new.conversation_id);
      const m = e && e.c.conversation_members.find((x) => x.user_id === p.new.user_id);
      if (m) m.last_read_at = p.new.last_read_at;
      if (p.new.conversation_id === active) refreshTicks();
    })
    .subscribe();
  presence = sb.channel('wrom-presence', { config: { presence: { key: me.id } } });
  presence.on('presence', { event: 'sync' }, () => { pstate = presence.presenceState(); renderList(); updateStatus(); })
    .subscribe(async (st) => { if (st === 'SUBSCRIBED') await presence.track({ typing_in: null }); });
}
function stop() {
  me = null; active = null; chats.clear(); store.clear(); els.clear(); pstate = {}; contacts = [];
  if (channel) { sb.removeChannel(channel); channel = null; }
  if (presence) { sb.removeChannel(presence); presence = null; }
  $('app-view').hidden = true; $('auth-view').hidden = false;
  document.body.classList.remove('chat-open'); $('chat').classList.add('empty');
  document.title = 'WROM Messenger';
}
window.addEventListener('focus', () => { if (me) { loadChats(); markRead(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && me) markRead(); });

// ---------- sidebar menu / profile ----------
$('menu-btn').onclick = (ev) => showMenu(ev, [
  { label: 'Edit my name', fn: editName },
  { label: 'Switch light / dark theme', fn: toggleTheme },
  { label: 'Log out', danger: true, fn: () => sb.auth.signOut() },
]);
$('me-btn').onclick = (ev) => showMenu(ev, [{ label: 'Edit my name', fn: editName }]);
function toggleTheme() {
  const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem('wrom-theme', t); } catch (_) {}
}
async function editName() {
  const n = (prompt('Your name', myName) || '').trim().slice(0, 30);
  if (!n || n === myName) return;
  const { error } = await sb.from('profiles').update({ display_name: n }).eq('id', me.id);
  if (error) return note(error.message);
  myName = n; nameOf[me.id] = n; paint($('me-btn'), n);
}

// ---------- presence / typing ----------
const setTyping = (v) => { if (presence) presence.track({ typing_in: v }); };
const typers = (cid) => Object.entries(pstate).filter(([k, v]) => k !== me.id && v.some((x) => x.typing_in === cid)).map(([k]) => k);
function stopTyping() { clearTimeout(typingTimer); if (isTyping) { isTyping = false; setTyping(null); } }
$('msg-input').oninput = () => {
  if (!active) return;
  if (!isTyping) { isTyping = true; setTyping(active); }
  clearTimeout(typingTimer); typingTimer = setTimeout(stopTyping, 2500);
};
function updateStatus() {
  const e = active && chats.get(active);
  if (!e) return;
  const t = typers(active);
  let s = '', on = false;
  if (t.length) { s = e.c.is_group ? (nameOf[t[0]] || 'Someone') + ' is typing…' : 'typing…'; on = true; }
  else if (e.c.is_group) s = e.c.conversation_members.map((m) => m.user_id === me.id ? 'You' : (nameOf[m.user_id] || '')).join(', ');
  else { const o = otherOf(e.c); if (o && pstate[o.user_id]) { s = 'online'; on = true; } }
  $('chat-status').textContent = s; $('chat-status').className = on ? 'on' : '';
}

// ---------- chat list ----------
async function loadChats(force) {
  if (!force && Date.now() - lastLoad < 20000) return;
  lastLoad = Date.now();
  const { data, error } = await sb.from('conversation_members')
    .select('cleared_at,conversation:conversations(' + CHAT_SELECT + ')').eq('user_id', me.id).eq('hidden', false);
  if (error) return note(error.message);
  const ids = data.map((r) => r.conversation.id);
  let all = [];
  if (ids.length) {
    const { data: ms } = await sb.from('messages').select('id,conversation_id,body,attachment_url,deleted_at,created_at,sender_id')
      .in('conversation_id', ids).order('created_at', { ascending: false }).limit(500);
    all = ms || [];
  }
  chats.forEach((_, id) => { if (!ids.includes(id)) chats.delete(id); });
  data.forEach(({ cleared_at, conversation: c }) => {
    c.conversation_members.forEach((m) => { nameOf[m.user_id] = m.profile.display_name || m.profile.username; });
    const mine = c.conversation_members.find((m) => m.user_id === me.id);
    const readTs = new Date(mine ? mine.last_read_at : 0), clr = cleared_at ? new Date(cleared_at) : 0;
    const mm = all.filter((m) => m.conversation_id === c.id && new Date(m.created_at) > clr);
    const prev = chats.get(c.id);
    chats.set(c.id, {
      c, cleared: cleared_at, last: mm[0] || (prev && !cleared_at ? prev.last : null),
      unread: c.id === active ? 0 : mm.filter((m) => m.sender_id !== me.id && new Date(m.created_at) > readTs).length,
    });
  });
  if (active && !chats.has(active)) closeChat();
  renderList(); updateStatus();
}

let rq = false;
function renderList() { if (rq) return; rq = true; requestAnimationFrame(() => { rq = false; drawList(); }); }
function drawList() {
  if (!me) return;
  const q = $('search').value.trim().toLowerCase();
  const items = [...chats.values()].filter((e) => chatName(e.c).toLowerCase().includes(q))
    .sort((a, b) => new Date(b.last?.created_at || 0) - new Date(a.last?.created_at || 0));
  const ul = $('chat-list'), frag = document.createDocumentFragment();
  let total = 0;
  items.forEach((e) => {
    total += e.unread;
    const name = chatName(e.c), li = document.createElement('li');
    if (e.c.id === active) li.className = 'active';
    const av = document.createElement('div'); av.className = 'av'; paint(av, name);
    const o = !e.c.is_group && otherOf(e.c);
    if (o && pstate[o.user_id]) av.classList.add('online');
    const ci = document.createElement('div'); ci.className = 'ci';
    const r1 = document.createElement('div'); r1.className = 'row';
    const n = document.createElement('span'); n.className = 'cname'; n.textContent = name;
    const t = document.createElement('span'); t.className = 'ctime' + (e.unread ? ' new' : ''); t.textContent = e.last ? listTime(e.last.created_at) : '';
    r1.append(n, t);
    const r2 = document.createElement('div'); r2.className = 'row';
    const p = document.createElement('span'); p.className = 'cprev';
    const ty = typers(e.c.id);
    if (ty.length) { p.classList.add('typing'); p.textContent = e.c.is_group ? (nameOf[ty[0]] || 'Someone') + ' is typing…' : 'typing…'; }
    else p.textContent = e.last ? (e.last.sender_id === me.id ? 'You: ' : '') + previewOf(e.last) : 'No messages yet';
    r2.append(p);
    if (e.unread) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = e.unread; r2.append(b); }
    ci.append(r1, r2); li.append(av, ci);
    li.onclick = () => openChat(e.c.id);
    li.oncontextmenu = (ev) => { ev.preventDefault(); showMenu(ev, [{ label: 'Delete chat', danger: true, fn: () => deleteChat(e.c.id) }]); };
    frag.appendChild(li);
  });
  ul.replaceChildren(frag);
  document.title = (total ? '(' + total + ') ' : '') + 'WROM Messenger';
}
$('search').oninput = renderList;

// ---------- contacts / new chat ----------
async function loadContacts() {
  const { data } = await sb.from('contacts').select('profile:profiles!contact_id(id,username,display_name)');
  contacts = (data || []).map((r) => r.profile).filter(Boolean)
    .sort((a, b) => (a.display_name || a.username).localeCompare(b.display_name || b.username));
  contacts.forEach((p) => { nameOf[p.id] = p.display_name || p.username; });
  renderContacts();
}
function openSheet(group) {
  groupMode = !!group;
  $('sheet').hidden = false;
  $('sheet-title').textContent = groupMode ? 'New group' : 'New chat';
  $('group-form').hidden = !groupMode; $('add-contact').hidden = groupMode; $('group-btn').hidden = groupMode;
  renderContacts();
}
const closeSheet = () => { $('sheet').hidden = true; groupMode = false; };
$('new-btn').onclick = () => openSheet(false);
$('sheet-back').onclick = closeSheet;
$('group-btn').onclick = () => openSheet(true);

function renderContacts() {
  const ul = $('contact-list'), frag = document.createDocumentFragment();
  if (!contacts.length) { const li = document.createElement('li'); li.style.cursor = 'default'; li.className = 'ci'; li.textContent = 'No contacts yet. Add one by username above.'; li.style.color = 'var(--muted)'; li.style.padding = '12px 16px'; frag.appendChild(li); }
  contacts.forEach((p) => {
    const name = p.display_name || p.username, li = document.createElement('li');
    const av = document.createElement('div'); av.className = 'av sm'; paint(av, name);
    const ci = document.createElement('div'); ci.className = 'ci';
    const nm = document.createElement('div'); nm.className = 'cname'; nm.textContent = name;
    const un = document.createElement('small'); un.textContent = '@' + p.username;
    ci.append(nm, un); li.append(av, ci);
    if (groupMode) {
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = p.id; li.appendChild(cb);
      li.onclick = (ev) => { if (ev.target !== cb) cb.checked = !cb.checked; };
    } else {
      const del = document.createElement('button'); del.className = 'icon'; del.innerHTML = svg('trash', 20); del.title = 'Delete contact';
      del.onclick = (ev) => { ev.stopPropagation(); removeContact(p); };
      li.appendChild(del);
      li.onclick = () => startDM(p);
    }
    frag.appendChild(li);
  });
  ul.replaceChildren(frag);
}

$('add-contact').onsubmit = async (e) => {
  e.preventDefault();
  const uname = $('new-user').value.trim().replace(/^@/, '').toLowerCase();
  note();
  const { data: p, error } = await sb.from('profiles').select('id,username,display_name').eq('username', uname).maybeSingle();
  if (error) return note(error.message);
  if (!p) return note('User not found');
  if (p.id === me.id) return note("That's you");
  $('new-user').value = '';
  if (!contacts.some((c) => c.id === p.id)) {
    const { error: e2 } = await sb.from('contacts').insert({ contact_id: p.id });
    if (e2 && e2.code !== '23505') return note(e2.message);
    await loadContacts();
  }
  startDM(p);
};
async function removeContact(p) {
  if (!confirm('Delete contact ' + (p.display_name || p.username) + '? Your chat with them stays.')) return;
  const { error } = await sb.from('contacts').delete().eq('contact_id', p.id);
  if (error) return note(error.message);
  contacts = contacts.filter((c) => c.id !== p.id); renderContacts();
}

async function startDM(p) {
  closeSheet();
  const ex = [...chats.values()].find((x) => !x.c.is_group && x.c.conversation_members.some((m) => m.user_id === p.id));
  if (ex) return openChat(ex.c.id);
  const { data } = await sb.from('conversation_members').select('conversation:conversations(' + CHAT_SELECT + ')').eq('user_id', me.id).eq('hidden', true);
  const h = (data || []).find((r) => !r.conversation.is_group && r.conversation.conversation_members.some((m) => m.user_id === p.id));
  if (h) {
    await sb.from('conversation_members').update({ hidden: false }).eq('conversation_id', h.conversation.id).eq('user_id', me.id);
    await loadChats(true); return openChat(h.conversation.id);
  }
  createChat(false, null, [p.id]);
}
$('group-form').onsubmit = (e) => {
  e.preventDefault();
  const ids = [...document.querySelectorAll('#contact-list input:checked')].map((c) => c.value);
  const title = $('g-name').value.trim();
  if (!title) return note('Give the group a name');
  if (!ids.length) return note('Select at least one contact');
  $('g-name').value = ''; closeSheet();
  createChat(true, title, ids);
};
async function createChat(isGroup, title, userIds) {
  const { data: conv, error } = await sb.from('conversations').insert({ is_group: isGroup, title }).select().single();
  if (error) return note(error.message);
  const rows = [me.id, ...userIds].map((u) => ({ conversation_id: conv.id, user_id: u }));
  const { error: e2 } = await sb.from('conversation_members').insert(rows);
  if (e2) return note(e2.message);
  await loadChats(true);
  openChat(conv.id);
}

// ---------- messages ----------
async function fetchMsgs(cid, before) {
  const e = chats.get(cid);
  let q = sb.from('messages').select('*').eq('conversation_id', cid).order('created_at', { ascending: false }).limit(PAGE);
  if (before) q = q.lt('created_at', before);
  if (e && e.cleared) q = q.gt('created_at', e.cleared);
  const { data, error } = await q;
  if (error) { note(error.message); return []; }
  return data.reverse();
}

async function openChat(id) {
  const e = chats.get(id);
  if (!e) return;
  stopTyping(); cancelReply(); $('emoji').hidden = true;
  active = id; e.unread = 0;
  const name = chatName(e.c);
  $('chat-title').textContent = name; paint($('chat-av'), name);
  $('chat').classList.remove('empty'); document.body.classList.add('chat-open');
  renderList(); updateStatus();
  let s = store.get(id);
  if (!s) {
    $('messages').innerHTML = '';
    const arr = await fetchMsgs(id);
    if (id !== active) return;
    s = { msgs: arr, more: arr.length === PAGE }; store.set(id, s);
  }
  renderAll();
  if (s.msgs.length) e.last = s.msgs[s.msgs.length - 1];
  markRead();
  if (innerWidth > 700) $('msg-input').focus();
}

function renderAll(anchor) {
  const box = $('messages'), prevH = box.scrollHeight, s = store.get(active);
  const frag = document.createDocumentFragment();
  els.clear(); lastDay = ''; lastSender = '';
  (s ? s.msgs : []).forEach((m) => appendEl(m, frag));
  box.replaceChildren(frag);
  box.scrollTop = anchor ? box.scrollHeight - prevH : box.scrollHeight;
}
function appendEl(m, parent) {
  const day = new Date(m.created_at).toDateString();
  if (day !== lastDay) {
    lastDay = day; lastSender = '';
    const d = document.createElement('div'); d.className = 'day'; d.textContent = dayLabel(m.created_at);
    parent.appendChild(d);
  }
  const cont = lastSender === m.sender_id;
  lastSender = m.sender_id;
  parent.appendChild(buildBubble(m, cont));
}
$('messages').onscroll = async () => {
  const box = $('messages'), s = store.get(active);
  if (box.scrollTop > 80 || loadingOlder || !s || !s.more || !s.msgs.length) return;
  loadingOlder = true;
  const cid = active, older = await fetchMsgs(cid, s.msgs[0].created_at);
  loadingOlder = false;
  if (cid !== active) return;
  if (older.length < PAGE) s.more = false;
  s.msgs = older.concat(s.msgs); renderAll(true);
};

const findMsg = (id) => store.get(active)?.msgs.find((x) => x.id === id);
function buildBubble(m, cont) {
  const e = chats.get(active), mine = m.sender_id === me.id, div = document.createElement('div');
  div.className = 'bubble' + (mine ? ' mine' : '') + (cont ? ' cont' : '') + (m.deleted_at ? ' deleted' : '');
  div.dataset.id = m.id;
  if (!mine && !cont && e && e.c.is_group) {
    const w = document.createElement('span'); w.className = 'who';
    w.textContent = nameOf[m.sender_id] || ''; w.style.color = colorOf(nameOf[m.sender_id]); div.appendChild(w);
  }
  if (m.deleted_at) { const t = document.createElement('span'); t.textContent = 'This message was deleted'; div.appendChild(t); }
  else {
    if (m.reply_to) {
      const r = findMsg(m.reply_to), q = document.createElement('span'); q.className = 'quote';
      const b = document.createElement('b'), t = document.createElement('span');
      b.textContent = r ? (r.sender_id === me.id ? 'You' : nameOf[r.sender_id] || '') : 'Message';
      t.textContent = r ? previewOf(r) : 'Original message';
      q.append(b, t);
      q.onclick = (ev) => { ev.stopPropagation(); const t2 = els.get(m.reply_to); if (t2) { t2.scrollIntoView({ block: 'center', behavior: 'smooth' }); t2.classList.add('flash'); setTimeout(() => t2.classList.remove('flash'), 1000); } };
      div.appendChild(q);
    }
    if (m.attachment_url) {
      const img = document.createElement('img'); img.className = 'media'; img.src = m.attachment_url;
      img.onclick = (ev) => { ev.stopPropagation(); $('lb-img').src = img.src; $('lightbox').hidden = false; };
      img.onload = () => { const b = $('messages'); if (b.scrollHeight - b.scrollTop - b.clientHeight < 400) b.scrollTop = b.scrollHeight; };
      div.appendChild(img);
    }
    if (m.body) { const t = document.createElement('span'); t.textContent = m.body; div.appendChild(t); }
  }
  const time = document.createElement('time'); time.textContent = fmtTime(m.created_at);
  if (mine) {
    const tk = document.createElement('span'); tk.dataset.t = m.created_at;
    if (m._failed) { tk.className = 'tick fail'; tk.textContent = '!'; }
    else if (m._pending) { tk.className = 'tick'; tk.innerHTML = svg('clock', 12); }
    else paintTick(tk, e);
    time.appendChild(tk);
  }
  div.appendChild(time);
  div.onclick = (ev) => showMenu(ev, msgItems(m));
  els.set(m.id, div);
  return div;
}
function updateBubble(m) {
  const old = els.get(m.id);
  if (!old) return;
  const nu = buildBubble(m, old.classList.contains('cont'));
  old.replaceWith(nu);
}
function msgItems(m) {
  const mine = m.sender_id === me.id;
  return [
    !m.deleted_at && !m._pending && !m._failed && { label: 'Reply', fn: () => showReply(m) },
    m.body && !m.deleted_at && { label: 'Copy text', fn: () => navigator.clipboard && navigator.clipboard.writeText(m.body) },
    m._failed && m._row && { label: 'Retry sending', fn: () => { m._failed = false; m._pending = true; updateBubble(m); deliver(m, m._row); } },
    mine && !m.deleted_at && !m._pending && !m._failed && { label: 'Delete for everyone', danger: true, fn: () => delMsg(m) },
  ];
}
async function delMsg(m) {
  if (!confirm('Delete this message for everyone?')) return;
  Object.assign(m, { deleted_at: new Date().toISOString(), body: null, attachment_url: null });
  updateBubble(m);
  const e = chats.get(m.conversation_id); if (e?.last?.id === m.id) renderList();
  const { error } = await sb.from('messages').update({ deleted_at: m.deleted_at, body: null, attachment_url: null }).eq('id', m.id);
  if (error) note(error.message);
}

function pushMessage(m) {
  const s = store.get(m.conversation_id);
  if (s) {
    const ex = s.msgs.find((x) => x.id === m.id);
    if (ex) { if (ex !== m) { Object.assign(ex, m); delete ex._pending; delete ex._failed; if (m.conversation_id === active) updateBubble(ex); } return; }
    s.msgs.push(m);
  }
  if (m.conversation_id === active && !els.has(m.id)) {
    const box = $('messages'), near = box.scrollHeight - box.scrollTop - box.clientHeight < 300 || m.sender_id === me.id;
    appendEl(m, box);
    if (near) box.scrollTop = box.scrollHeight;
  }
}

async function onMessage(m) {
  const incoming = m.sender_id !== me.id;
  let e = chats.get(m.conversation_id), reloaded = false;
  if (!e) {
    await sb.from('conversation_members').update({ hidden: false }).eq('conversation_id', m.conversation_id).eq('user_id', me.id);
    await loadChats(true); reloaded = true;
    e = chats.get(m.conversation_id);
    if (!e) return;
  }
  if (!reloaded && incoming && m.conversation_id !== active) e.unread++;
  if (!e.last || new Date(m.created_at) >= new Date(e.last.created_at)) e.last = m;
  pushMessage(m);
  if (m.conversation_id === active && incoming) markRead();
  if (incoming && (document.hidden || m.conversation_id !== active) && 'Notification' in window && Notification.permission === 'granted')
    new Notification(chatName(e.c), { body: previewOf(m) });
  renderList();
}

async function markRead() {
  const e = active && chats.get(active);
  if (!e || !e.last || document.hidden || e.last._pending) return;
  const mm = e.c.conversation_members.find((m) => m.user_id === me.id);
  if (!mm || new Date(mm.last_read_at) >= new Date(e.last.created_at)) return;
  mm.last_read_at = e.last.created_at; e.unread = 0; renderList();
  await sb.from('conversation_members').update({ last_read_at: e.last.created_at }).eq('conversation_id', active).eq('user_id', me.id);
}
function paintTick(el, e) {
  const others = e ? e.c.conversation_members.filter((m) => m.user_id !== me.id) : [];
  const read = others.length > 0 && others.every((m) => new Date(m.last_read_at) >= new Date(el.dataset.t));
  el.innerHTML = read ? TICK2 : TICK1; el.className = 'tick' + (read ? ' read' : '');
}
function refreshTicks() { const e = chats.get(active); if (e) document.querySelectorAll('.tick[data-t]:not(.fail)').forEach((t) => { if (t.querySelector('svg[viewBox="0 0 24 24"]')) return; paintTick(t, e); }); }

// ---------- sending (optimistic = instant) ----------
async function deliver(m, row) {
  const { data, error } = await sb.from('messages').insert(row).select().single();
  if (error) { m._pending = false; m._failed = true; m._row = row; note(error.message); }
  else { Object.assign(m, data); delete m._pending; delete m._failed; delete m._row; }
  updateBubble(m);
  const e = chats.get(m.conversation_id);
  if (e && !error && (!e.last || e.last.id === m.id || new Date(m.created_at) >= new Date(e.last.created_at))) e.last = m;
  renderList();
}
function localMsg(fields) {
  const m = { id: crypto.randomUUID(), conversation_id: active, sender_id: me.id, body: null, attachment_url: null,
    reply_to: replyTo ? replyTo.id : null, created_at: new Date().toISOString(), _pending: true, ...fields };
  pushMessage(m);
  const e = chats.get(active); if (e) e.last = m;
  cancelReply(); renderList();
  return m;
}
$('send-form').onsubmit = (ev) => {
  ev.preventDefault();
  const body = $('msg-input').value.trim();
  if (!body || !active) return;
  $('msg-input').value = ''; stopTyping();
  const m = localMsg({ body });
  deliver(m, { id: m.id, conversation_id: m.conversation_id, body, reply_to: m.reply_to });
};

// ---------- reply ----------
function showReply(m) {
  replyTo = m;
  $('rb-name').textContent = m.sender_id === me.id ? 'You' : nameOf[m.sender_id] || '';
  $('rb-text').textContent = previewOf(m);
  $('replybar').hidden = false; $('msg-input').focus();
}
function cancelReply() { replyTo = null; $('replybar').hidden = true; }
$('rb-x').onclick = cancelReply;

// ---------- emoji ----------
const EMOJI = '😀 😁 😂 🤣 😊 😍 😘 😎 🤔 😢 😭 😡 😴 😅 🙂 😉 😇 🥳 🤝 👍 👎 👏 🙌 🙏 💪 👀 🔥 ❤️ 💔 🎉 ✨ 💯 😮 😜 🤗 😬 😋 🥺 😤 🤩'.split(' ');
EMOJI.forEach((em) => {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = em;
  b.onclick = () => { const i = $('msg-input'); i.value += em; i.focus(); };
  $('emoji').appendChild(b);
});
$('emoji-btn').onclick = () => { $('emoji').hidden = !$('emoji').hidden; };

// ---------- photos ----------
$('attach').onclick = () => $('file').click();
function shrink(f) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      c.toBlob((b) => (b ? res(b) : rej(new Error('Image error'))), 'image/jpeg', 0.82);
    };
    img.onerror = () => rej(new Error('Cannot read image'));
    img.src = URL.createObjectURL(f);
  });
}
$('file').onchange = async (ev) => {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f || !active) return;
  if (!f.type.startsWith('image/')) return note('Images only');
  const caption = $('msg-input').value.trim(); $('msg-input').value = '';
  const m = localMsg({ body: caption || null, attachment_url: URL.createObjectURL(f) });
  try {
    const blob = await shrink(f), path = me.id + '/' + crypto.randomUUID() + '.jpg';
    const { error } = await sb.storage.from('chat-media').upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw error;
    const url = sb.storage.from('chat-media').getPublicUrl(path).data.publicUrl;
    deliver(m, { id: m.id, conversation_id: m.conversation_id, body: caption || null, attachment_url: url, reply_to: m.reply_to });
  } catch (err) { m._pending = false; m._failed = true; updateBubble(m); note(err.message); }
};
$('lightbox').onclick = () => { $('lightbox').hidden = true; };

// ---------- chat menu / delete ----------
function closeChat() {
  stopTyping(); cancelReply();
  active = null; document.body.classList.remove('chat-open'); $('chat').classList.add('empty'); renderList();
}
$('back').onclick = closeChat;
$('chat-menu').onclick = (ev) => {
  const e = chats.get(active); if (!e) return;
  const o = !e.c.is_group && otherOf(e.c), isC = o && contacts.some((c) => c.id === o.user_id);
  showMenu(ev, [
    o && (isC ? { label: 'Delete contact', fn: () => removeContact(contacts.find((c) => c.id === o.user_id)) }
              : { label: 'Add to contacts', fn: () => addContactById(o.user_id) }),
    { label: 'Clear chat', fn: clearChat },
    e.c.is_group ? { label: 'Leave group', danger: true, fn: leaveGroup } : { label: 'Delete chat', danger: true, fn: () => deleteChat(active) },
  ]);
};
async function addContactById(id) {
  const { error } = await sb.from('contacts').insert({ contact_id: id });
  if (error && error.code !== '23505') return note(error.message);
  loadContacts();
}
async function clearChat() {
  const e = chats.get(active), ts = e && e.last && e.last.created_at;
  if (!ts || !confirm('Clear all messages in this chat (only for you)?')) return;
  const { error } = await sb.from('conversation_members').update({ cleared_at: ts }).eq('conversation_id', active).eq('user_id', me.id);
  if (error) return note(error.message);
  e.cleared = ts; e.last = null; store.set(active, { msgs: [], more: false }); renderAll(); renderList();
}
async function deleteChat(id) {
  const e = chats.get(id);
  if (!e || !confirm('Delete this chat (only for you)? It comes back if they message you.')) return;
  const ts = e.last ? e.last.created_at : new Date().toISOString();
  const { error } = await sb.from('conversation_members').update({ cleared_at: ts, hidden: true }).eq('conversation_id', id).eq('user_id', me.id);
  if (error) return note(error.message);
  chats.delete(id); store.delete(id);
  if (active === id) closeChat(); else renderList();
}
async function leaveGroup() {
  if (!confirm('Leave this group?')) return;
  const id = active;
  const { error } = await sb.from('conversation_members').delete().eq('conversation_id', id).eq('user_id', me.id);
  if (error) return note(error.message);
  chats.delete(id); store.delete(id); closeChat();
}
