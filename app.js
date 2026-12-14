// ====== CONFIG: Supabase project values (publishable key is safe in the browser) ======
const SUPABASE_URL = 'https://zosztejvjpphdyqcgcdy.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_nTfE1I3wAvN8cgY7I0_Jkw_WbBYsxVt';
// ========================================================

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const $ = (id) => document.getElementById(id);

let me = null, active = null, channel = null, presence = null, pstate = {};
let signup = false, lastDay = '', typingTimer = null, isTyping = false;
const chats = new Map();   // conversation id -> { c, last, unread }
const nameOf = {};         // user id -> display name
const seen = new Set();

// ---------- helpers ----------
const COLORS = ['#00a884', '#53bdeb', '#e26ab6', '#d99a1c', '#9b7bff', '#ff7a59', '#2fb5a0'];
const colorOf = (s) => COLORS[[...(s || '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
function paint(el, name) { el.textContent = (name || '?').trim()[0] || '?'; el.style.background = colorOf(name); }
const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const note = (t) => { $('side-msg').textContent = t || ''; };
function dayLabel(d) {
  const x = new Date(d), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1);
  return sameDay(x, t) ? 'Today' : sameDay(x, y) ? 'Yesterday'
    : x.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}
function listTime(d) {
  const x = new Date(d), t = new Date(), y = new Date(); y.setDate(t.getDate() - 1);
  return sameDay(x, t) ? fmtTime(d) : sameDay(x, y) ? 'Yesterday'
    : x.toLocaleDateString([], { day: 'numeric', month: 'short' });
}
const otherOf = (c) => c.conversation_members.find((m) => m.user_id !== me.id);
function chatName(c) {
  if (c.title) return c.title;
  const o = otherOf(c);
  return o ? (o.profile.display_name || o.profile.username) : 'Chat';
}
const CHAT_SELECT = 'id,title,is_group,conversation_members(user_id,last_read_at,profile:profiles(username,display_name))';
const previewOf = (m) => m.body || 'Photo';

// ---------- Auth ----------
$('toggle').onclick = (e) => {
  e.preventDefault();
  signup = !signup;
  $('username').hidden = !signup;
  $('username').required = signup;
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
  } else {
    res = await sb.auth.signInWithPassword({ email, password });
  }
  $('auth-msg').textContent = res.error ? res.error.message : '';
  if (!res.error && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission();
};

$('logout').onclick = () => sb.auth.signOut();
sb.auth.onAuthStateChange((_e, session) => { if (session) start(session.user); else stop(); });

function start(user) {
  if (me && me.id === user.id) return;
  me = user;
  $('auth-view').hidden = true;
  $('app-view').hidden = false;
  loadChats();
  channel = sb.channel('wrom-all')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p) => onMessage(p.new))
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
  me = null; active = null; chats.clear(); seen.clear(); pstate = {};
  if (channel) { sb.removeChannel(channel); channel = null; }
  if (presence) { sb.removeChannel(presence); presence = null; }
  $('app-view').hidden = true;
  $('auth-view').hidden = false;
  document.body.classList.remove('chat-open');
  $('chat').classList.add('empty');
  document.title = 'WROM Messenger';
}

window.addEventListener('focus', () => { if (me) { loadChats(); markRead(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && me) markRead(); });

// ---------- Presence / typing ----------
const setTyping = (v) => { if (presence) presence.track({ typing_in: v }); };
const typers = (cid) => Object.entries(pstate)
  .filter(([k, v]) => k !== me.id && v.some((x) => x.typing_in === cid)).map(([k]) => k);
function stopTyping() { clearTimeout(typingTimer); if (isTyping) { isTyping = false; setTyping(null); } }
$('msg-input').oninput = () => {
  if (!active) return;
  if (!isTyping) { isTyping = true; setTyping(active); }
  clearTimeout(typingTimer);
  typingTimer = setTimeout(stopTyping, 2500);
};
function updateStatus() {
  const e = active && chats.get(active);
  if (!e) return;
  const t = typers(active);
  let s = '', on = false;
  if (t.length) { s = e.c.is_group ? (nameOf[t[0]] || 'Someone') + ' is typing…' : 'typing…'; on = true; }
  else if (e.c.is_group) s = e.c.conversation_members.length + ' members';
  else { const o = otherOf(e.c); if (o && pstate[o.user_id]) { s = 'online'; on = true; } }
  $('chat-status').textContent = s;
  $('chat-status').className = on ? 'on' : '';
}

// ---------- Chat list ----------
async function loadChats() {
  const { data, error } = await sb.from('conversation_members')
    .select('conversation:conversations(' + CHAT_SELECT + ')').eq('user_id', me.id);
  if (error) { note(error.message); return; }
  const ids = data.map((r) => r.conversation.id);
  let all = [];
  if (ids.length) {
    const { data: ms } = await sb.from('messages').select('conversation_id,body,attachment_url,created_at,sender_id')
      .in('conversation_id', ids).order('created_at', { ascending: false }).limit(500);
    all = ms || [];
  }
  data.forEach(({ conversation: c }) => {
    c.conversation_members.forEach((m) => { nameOf[m.user_id] = m.profile.display_name || m.profile.username; });
    const mine = c.conversation_members.find((m) => m.user_id === me.id);
    const readTs = mine ? new Date(mine.last_read_at) : 0;
    const last = all.find((m) => m.conversation_id === c.id) || chats.get(c.id)?.last || null;
    const unread = c.id === active ? 0
      : all.filter((m) => m.conversation_id === c.id && m.sender_id !== me.id && new Date(m.created_at) > readTs).length;
    chats.set(c.id, { c, last, unread });
  });
  renderList();
  updateStatus();
}

function renderList() {
  const q = $('search').value.trim().toLowerCase();
  const items = [...chats.values()]
    .filter((e) => chatName(e.c).toLowerCase().includes(q))
    .sort((a, b) => new Date(b.last?.created_at || 0) - new Date(a.last?.created_at || 0));
  const ul = $('chat-list');
  ul.innerHTML = '';
  let total = 0;
  items.forEach((e) => {
    total += e.unread;
    const name = chatName(e.c);
    const li = document.createElement('li');
    if (e.c.id === active) li.className = 'active';
    const av = document.createElement('div'); av.className = 'av'; paint(av, name);
    const o = !e.c.is_group && otherOf(e.c);
    if (o && pstate[o.user_id]) av.classList.add('online');
    const ci = document.createElement('div'); ci.className = 'ci';
    const r1 = document.createElement('div'); r1.className = 'row';
    const n = document.createElement('span'); n.className = 'cname'; n.textContent = name;
    const t = document.createElement('span'); t.className = 'ctime' + (e.unread ? ' new' : '');
    t.textContent = e.last ? listTime(e.last.created_at) : '';
    r1.append(n, t);
    const r2 = document.createElement('div'); r2.className = 'row';
    const p = document.createElement('span'); p.className = 'cprev';
    const ty = typers(e.c.id);
    if (ty.length) { p.classList.add('typing'); p.textContent = e.c.is_group ? (nameOf[ty[0]] || 'Someone') + ' is typing…' : 'typing…'; }
    else p.textContent = e.last ? (e.last.sender_id === me.id ? 'You: ' : '') + previewOf(e.last) : 'No messages yet';
    r2.append(p);
    if (e.unread) { const b = document.createElement('span'); b.className = 'badge'; b.textContent = e.unread; r2.append(b); }
    ci.append(r1, r2);
    li.append(av, ci);
    li.onclick = () => openChat(e.c.id);
    ul.appendChild(li);
  });
  document.title = (total ? '(' + total + ') ' : '') + 'WROM Messenger';
}
$('search').oninput = renderList;
$('new-btn').onclick = () => { $('new-panel').hidden = !$('new-panel').hidden; if (!$('new-panel').hidden) $('new-user').focus(); };

$('new-chat').onsubmit = async (e) => {
  e.preventDefault();
  const uname = $('new-user').value.trim().replace(/^@/, '').toLowerCase();
  note();
  const { data: other, error: pe } = await sb.from('profiles').select('id,username,display_name').eq('username', uname).maybeSingle();
  if (pe) return note(pe.message);
  if (!other) return note('User not found');
  if (other.id === me.id) return note("That's you");
  const existing = [...chats.values()].find((x) => !x.c.is_group && x.c.conversation_members.some((m) => m.user_id === other.id));
  $('new-user').value = ''; $('new-panel').hidden = true;
  if (existing) return openChat(existing.c.id);
  createChat(false, null, [other.id]);
};

$('group-form').onsubmit = async (e) => {
  e.preventDefault();
  note();
  const names = [...new Set($('g-users').value.split(',').map((s) => s.trim().replace(/^@/, '').toLowerCase()).filter(Boolean))];
  const { data: found, error } = await sb.from('profiles').select('id,username').in('username', names);
  if (error) return note(error.message);
  const missing = names.filter((n) => !found.some((f) => f.username === n));
  if (missing.length) return note('Not found: ' + missing.join(', '));
  const ids = found.map((f) => f.id).filter((id) => id !== me.id);
  if (!ids.length) return note('Add at least one other user');
  const title = $('g-name').value.trim();
  $('g-name').value = ''; $('g-users').value = ''; $('new-panel').hidden = true;
  createChat(true, title, ids);
};

async function createChat(isGroup, title, userIds) {
  const { data: conv, error } = await sb.from('conversations').insert({ is_group: isGroup, title }).select().single();
  if (error) return note(error.message);
  const rows = [me.id, ...userIds].map((u) => ({ conversation_id: conv.id, user_id: u }));
  const { error: e2 } = await sb.from('conversation_members').insert(rows);
  if (e2) return note(e2.message);
  await loadChats();
  openChat(conv.id);
}

// ---------- Messages ----------
async function openChat(id) {
  const e = chats.get(id);
  if (!e) return;
  stopTyping();
  active = id; e.unread = 0; seen.clear(); lastDay = '';
  const name = chatName(e.c);
  $('chat-title').textContent = name;
  paint($('chat-av'), name);
  $('messages').innerHTML = '';
  $('chat').classList.remove('empty');
  document.body.classList.add('chat-open');
  renderList(); updateStatus();
  const { data, error } = await sb.from('messages').select('*')
    .eq('conversation_id', id).order('created_at', { ascending: true }).limit(300);
  if (id !== active) return;
  if (error) { $('messages').textContent = error.message; return; }
  data.forEach(addMessage);
  if (data.length) e.last = data[data.length - 1];
  markRead();
  $('msg-input').focus();
}

async function markRead() {
  const e = active && chats.get(active);
  if (!e || !e.last || document.hidden) return;
  const mm = e.c.conversation_members.find((m) => m.user_id === me.id);
  if (!mm || new Date(mm.last_read_at) >= new Date(e.last.created_at)) return;
  mm.last_read_at = e.last.created_at; e.unread = 0;
  renderList();
  await sb.from('conversation_members').update({ last_read_at: e.last.created_at })
    .eq('conversation_id', active).eq('user_id', me.id);
}

const TICK1 = '<svg viewBox="0 0 16 11" width="16" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6l3.5 3.5L12 1.5"/></svg>';
const TICK2 = '<svg viewBox="0 0 20 11" width="20" height="11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 6l3.5 3.5L12 1.5M8 9.5l.5.5L16 1.5"/></svg>';
function paintTick(el, e) {
  const others = e.c.conversation_members.filter((m) => m.user_id !== me.id);
  const read = others.length > 0 && others.every((m) => new Date(m.last_read_at) >= new Date(el.dataset.t));
  el.innerHTML = read ? TICK2 : TICK1;
  el.className = 'tick' + (read ? ' read' : '');
}
function refreshTicks() { const e = chats.get(active); if (e) document.querySelectorAll('.tick').forEach((t) => paintTick(t, e)); }

function addMessage(m) {
  if (seen.has(m.id) || m.conversation_id !== active) return;
  seen.add(m.id);
  const e = chats.get(active), box = $('messages');
  const day = new Date(m.created_at).toDateString();
  if (day !== lastDay) {
    lastDay = day;
    const d = document.createElement('div'); d.className = 'day'; d.textContent = dayLabel(m.created_at);
    box.appendChild(d);
  }
  const mine = m.sender_id === me.id;
  const div = document.createElement('div');
  div.className = 'bubble' + (mine ? ' mine' : '');
  if (!mine && e && e.c.is_group) {
    const w = document.createElement('span'); w.className = 'who';
    w.textContent = nameOf[m.sender_id] || ''; w.style.color = colorOf(nameOf[m.sender_id]);
    div.appendChild(w);
  }
  if (m.attachment_url) {
    const img = document.createElement('img'); img.className = 'media'; img.loading = 'lazy'; img.src = m.attachment_url;
    img.onclick = () => { $('lb-img').src = m.attachment_url; $('lightbox').hidden = false; };
    img.onload = () => { box.scrollTop = box.scrollHeight; };
    div.appendChild(img);
  }
  if (m.body) { const text = document.createElement('span'); text.textContent = m.body; div.appendChild(text); }
  const time = document.createElement('time'); time.textContent = fmtTime(m.created_at);
  if (mine) { const tk = document.createElement('span'); tk.dataset.t = m.created_at; time.appendChild(tk); paintTick(tk, e); }
  div.appendChild(time);
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}
$('lightbox').onclick = () => { $('lightbox').hidden = true; };

async function onMessage(m) {
  let e = chats.get(m.conversation_id);
  const incoming = m.sender_id !== me.id;
  if (!e) {
    await loadChats();
    e = chats.get(m.conversation_id);
    if (!e) return;
    if (m.conversation_id !== active && incoming) e.unread++;
  } else if (m.conversation_id !== active && incoming) e.unread++;
  if (!e.last || new Date(m.created_at) >= new Date(e.last.created_at)) e.last = m;
  if (m.conversation_id === active) { addMessage(m); if (incoming) markRead(); }
  if (incoming && (document.hidden || m.conversation_id !== active) && 'Notification' in window && Notification.permission === 'granted') {
    new Notification(chatName(e.c), { body: previewOf(m) });
  }
  renderList();
}

async function sendRow(fields) {
  const { data, error } = await sb.from('messages').insert({ conversation_id: active, ...fields }).select().single();
  if (error) { note(error.message); return false; }
  const e = chats.get(active);
  if (e) e.last = data;
  addMessage(data); renderList();
  return true;
}

$('send-form').onsubmit = async (ev) => {
  ev.preventDefault();
  const body = $('msg-input').value.trim();
  if (!body || !active) return;
  $('msg-input').value = ''; stopTyping();
  if (!(await sendRow({ body }))) $('msg-input').value = body;
};

// ---------- Photos ----------
$('attach').onclick = () => $('file').click();
function shrink(f) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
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
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f || !active) return;
  if (!f.type.startsWith('image/')) return note('Images only');
  $('msg-input').placeholder = 'Sending photo…';
  try {
    const blob = await shrink(f);
    const path = me.id + '/' + crypto.randomUUID() + '.jpg';
    const { error } = await sb.storage.from('chat-media').upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw error;
    const url = sb.storage.from('chat-media').getPublicUrl(path).data.publicUrl;
    const caption = $('msg-input').value.trim();
    $('msg-input').value = '';
    await sendRow({ body: caption || null, attachment_url: url });
  } catch (err) { note(err.message); }
  $('msg-input').placeholder = 'Type a message';
};

$('back').onclick = () => {
  stopTyping();
  document.body.classList.remove('chat-open');
  active = null; $('chat').classList.add('empty'); renderList();
};
