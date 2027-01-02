import {
  MET_DATE, WEDDING_DATE, daysTogether, daysUntilAnniversary, formatDateHK,
  formatDateTimeHK, toLocalInputValue, expandEvents, computePoints,
  escapeHtml, urlBase64ToUint8Array,
} from './utils.js';
let STICKERS = [];
let stickerSvg = () => '';
import('./stickers.js?v=135').then((m) => {
  STICKERS = m.STICKERS; stickerSvg = m.stickerSvg;
  const morning = STICKERS.find((x) => x.id === 'morning');
  if (morning?.img) $('#stickerAvatarImg').src = morning.img;
  if (state.user) renderChat().catch(() => {});
}).catch(() => {});

// 必須喺建立 Supabase client 之前記低：client 處理 recovery 連結後
// 可能清走網址 hash，之後再讀 location.hash 就會錯過重設密碼狀態。
const RECOVERY_AT_LOAD = location.hash.includes('type=recovery')
  || new URLSearchParams(location.search).get('type') === 'recovery'
  || new URLSearchParams(location.search).get('reset') === '1';
if (RECOVERY_AT_LOAD) {
  try { sessionStorage.setItem('oj-password-recovery', '1'); } catch { /* 私隱模式 */ }
}
function isPasswordRecovery() {
  if (RECOVERY_AT_LOAD) return true;
  try { return sessionStorage.getItem('oj-password-recovery') === '1'; } catch { return false; }
}

const cfg = window.OUR_JOURNEY_CONFIG || {};
const configured = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey
  && !cfg.supabaseUrl.includes('YOUR-PROJECT'));
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const state = {
  supabase: null, user: null, me: null, partner: null, couple: null,
  profiles: [], messages: [], events: [], chores: [], rewards: [], redemptions: [], payments: [],
  signedUrls: new Map(), signedExp: new Map(),
  calCursor: new Date(), calSelected: new Date(), calFilter: 'all',
  eventOwner: 'together', editingEventId: null,
};

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(t._timer);
  t._timer = setTimeout(() => { t.hidden = true; }, 3200);
}

/* ---------- 分頁切換：永遠由頂部開始 ---------- */
let activeTab = 'home';
const VALID_TABS = ['home', 'chat', 'calendar', 'chores', 'settings'];
function switchTab(name) {
  if (!VALID_TABS.includes(name)) name = 'chat';
  if ((name === 'chores' || name === 'calendar') && state.user && state.couple) loadAll().catch(() => {});
  activeTab = name;
  $$('.tab-page').forEach((p) => { p.hidden = p.dataset.tab !== name; });
  $$('[data-tab-btn]').forEach((b) => b.classList.toggle('active', b.dataset.tabBtn === name));
  const page = $(`.tab-page[data-tab="${name}"]`);
  if (name === 'chat') { scrollChatToBottom(); markReceipts(); }
  else if (page) page.scrollTop = 0;
}
let loadingOlder = false;
async function loadOlderMessages() {
  if (loadingOlder || state.noOlderMessages || !state.messages?.length) return;
  loadingOlder = true;
  const list = $('#chatList');
  const prevHeight = list.scrollHeight;
  const oldest = state.messages[0];
  try {
    const { data, error } = await state.supabase.from('messages').select('*')
      .eq('couple_id', state.couple.id)
      .lt('created_at', oldest.created_at)
      .order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    if (!data.length) { state.noOlderMessages = true; return; }
    if (data.length < 100) state.noOlderMessages = true;
    const byId = new Map(state.messages.map((m) => [m.id, m]));
    for (const m of data) byId.set(m.id, m);
    state.messages = [...byId.values()]; restoreFailedMessages(); if (false) state.messages = [...byId.values()]
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    await renderChat();
    // 保持原本睇緊嘅位置，唔好彈走。
    list.scrollTop += list.scrollHeight - prevHeight;
  } catch { /* 下次捲到頂再試 */ } finally { loadingOlder = false; }
}
let chatFirstRender = true;
let chatJumpUntil = 0;
// 記住上次畫出嚟嘅 HTML 字串嚟比較，唔好同 list.innerHTML 比：
// 瀏覽器序列化 SVG sticker 嗰陣寫法會唔同，永遠唔相等，
// 結果每次更新都成版重畫、啲相閃一閃重新載入。
let lastChatHtml = null;
let lastRowHtml = new Map();
const rowHtmlCache = new Map();
function scrollChatToBottom() {
  const list = $('#chatList');
  if (!list) return;
  const go = () => { list.scrollTop = list.scrollHeight; };
  go();
  requestAnimationFrame(go);
  setTimeout(go, 120);
  setTimeout(go, 450);
}
/* 鍵盤彈出時 app 高度跟住 visual viewport，輸入欄貼住鍵盤頂。
   iPhone standalone 有時 innerHeight 會同 visual viewport 一齊縮，
   所以用見過嘅最大高度做基準嚟判斷鍵盤係咪彈咗出嚟。 */
let baselineHeight = window.innerHeight;
function syncAppHeight() {
  const vv = window.visualViewport;
  let height = vv ? vv.height : window.innerHeight;
  // 冇輸入欄 focus 嗰陣鍵盤一定收咗；高度唔應該細過全屏，
  // 唔係 iOS 漏咗 resize 事件就會成版縮咗、tab bar 唔見咗。
  const editing = /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '');
  if (!editing) height = Math.max(height, window.innerHeight);
  if (height > baselineHeight) baselineHeight = height;
  document.documentElement.style.setProperty('--app-height', `${height}px`);
  document.documentElement.style.setProperty(
    '--app-top', `${vv ? vv.offsetTop : 0}px`);
  const kbOpen = baselineHeight - height > 120;
  const wasOpen = document.body.classList.contains('keyboard-open');
  document.body.classList.toggle('keyboard-open', kbOpen);
  if (kbOpen && !wasOpen && Date.now() >= chatJumpUntil) scrollChatToBottom();
}
window.addEventListener('orientationchange', () => {
  setTimeout(() => { baselineHeight = window.innerHeight; syncAppHeight(); }, 300);
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncAppHeight);
  window.visualViewport.addEventListener('scroll', syncAppHeight);
}
window.addEventListener('resize', syncAppHeight);
document.addEventListener('focusout', () => setTimeout(syncAppHeight, 80));
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncAppHeight(); });
setInterval(syncAppHeight, 1500);
syncAppHeight();
let userChoseTab = false;
$$('[data-tab-btn]').forEach((b) => b.addEventListener('click', () => { userChoseTab = true; switchTab(b.dataset.tabBtn); }));
$$('[data-goto]').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.goto)));
$('#headerMe').addEventListener('click', () => switchTab('settings'));
// 通知連結帶 ?tab=calendar／chores：喺載入資料之前就揀定分頁，
// 唔好等 loadAll 完先轉，期間閃一閃聊天畫面。
function tabFromUrl() {
  return new URLSearchParams(location.search).get('tab') || 'chat';
}
function clearTabParam() {
  try {
    const u = new URL(location.href);
    if (!u.searchParams.has('tab')) return;
    u.searchParams.delete('tab');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  } catch { /* ignore */ }
}
switchTab(tabFromUrl());

/* ---------- Supabase ---------- */
async function initSupabase() {
  if (!configured) return null;
  // supabase-js 固定版本 2.120.1，自家託管（js/vendor/），唔經 CDN 載入。
  const createClient = window.supabase?.createClient;
  if (!createClient) throw new Error('supabase-js 未載入');
  // persistSession 預設 true：登入一次，之後自動登入，唔使揀身份。
  return createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
}

async function notifyPartner(title, body, messageId, tab = 'chat') {
  try {
    const { data, error } = await state.supabase.functions.invoke('send-push', {
      body: { couple_id: state.couple.id, title, body, url: `./?tab=${tab}`, message_id: messageId || null },
    });
    if (error) {
      let detail = error.message;
      try {
        const text = await error.context?.clone?.().text();
        if (text) detail = `${error.context.status} ${text.slice(0, 140)}`;
      } catch { /* 用預設訊息 */ }
      toast(`通知 send 唔到：${detail}`);
    }
    else if (!data?.sent) {
      toast(data?.subs
        ? `通知被拒（${data.errors?.[0]?.status ?? '?'}）`
        : '對方部機未開啟通知');
    } else {
      // Apple 收咗通知嗰下即刻將心心變粉紅，唔好等 realtime 兜返嚟；
      // realtime 漏咗更新嗰陣，之前要等 15 秒輕量更新先變色。
      if (messageId) {
        const m = state.messages.find((x) => x.id === messageId);
        if (m && !m.read_at) {
          if (!m.delivered_at) m.delivered_at = new Date().toISOString();
          const heart = document.querySelector(
            `.msg-row[data-mid="${CSS.escape(messageId)}"] .heart`);
          if (heart) {
            heart.classList.add('delivered');
            heart.textContent = '♥';
            heart.title = '已送達';
          }
        }
      }
      // 有心心表示送達就夠，唔再彈提示；其他通知先顯示。
      if (!messageId) toast(`通知已交俾 Apple（${data.sent} 部機）`);
    }
  } catch (err) { toast(`通知 send 唔到：${err.message}`); }
}

const SIGNED_TTL = 7 * 24 * 3600;
function signedCacheLoad() {
  try {
    const raw = JSON.parse(localStorage.getItem('oj-signed2') || '{}');
    const now = Date.now();
    for (const [key, entry] of Object.entries(raw)) {
      if (entry.exp > now) { state.signedUrls.set(key, entry.url); state.signedExp.set(key, entry.exp); }
    }
  } catch { /* ignore */ }
}
function signedCacheSave() {
  try {
    const out = {};
    for (const [key, url] of state.signedUrls) {
      out[key] = { url, exp: state.signedExp.get(key) || 0 };
    }
    localStorage.setItem('oj-signed2', JSON.stringify(out));
  } catch { /* ignore */ }
}
async function signedUrl(bucket, path) {
  if (!path) return '';
  const key = `${bucket}/${path}`;
  if (state.signedUrls.has(key) && (state.signedExp.get(key) || 0) > Date.now()) return state.signedUrls.get(key);
  const { data } = await state.supabase.storage.from(bucket)
    .createSignedUrl(path, SIGNED_TTL);
  const url = data?.signedUrl || '';
  if (url) { state.signedUrls.set(key, url); state.signedExp.set(key, Date.now() + (SIGNED_TTL - 3600) * 1000); signedCacheSave(); }
  return url;
}
async function signedUrlsBatch(bucket, paths) {
  const missing = [...new Set(paths.filter(Boolean))]
    .filter((path) => !state.signedUrls.has(`${bucket}/${path}`) || (state.signedExp.get(`${bucket}/${path}`) || 0) <= Date.now());
  if (missing.length) {
    const { data } = await state.supabase.storage.from(bucket)
      .createSignedUrls(missing, SIGNED_TTL);
    for (const item of data || []) {
      if (item.signedUrl) { state.signedUrls.set(`${bucket}/${item.path}`, item.signedUrl); state.signedExp.set(`${bucket}/${item.path}`, Date.now() + (SIGNED_TTL - 3600) * 1000); }
    }
    signedCacheSave();
  }
  return new Map(paths.map((path) => [path, state.signedUrls.get(`${bucket}/${path}`) || '']));
}

function scheduledDates(c) {
  if (!c.repeat || !c.due_at) return [];
  const dates = []; let due = new Date(c.due_at);
  const endToday = new Date(); endToday.setHours(23, 59, 59, 999);
  while (due <= endToday && dates.length < 31) { dates.push(new Date(due)); due = advanceRepeat(due, c.repeat); }
  return dates.length ? dates : [new Date(c.due_at)];
}
function dateValue(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function advanceRepeat(date, repeat) {
  const next = new Date(date);
  if (repeat === 'daily') next.setDate(next.getDate() + 1);
  else if (repeat === 'weekly') next.setDate(next.getDate() + 7);
  else if (repeat === 'monthly') next.setMonth(next.getMonth() + 1);
  else {
    const every = /^every:(\d+)$/.exec(repeat || '');
    if (every) next.setDate(next.getDate() + Number(every[1]));
  }
  return next;
}

let ensuringRounds = false;
/* 重複任務過咗期未確認：漏咗嘅每一輪補返出嚟（一次性，逐輪確認），
   主任務限期自動推到下一輪，唔會塞住。 */
async function ensureRepeatRounds() {
  /* 自我修復：重複任務確認後下一輪開唔到（例如網絡問題）就會唔見。
     搵最近確認咗、但冇下一輪（open/pending/proposed 同名）嘅重複任務，補返下一輪。 */
  if (ensuringRounds || !state.chores) return;
  const alive = new Set(state.chores
    .filter((c) => ['open', 'pending', 'proposed'].includes(c.status) && c.repeat)
    .map((c) => c.title));
  const latest = new Map();
  for (const c of state.chores) {
    if (c.status !== 'confirmed' || !c.repeat || alive.has(c.title)) continue;
    const prev = latest.get(c.title);
    if (!prev || new Date(c.confirmed_at || c.completed_at) > new Date(prev.confirmed_at || prev.completed_at)) {
      latest.set(c.title, c);
    }
  }
  if (!latest.size) return;
  ensuringRounds = true;
  try {
    for (const c of latest.values()) {
      let nextDue = null;
      if (c.due_at) {
        const base = new Date(c.completed_at || c.due_at);
        const dueTime = new Date(c.due_at);
        base.setHours(dueTime.getHours(), dueTime.getMinutes(), 0, 0);
        nextDue = advanceRepeat(base, c.repeat).toISOString();
      }
      const { error } = await state.supabase.from('chores').insert({
        couple_id: state.couple.id, title: c.title, points: c.points,
        due_at: nextDue, repeat: c.repeat, status: 'open', created_by: c.created_by,
      });
      if (error) { toast(`補返「${c.title}」下一輪失敗：${error.message}`); }
    }
    const { data } = await state.supabase.from('chores').select('*')
      .eq('couple_id', state.couple.id).order('created_at', { ascending: false });
    if (data) state.chores = data;
  } finally { ensuringRounds = false; }
}

let loadingAll = false;
function saveOfflineCache() {
  try {
    localStorage.setItem('oj-offline', JSON.stringify({
      at: Date.now(), profiles: state.profiles, couple: state.couple,
      messages: state.messages.slice(-100), events: state.events,
      chores: state.chores, payments: state.payments,
    }));
  } catch { /* 太大就唔存 */ }
}
async function restoreOfflineCache() {
  try {
    const c = JSON.parse(localStorage.getItem('oj-offline') || 'null');
    if (!c || c.couple?.id !== state.couple.id) return false;
    state.profiles = c.profiles; state.couple = c.couple;
    state.me = c.profiles.find((x) => x.id === state.user.id);
    state.partner = c.profiles.find((x) => x.id !== state.user.id) || null;
    state.messages = c.messages; state.events = c.events;
    state.chores = c.chores; state.payments = c.payments || [];
    state.rewards = []; state.redemptions = [];
    await renderAll();
    return true;
  } catch { return false; }
}
async function loadAll() {
  if (loadingAll) return;
  loadingAll = true;
  try {
    await Promise.race([loadAllInner(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('載入逾時')), 15000))]);
    saveOfflineCache();
  } catch (err) {
    // 冇網絡/轉網絡：用返手機入面最後一份資料，照睇到日曆同聊天。
    if (await restoreOfflineCache()) toast('而家冇網絡，睇緊手機入面最後一份資料');
    else throw err;
  } finally { loadingAll = false; }
}
async function loadAllInner() {
  const sb = state.supabase;
  const cid = state.couple.id;
  const [profiles, couple, messages, events, chores, rewards, redemptions] = await Promise.all([
    sb.from('profiles').select('*').eq('couple_id', cid),
    sb.from('couples').select('*').eq('id', cid).single(),
    sb.from('messages').select('*').eq('couple_id', cid).order('created_at', { ascending: false }).limit(100),
    sb.from('events').select('*').eq('couple_id', cid),
    sb.from('chores').select('*').eq('couple_id', cid).order('created_at', { ascending: false }),
    sb.from('rewards').select('*').eq('couple_id', cid).eq('active', true).order('cost'),
    sb.from('redemptions').select('*').eq('couple_id', cid).order('created_at', { ascending: false }),
  ]);
  for (const r of [profiles, couple, messages, events, chores, rewards, redemptions]) {
    if (r.error) throw r.error;
  }
  state.profiles = profiles.data;
  state.couple = couple.data;
  state.me = profiles.data.find((p) => p.id === state.user.id);
  state.partner = profiles.data.find((p) => p.id !== state.user.id) || null;
  // 最新 100 條 + 已向上捲載入嘅舊訊息合併，唔好俾即時更新洗走舊嘅。
  const byId = new Map((state.messages || []).map((m) => [m.id, m]));
  for (const m of messages.data) byId.set(m.id, m);
  state.messages = [...byId.values()]; restoreFailedMessages(); if (false) state.messages = [...byId.values()]
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  if (messages.data.length < 100) state.noOlderMessages = true;
  state.events = events.data;
  state.chores = chores.data;
  state.rewards = rewards.data;
  state.redemptions = redemptions.data;
  const payments = await sb.from('payments').select('*').eq('couple_id', cid)
    .order('created_at', { ascending: false });
  state.payments = payments.error ? [] : payments.data;
  await ensureRepeatRounds();
  expireOldDocuments().catch(() => {});
  await renderAll();
  await markReceipts();
  updateBadge();
}

/* 心心狀態：對方訊息到咗我部機就標 delivered，開住聊天頁睇到就標 read。
   資料庫未加欄位之前（delivered_at 唔存在）就乜都唔做。 */
let markingReceipts = false;
async function markReceipts() {
  if (markingReceipts || !state.messages?.length) return;
  if (!('delivered_at' in state.messages[0])) return;
  const now = new Date().toISOString();
  const theirs = state.messages.filter((m) => m.sender_id !== state.user.id);
  const undelivered = theirs.filter((m) => !m.delivered_at).map((m) => m.id);
  const unread = activeTab === 'chat' && !document.hidden
    ? theirs.filter((m) => !m.read_at).map((m) => m.id) : [];
  if (!undelivered.length && !unread.length) return;
  markingReceipts = true;
  try {
    if (undelivered.length) {
      await state.supabase.from('messages')
        .update({ delivered_at: now }).in('id', undelivered);
    }
    if (unread.length) {
      await state.supabase.from('messages')
        .update({ read_at: now, delivered_at: now }).in('id', unread);
    }
  } catch { /* 下次 loadAll 再試 */ } finally { markingReceipts = false; }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.user) {
    refreshMessages().catch(() => {});
    markReceipts(); loadAll().catch(() => {});
  }
});
setInterval(() => {
  if (document.hidden || !state.user) return;
  if (activeTab === 'chat') refreshMessages().catch(() => {});
  else loadAll().catch(() => {});
}, 5000);

/* 輕量更新：淨係攞最新訊息合併，唔好成個 app 重新載入。 */
let refreshingMessages = false;
async function refreshMessages() {
  if (refreshingMessages || !state.couple) return;
  refreshingMessages = true;
  try {
    const { data, error } = await state.supabase.from('messages').select('*')
      .eq('couple_id', state.couple.id)
      .order('created_at', { ascending: false }).limit(30);
    if (error || !data) return;
    const byId = new Map(state.messages.map((m) => [m.id, m]));
    let changed = false;
    for (const m of data) {
      const old = byId.get(m.id);
      if (!old || JSON.stringify(old) !== JSON.stringify(m)) changed = true;
      byId.set(m.id, m);
    }
    if (!changed) return;
    state.messages = [...byId.values()]; restoreFailedMessages(); if (false) state.messages = [...byId.values()]
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    await renderChat();
    markReceipts();
    updateBadge();
  } finally { refreshingMessages = false; }
}

/* 主畫面圖示紅色數字：未讀訊息數。 */
async function updateBadge() {
  if (!('setAppBadge' in navigator) || !state.couple) return;
  try {
    const { count, error } = await state.supabase.from('messages')
      .select('id', { count: 'exact', head: true })
      .eq('couple_id', state.couple.id)
      .neq('sender_id', state.user.id)
      .is('read_at', null);
    if (error) return;
    if (count > 0) await navigator.setAppBadge(count);
    else await navigator.clearAppBadge();
  } catch { /* 不支援就唔顯示 */ }
}

let realtimeDone=false;
function subscribeRealtime() {
  if (realtimeDone) return; realtimeDone=true;
  const cid = state.couple.id;
  const reload = () => loadAll().catch(() => {});
  const channel = state.supabase.channel(`couple-${cid}`);
  channel.on('postgres_changes',
    { event: '*', schema: 'public', table: 'messages', filter: `couple_id=eq.${cid}` },
    async (payload) => {
      const row = payload.new;
      if (!row?.id) { reload(); return; }
      const i = state.messages.findIndex((m) => m.id === row.id);
      if (i >= 0) state.messages[i] = { ...state.messages[i], ...row };
      else state.messages.push(row);
      await renderChat();
      markReceipts();
      updateBadge();
    });
  channel.on('broadcast', { event: 'live-location' }, ({ payload }) => {
    document.querySelectorAll(`[data-live-loc="${payload.userId}"]`).forEach((a) => {
      a.href = `https://maps.google.com/?q=${payload.lat},${payload.lng}`;
    });
  });
  for (const table of ['events', 'chores', 'rewards', 'redemptions', 'profiles', 'payments']) {
    channel.on('postgres_changes',
      { event: '*', schema: 'public', table, filter: `couple_id=eq.${cid}` }, reload);
  }
  channel.on('postgres_changes',
    { event: '*', schema: 'public', table: 'couples', filter: `id=eq.${cid}` }, reload);
  let typingHide = null;
  channel.on('broadcast', { event: 'typing' }, ({ payload }) => {
    if (!payload || payload.userId === state.user.id) return;
    const bar = $('#typingBar');
    if (!payload.typing) { bar.hidden = true; return; }
    bar.innerHTML = `${escapeHtml(nameOf(payload.userId))}輸入中<span class="dots"></span>`;
    bar.hidden = false;
    clearTimeout(typingHide);
    typingHide = setTimeout(() => { bar.hidden = true; }, 4000);
  });
  state.typingChannel = channel;
  channel.subscribe();
}

let lastTypingSent = 0; let typingStopTimer = null;
function sendTyping(typing) {
  state.typingChannel?.send({ type: 'broadcast', event: 'typing',
    payload: { userId: state.user.id, typing } }).catch(() => {});
}
function noteTyping() {
  const now = Date.now();
  if (now - lastTypingSent > 2000) { lastTypingSent = now; sendTyping(true); }
  clearTimeout(typingStopTimer);
  typingStopTimer = setTimeout(() => sendTyping(false), 3000);
}

/* ---------- 渲染 ---------- */
const profileA = () => state.profiles.find((p) => p.slot === 'a') || state.me;
const profileB = () => state.profiles.find((p) => p.slot === 'b') || state.partner;
const nameOf = (id) => state.profiles.find((p) => p.id === id)?.username || '佢';

async function avatarUrl(profile) {
  return profile?.avatar_path ? signedUrl('avatars', profile.avatar_path) : 'assets/icons/icon-192.png';
}

async function renderAll() {
  await Promise.all([renderHeader(), renderHome(), renderChat(), renderCalendar(), renderChores(), renderSettings(), applyBackground()]);
}

async function renderHeader() {
  $('#headerMeName').textContent = state.me?.username || '';
  $('#headerMeAvatar').src = await avatarUrl(state.me);
}

async function applyBackground() {
  const layer = $('#bgLayer');
  const blur = $('#bgBlur');
  if (state.couple?.background_path) {
    const url = await signedUrl('backgrounds', state.couple.background_path);
    // 背景冇變就唔好再 set 過，避免每 10 秒更新嗰陣背景閃一閃。
    if (layer.dataset.bgUrl === url) {
      const overlay0 = state.couple?.background_overlay ?? 0.55;
      $('#bgOverlay').style.background = `rgba(255,255,255,${overlay0})`;
      $('#backgroundOverlay').value = Math.round(overlay0 * 100);
      return;
    }
    layer.dataset.bgUrl = url;
    layer.style.backgroundImage = `url("${url}")`;
    // 打橫嘅相：成幅縮細放入打直畫面，唔裁走兩邊；
    // 上下空位用同一張相嘅模糊版填滿。打直相照舊鋪滿全屏。
    const img = new Image();
    img.onload = () => {
      const landscape = img.naturalWidth > img.naturalHeight;
      layer.classList.toggle('fit-whole', landscape);
      blur.style.backgroundImage = landscape ? `url("${url}")` : '';
      try {
        localStorage.setItem('oj-bg', JSON.stringify({
          url, landscape, overlay: state.couple?.background_overlay ?? 0.55,
        }));
      } catch { /* ignore */ }
    };
    img.src = url;
  } else {
    layer.style.backgroundImage = '';
    delete layer.dataset.bgUrl;
    layer.classList.remove('fit-whole');
    blur.style.backgroundImage = '';
    try { localStorage.removeItem('oj-bg'); } catch { /* ignore */ }
  }
  const overlay = state.couple?.background_overlay ?? 0.55;
  $('#bgOverlay').style.background = `rgba(255,255,255,${overlay})`;
  $('#backgroundOverlay').value = Math.round(overlay * 100);
}

let homeSig = null;
async function renderHome() {
  const sig = JSON.stringify([state.events, state.chores, state.payments,
    state.me?.username, state.partner?.username, hkToday()]);
  if (sig === homeSig) return;
  homeSig = sig;
  const a = profileA(); const b = profileB();
  $('#homeNameA').textContent = a?.username || '小謙';
  $('#homeNameB').textContent = b?.username || '小亂';
  $('#homeAvatarA').src = await avatarUrl(a);
  $('#homeAvatarB').src = await avatarUrl(b);
  $('#daysTogether').textContent = daysTogether();
  $('#daysSinceText').textContent = `由 ${formatDateHK(new Date(`${MET_DATE}T00:00:00`))} 相識嗰日計起`;
  const met = daysUntilAnniversary(MET_DATE);
  const wed = daysUntilAnniversary(WEDDING_DATE);
  $('#anniversaryChips').innerHTML = `
    <span class="chip static">相識 ${met.years} 週年 · ${met.days === 0 ? '就係今日' : `仲有 ${met.days} 日`}</span>
    <span class="chip static">結婚 ${wed.years} 週年 · ${wed.days === 0 ? '就係今日' : `仲有 ${wed.days} 日`}</span>`;
  $('#pointsNameA').textContent = a?.username || '小謙';
  $('#pointsNameB').textContent = b?.username || '小亂';
  const earnedHome = (id) => state.chores
    .filter((c) => c.status === 'confirmed' && c.completed_by === id)
    .reduce((sum, c) => sum + c.points, 0);
  $('#pointsA').textContent = a ? earnedHome(a.id) : 0;
  $('#pointsB').textContent = b ? earnedHome(b.id) : 0;

  const now = new Date();
  const upcoming = expandEvents(state.events, now, new Date(now.getTime() + 60 * 86400000))
    .filter((o) => o.end >= now).slice(0, 5);
  $('#upcomingList').innerHTML = upcoming.length
    ? upcoming.map((o) => `<li class="${o.event.owner_id === state.partner?.id ? 'pink' : ''}">
        <strong>${escapeHtml(o.event.title)}</strong>
        <div class="meta">${formatDateTimeHK(o.start.toISOString(), o.event.all_day)}${o.event.location ? ` · ${escapeHtml(o.event.location)}` : ''}</div></li>`).join('')
    : '<li class="empty">未來 60 日未有活動，去日曆加啦</li>';
}

/* ---------- 聊天 ---------- */
async function renderChat() {
  const list = $('#chatList');
  const parts = [];
  // 相片縮圖連結一齊攞，唔好逐張等。
  const photoMsgs = state.messages.filter((m) => m.kind === 'photo');
  const thumbByPath = await signedUrlsBatch('chat-photos',
    photoMsgs.map((m) => m.photo_thumb_path));
  const thumbUrls = new Map(photoMsgs.map((m) => [m.id, thumbByPath.get(m.photo_thumb_path)]));
  await signedUrlsBatch('chat-photos', state.messages
    .filter((m) => m.kind === 'sticker' && m.sticker_id?.startsWith('custom:'))
    .map((m) => m.sticker_id.slice(7)));
  for (const m of state.messages) {
    const sig = [m.kind, m.body, m.sticker_id, m.photo_original_path,
      m.photo_thumb_path, m.photo_deleted_at, m.delivered_at, m.read_at,
      m.reply_to_id, m.deleted_at, JSON.stringify(m.reactions || {}), m.failed ? 'F' : '',
      nameOf(m.sender_id)].join('|');
    const cached = rowHtmlCache.get(m.id);
    if (cached && cached.sig === sig) { parts.push({ id: m.id, html: cached.html }); continue; }
    const mine = m.sender_id === state.user.id;
    const time = new Date(m.created_at).toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' });
    let inner = '';
    if (m.deleted_at) inner = '<span class="deleted-msg">🚫 已刪除訊息</span>';
    else if (m.kind === 'text' && /^📍/.test(m.body || '')) {
      const coords = (m.body.match(/(-?\d+\.\d+),(-?\d+\.\d+)/) || []).slice(1).join(',');
      inner = `📍 <a href="https://maps.google.com/?q=${coords}" target="_blank" rel="noopener noreferrer" data-live-loc="${m.sender_id}">${escapeHtml(m.body.replace(/-?\d+\.\d+,-?\d+\.\d+/, '撳入去睇地圖'))}</a>`;
    }
    else if (m.kind === 'text' && (m.body || '').startsWith('📊投票：')) {
      const [q, ...opts] = m.body.slice(5).split('|');
      inner = `📊 <strong>${escapeHtml(q)}</strong>` + opts.map((o) =>
        `<button class="btn btn-ghost btn-small" data-poll-vote="${escapeHtml(o)}" type="button">${escapeHtml(o)}</button>`).join(' ');
    }
    else if (m.kind === 'text') inner = escapeHtml(m.body).replace(
      /(https?:\/\/[^\s<]+)/g,
      (url) => `<a href="${url.replace(/&amp;/g, '&')}" target="_blank" rel="noopener noreferrer">${url}</a>`);
    else if (m.kind === 'sticker' && !m.deleted_at && m.sticker_id?.startsWith('custom:')) {
      const url = await signedUrl('chat-photos', m.sticker_id.slice(7));
      inner = `<img class="custom-sticker" src="${url}" alt="自製 sticker">`;
    }
    else if (m.kind === 'sticker' && !m.deleted_at) {
      const label = STICKERS.find((x) => x.id === m.sticker_id)?.label;
      inner = stickerSvg(m.sticker_id) + (label ? `<span class="sticker-label">${escapeHtml(label)}</span>` : '');
    }
    else if (m.kind === 'photo' && !m.deleted_at) {
      const thumb = thumbUrls.get(m.id) || '';
      const isVoice = /\.(m4a|mp3|ogg|wav|aac)$/i.test(m.photo_original_path || '');
      const isDoc = /\.(pdf|docx?|xlsx?|pptx?|txt|zip)$/i.test(m.photo_original_path || '');
      const isChunked = (m.photo_original_path || '').endsWith('.ojparts');
      const isVideo = isChunked || /\.(mov|mp4|m4v|webm)$/i.test(m.photo_original_path || '');
      if (isDoc && m.photo_original_path && !m.photo_deleted_at) {
        const durl = await signedUrl('chat-photos', m.photo_original_path);
        inner = `📄 <a href="${durl}" target="_blank" rel="noopener noreferrer">${escapeHtml(m.body || '文件')}</a><span class="meta">留一星期，之後自動刪除</span>`;
      } else if (isVoice && m.photo_original_path && !m.photo_deleted_at) {
        const vurl = await signedUrl('chat-photos', m.photo_original_path);
        inner = `<span class="meta">🎤 語音訊息${m.body ? ` · ${escapeHtml(m.body)}` : ''}</span><audio controls preload="metadata" src="${vurl}"></audio>`;
      } else if (isChunked && !m.photo_deleted_at) {
        inner = `${thumb ? `<img class="photo" src="${thumb}" alt="長影片" loading="lazy" decoding="async">` : ''}
          <span class="meta">🎬 長影片，儲存嗰陣會自動砌返完整版</span>`;
      } else if (isVideo && m.photo_original_path && !m.photo_deleted_at) {
        const vurl = await signedUrl('chat-photos', m.photo_original_path);
        inner = `<video class="photo" src="${vurl}" poster="${thumb}" controls playsinline preload="metadata"></video>`;
      } else {
        const src = (m.photo_original_path && !m.photo_deleted_at
          ? await signedUrl('chat-photos', m.photo_original_path) : '') || thumb;
        inner = `<img class="photo" src="${src}" alt="${isVideo ? '影片' : '相片'}" loading="lazy" decoding="async" data-full-photo="${m.id}">`;
      }
      if (!mine && !isVoice && !isDoc && m.photo_original_path && !m.photo_deleted_at) {
        inner += `<button class="btn btn-pink btn-small" data-save-photo="${m.id}" type="button">儲存落我手機</button>
          <span class="meta">儲存後雲端原圖會自動刪除</span>`;
      } else if (m.photo_deleted_at) {
        inner += '<span class="meta">已儲存落手機，雲端副本已刪除</span>';
      }
    }
    let heart = '';
    if (mine && 'delivered_at' in m && !m.read_at) {
      heart = m.delivered_at
        ? '<span class="heart delivered" title="已送達">♥</span>'
        : '<span class="heart" title="未送達">♡</span>';
    }
    let quote = '';
    if (m.reply_to_id && !m.deleted_at) {
      const q = state.messages.find((x) => x.id === m.reply_to_id);
      const qText = !q ? '原訊息' : q.deleted_at ? '已刪除訊息'
        : q.kind === 'text' ? q.body : q.kind === 'sticker' ? '[sticker]' : '[相片/影片]';
      quote = `<div class="quote"><strong>${escapeHtml(q ? nameOf(q.sender_id) : '')}</strong>${escapeHtml(String(qText).slice(0, 80))}</div>`;
    }
    const reacts = m.reactions && !m.deleted_at
      ? Object.values(m.reactions).filter(Boolean) : [];
    const reactHtml = reacts.length
      ? `<span class="reactions">${reacts.map(escapeHtml).join('')}</span>` : '';
    const failHtml = m.failed
      ? `<button type="button" class="retry-btn" data-retry="${m.id}">⚠️ 未傳送，撳呢度重新傳送</button>` : '';
    const rowHtml = `<div class="msg-row ${mine ? 'mine' : 'theirs'}" data-mid="${m.id}">${heart}<div class="msg ${mine ? 'mine' : 'theirs'}">${quote}${inner}${reactHtml}${failHtml}<span class="meta">${escapeHtml(nameOf(m.sender_id))} · ${time}</span></div></div>`;
    rowHtmlCache.set(m.id, { sig, html: rowHtml });
    parts.push({ id: m.id, html: rowHtml });
  }
  const nearBottom = chatFirstRender
    || list.scrollHeight - list.scrollTop - list.clientHeight < 160;
  // 記住睇緊邊行，更新後返返同一位置，唔好彈去舊對話。
  let anchorId = null; let anchorOffset = 0;
  if (!nearBottom) {
    for (const el of list.querySelectorAll(':scope > .msg-row[data-mid]')) {
      const r = el.getBoundingClientRect(); const lr = list.getBoundingClientRect();
      if (r.bottom > lr.top) { anchorId = el.dataset.mid; anchorOffset = r.top - lr.top; break; }
    }
  }
  chatFirstRender = false;
  const html = parts.map((x) => x.html).join('') || '<p class="empty">未有訊息，send 第一句啦</p>';
  // 增量更新：新訊息只加落尾，改咗嗰行先換，唔好成版重畫令啲相閃。
  if (lastChatHtml !== html) {
    const existing = [...list.querySelectorAll(':scope > .msg-row[data-mid]')];
    const canPatch = existing.length > 0 && parts.length >= existing.length
      && existing.every((el, i) => el.dataset.mid === parts[i].id);
    if (canPatch) {
      parts.forEach((part, i) => {
        if (i < existing.length) {
          if (lastRowHtml.get(part.id) !== part.html) {
            const tpl = document.createElement('template');
            tpl.innerHTML = part.html;
            existing[i].replaceWith(tpl.content.firstElementChild);
          }
        } else {
          list.insertAdjacentHTML('beforeend', part.html);
        }
      });
    } else {
      list.innerHTML = html;
    }
    lastRowHtml = new Map(parts.map((x) => [x.id, x.html]));
    lastChatHtml = html;
  }
  clearTimeout(window.__ojSnapTimer);
  window.__ojSnapTimer = setTimeout(() => {
    try { localStorage.setItem('oj-chat-snapshot', html); } catch { /* 太大就唔存 */ }
  }, 1500);
  // 冇重畫嗰陣按鈕仲係舊嗰啲，唔好重複加 listener，唔係撳一次會觸發好多次。
  $$('[data-retry]').forEach((btn) => {
    if (btn.dataset.wired) return;
    btn.dataset.wired = '1';
    btn.addEventListener('click', () => retryMessage(btn.dataset.retry));
  });
  $$('[data-save-photo]').forEach((btn) => {
    if (btn.dataset.wired) return;
    btn.dataset.wired = '1';
    btn.addEventListener('click', () => savePhotoToPhone(btn.dataset.savePhoto));
  });
  if (Date.now() < chatJumpUntil) { /* 搜尋跳轉中，唔好拉返去 */ }
  else if (nearBottom) scrollChatToBottom();
  else if (anchorId) {
    const el = list.querySelector(`:scope > .msg-row[data-mid="${anchorId}"]`);
    if (el) {
      const lr = list.getBoundingClientRect();
      list.scrollTop += el.getBoundingClientRect().top - lr.top - anchorOffset;
    }
  }
}

function resizeImage(file, maxSize, quality = 0.85) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('圖片處理失敗'))), 'image/jpeg', quality);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

function saveFailedMessages() {
  try {
    const failed = state.messages.filter((m) => m.failed)
      .map((m) => ({ id: m.id, kind: m.kind, body: m.body, sticker_id: m.sticker_id,
        reply_to_id: m.reply_to_id || null, photo_original_path: m.photo_original_path || null,
        photo_thumb_path: m.photo_thumb_path || null, created_at: m.created_at, pushBody: m.pushBody }));
    localStorage.setItem('oj-failed', JSON.stringify(failed));
  } catch { /* ignore */ }
}
function restoreFailedMessages() {
  try {
    const failed = JSON.parse(localStorage.getItem('oj-failed') || '[]');
    for (const f of failed) {
      if (!state.messages.some((m) => m.id === f.id)) {
        state.messages.push({ ...f, couple_id: state.couple.id, sender_id: state.user.id,
          delivered_at: null, read_at: null, failed: true });
      }
    }
    state.messages.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    failed.forEach((f) => { if (typeof scheduleAutoRetry === 'function') scheduleAutoRetry(f.id); });
  } catch { /* ignore */ }
}
const retryTimers = new Map();
function scheduleAutoRetry(tempId, attempt = 0) {
  clearTimeout(retryTimers.get(tempId));
  const delay = Math.min(60000, 5000 * 2 ** attempt); // 5s,10s,20s,40s,60s...
  retryTimers.set(tempId, setTimeout(async () => {
    const m = state.messages.find((x) => x.id === tempId);
    if (!m || !m.failed) return;
    const ok = await retryMessage(tempId, true);
    if (!ok) scheduleAutoRetry(tempId, attempt + 1);
  }, delay));
}
window.addEventListener('online', () => {
  state.messages.filter((m) => m.failed).forEach((m) => scheduleAutoRetry(m.id, 0));
});
const retryInFlight = new Set();
function newMessageId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
async function fetchExistingMessage(id) {
  const { data } = await state.supabase.from('messages').select('*').eq('id', id).single();
  return data || null;
}
async function retryMessage(tempId, silent = false) {
  if (retryInFlight.has(tempId)) return true; // 已重試緊，唔好重複 insert
  const m = state.messages.find((x) => x.id === tempId);
  if (!m) return true;
  retryInFlight.add(tempId);
  clearTimeout(retryTimers.get(tempId));
  try {
  m.failed = false; rowHtmlCache.delete(tempId);
  const fields = { kind: m.kind };
  if (m.body) fields.body = m.body;
  if (m.sticker_id) fields.sticker_id = m.sticker_id;
  if (m.reply_to_id) fields.reply_to_id = m.reply_to_id;
  if (m.photo_original_path) fields.photo_original_path = m.photo_original_path;
  if (m.photo_thumb_path) fields.photo_thumb_path = m.photo_thumb_path;
  // 用返同一個 id：上次其實入咗資料庫但回覆遺失嗰陣，重試唔會變兩句。
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tempId);
  let { data: inserted, error } = await state.supabase.from('messages').insert({
    ...(isUuid ? { id: tempId } : {}),
    couple_id: state.couple.id, sender_id: state.user.id, ...fields,
  }).select('*').single();
  if (error && error.code === '23505' && isUuid) { inserted = await fetchExistingMessage(tempId); if (inserted) error = null; }
  if (error) {
    m.failed = true; rowHtmlCache.delete(tempId); saveFailedMessages();
    await renderChat();
    if (!silent) toast('都係 send 唔到，會喺後面繼續自動重試');
    return false;
  }
  state.messages = state.messages.filter((x) => x.id !== tempId);
  if (inserted && !state.messages.some((x) => x.id === inserted.id)) state.messages.push(inserted);
  saveFailedMessages();
  await renderChat(); scrollChatToBottom();
  notifyPartner(`${state.me.username} 傳訊息俾你`, m.pushBody || '有新訊息', inserted?.id);
  return true;
  } finally { retryInFlight.delete(tempId); }
}

async function sendMessage(fields, pushBody) {
  // 即刻顯示自己嗰句，唔使等伺服器回覆先見到。
  const tempId = newMessageId();
  const optimistic = fields.kind !== 'photo';
  if (optimistic) {
    state.messages.push({
      id: tempId, couple_id: state.couple.id, sender_id: state.user.id,
      created_at: new Date().toISOString(), delivered_at: null, read_at: null,
      ...fields,
    });
    if (fields.kind === 'text') {
      const time = new Date().toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' });
      $('#chatList').insertAdjacentHTML('beforeend',
        `<div class="msg-row mine" data-mid="${tempId}"><span class="heart" title="未送達">♡</span><div class="msg mine">${escapeHtml(fields.body)}<span class="meta">${escapeHtml(state.me.username)} · ${time}</span></div></div>`);
      lastChatHtml = null; // 下次 render 會對齊
      scrollChatToBottom();
    } else {
      await renderChat();
      scrollChatToBottom();
    }
  }
  let { data: inserted, error } = await state.supabase.from('messages').insert({
    id: tempId, couple_id: state.couple.id, sender_id: state.user.id, ...fields,
  }).select('*').single();
  if (error && error.code === '23505') { inserted = await fetchExistingMessage(tempId); if (inserted) error = null; }
  if (error) {
    const m = state.messages.find((x) => x.id === tempId);
    if (m) { m.failed = true; m.pushBody = pushBody; }
    else if (optimistic === false) {
      state.messages.push({ id: tempId, couple_id: state.couple.id, sender_id: state.user.id,
        created_at: new Date().toISOString(), delivered_at: null, read_at: null,
        ...fields, failed: true, pushBody });
    }
    rowHtmlCache.delete(tempId);
    saveFailedMessages();
    await renderChat(); scrollChatToBottom();
    scheduleAutoRetry(tempId);
    toast('未傳送到，會自動重試，亦可以撳掣即刻重新傳送');
    return false;
  }
  state.messages = state.messages.filter((m) => m.id !== tempId);
  if (inserted && !state.messages.some((m) => m.id === inserted.id)) {
    state.messages.push(inserted);
  }
  await renderChat();
  scrollChatToBottom();
  notifyPartner(`${state.me.username} 傳訊息俾你`, pushBody, inserted?.id);
  return true;
}

$('#chatList').addEventListener('scroll', () => {
  if ($('#chatList').scrollTop < 80) loadOlderMessages();
});
function autoGrowChatInput() {
  const input = $('#chatInput');
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
}
$('#chatInput').addEventListener('input', () => {
  autoGrowChatInput();
  noteTyping();
  // 撳通知會重新載入頁面；草稿存低，唔好打到一半唔見咗。
  try { localStorage.setItem('oj-draft', $('#chatInput').value); } catch { /* ignore */ }
});
try {
  const draft = localStorage.getItem('oj-draft');
  if (draft) { $('#chatInput').value = draft; autoGrowChatInput(); }
} catch { /* ignore */ }
$('#chatInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const input = e.target;
    const start = input.selectionStart ?? input.value.length;
    input.setRangeText('\n', start, input.selectionEnd ?? start, 'end');
    autoGrowChatInput();
    try { localStorage.setItem('oj-draft', input.value); } catch { /* ignore */ }
  }
});

let replyTo = null;
function setReplyTo(m) {
  replyTo = m;
  const bar = $('#replyBar');
  if (!m) { bar.hidden = true; return; }
  const text = m.kind === 'text' ? m.body : m.kind === 'sticker' ? '[sticker]' : '[相片/影片]';
  $('#replyBarText').textContent = `回覆 ${nameOf(m.sender_id)}：${String(text).slice(0, 60)}`;
  bar.hidden = false;
  $('#chatInput').focus();
}
$('#replyCancel').addEventListener('click', () => setReplyTo(null));

$('#chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#chatInput');
  const body = input.value.trim();
  if (!body) return;
  input.value = '';
  try { localStorage.removeItem('oj-draft'); } catch { /* ignore */ }
  autoGrowChatInput();
  const fields = { kind: 'text', body };
  if (replyTo) fields.reply_to_id = replyTo.id;
  setReplyTo(null);
  await sendMessage(fields, body.slice(0, 80));
});


/* 長按訊息：reaction / 回覆 / 刪除；向右拉：回覆（好似 WhatsApp） */
const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];
function closeMsgMenu() { document.querySelector('.msg-menu')?.remove(); }
function openMsgMenu(m, x, y) {
  closeMsgMenu();
  const mine = m.sender_id === state.user.id;
  const menu = document.createElement('div');
  menu.className = 'msg-menu';
  menu.innerHTML = `<div class="msg-menu-reactions">${REACTION_EMOJIS.map((e) =>
    `<button type="button" data-react="${e}">${e}</button>`).join('')}</div>
    <button type="button" data-act="reply">↩ 回覆</button>
    ${m.kind === 'text' ? '<button type="button" data-act="copy">📋 複製</button>' : ''}
    ${mine ? '<button type="button" data-act="delete" class="danger">🗑 刪除（雙方）</button>' : ''}`;
  document.body.appendChild(menu);
  menu.style.left = `${Math.min(x, innerWidth - 250)}px`;
  menu.style.top = `${Math.max(70, Math.min(y - 120, innerHeight - 190))}px`;
  menu.querySelectorAll('[data-react]').forEach((b) => b.addEventListener('click', async () => {
    closeMsgMenu();
    const reactions = { ...(m.reactions || {}) };
    if (reactions[state.user.id] === b.dataset.react) delete reactions[state.user.id];
    else reactions[state.user.id] = b.dataset.react;
    const { error } = await state.supabase.from('messages')
      .update({ reactions }).eq('id', m.id);
    if (error) { toast(`Reaction 唔到：${error.message}`); return; }
    m.reactions = reactions; rowHtmlCache.delete(m.id); await renderChat();
  }));
  menu.querySelector('[data-act="copy"]')?.addEventListener('click', async () => {
    closeMsgMenu();
    try { await navigator.clipboard.writeText(m.body || ''); toast('已複製'); }
    catch { toast('複製唔到'); }
  });
  menu.querySelector('[data-act="reply"]')?.addEventListener('click', () => {
    closeMsgMenu(); setReplyTo(m);
  });
  menu.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
    closeMsgMenu();
    if (!confirm('喺雙方手機刪除呢句訊息？')) return;
    const { error } = await state.supabase.from('messages')
      .update({ deleted_at: new Date().toISOString(), body: null }).eq('id', m.id);
    if (error) { toast(`刪唔到：${error.message}`); return; }
    m.deleted_at = new Date().toISOString(); m.body = null;
    rowHtmlCache.delete(m.id); await renderChat();
  });
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.msg-menu')) closeMsgMenu();
});
{
  const list = $('#chatList');
  let pressTimer = null; let startX = 0; let startY = 0; let row = null;
  list.addEventListener('touchstart', (e) => {
    row = e.target.closest('.msg-row[data-mid]');
    if (!row || row.dataset.mid.startsWith('temp-')) { row = null; return; }
    const t = e.touches[0]; startX = t.clientX; startY = t.clientY;
    pressTimer = setTimeout(() => {
      const m = state.messages.find((x) => x.id === row.dataset.mid);
      if (m && !m.deleted_at) openMsgMenu(m, startX, startY);
    }, 450);
  }, { passive: true });
  list.addEventListener('touchmove', (e) => {
    if (!row) return;
    const t = e.touches[0];
    const dx = t.clientX - startX; const dy = Math.abs(t.clientY - startY);
    if (Math.abs(dx) > 12 || dy > 12) clearTimeout(pressTimer);
    if (dx > 0 && dy < 40) row.style.transform = `translateX(${Math.min(dx, 70)}px)`;
  }, { passive: true });
  list.addEventListener('touchend', (e) => {
    clearTimeout(pressTimer);
    if (!row) return;
    const dx = e.changedTouches[0].clientX - startX;
    row.style.transform = '';
    if (dx > 55) {
      const m = state.messages.find((x) => x.id === row.dataset.mid);
      if (m && !m.deleted_at) setReplyTo(m);
    }
    row = null;
  }, { passive: true });
}


/* 搜尋聊天記錄 */
$('#chatSearchToggle').addEventListener('click', () => {
  switchTab('chat');
  const bar = $('#chatSearchBar');
  bar.hidden = !bar.hidden;
  if (!bar.hidden) $('#chatSearchInput').focus();
  else $('#chatSearchResults').hidden = true;
});
let searchTimer = null;
$('#chatSearchInput').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  const box = $('#chatSearchResults');
  if (!q) { box.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    const { data, error } = await state.supabase.from('messages').select('*')
      .eq('couple_id', state.couple.id).eq('kind', 'text')
      .ilike('body', `%${q.replace(/[%_]/g, '')}%`)
      .order('created_at', { ascending: false }).limit(50);
    if (error) { box.innerHTML = '<p class="empty">搜尋失敗</p>'; box.hidden = false; return; }
    const rows = (data || []).filter((m) => !m.deleted_at);
    box.innerHTML = rows.length ? rows.map((m) => {
      const d = new Date(m.created_at);
      const when = `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${d.toLocaleTimeString('zh-HK', { hour: '2-digit', minute: '2-digit' })}`;
      return `<button type="button" class="search-hit" data-hit="${m.id}">
        <strong>${escapeHtml(nameOf(m.sender_id))}</strong> <span class="meta">${when}</span>
        <span>${escapeHtml(m.body.slice(0, 100))}</span></button>`;
    }).join('') : '<p class="empty">搵唔到</p>';
    box.hidden = false;
    box.querySelectorAll('[data-hit]').forEach((b) => b.addEventListener('click', async () => {
      const hit = rows.find((m) => m.id === b.dataset.hit);
      box.hidden = true;
      if (!state.messages.some((m) => m.id === hit.id)) {
        // 載入嗰句前後嘅訊息
        const { data: around } = await state.supabase.from('messages').select('*')
          .eq('couple_id', state.couple.id)
          .lte('created_at', hit.created_at)
          .order('created_at', { ascending: false }).limit(50);
        const byId = new Map(state.messages.map((m) => [m.id, m]));
        (around || []).forEach((m) => byId.set(m.id, m));
        state.messages = [...byId.values()]
          .sort((a, b2) => new Date(a.created_at) - new Date(b2.created_at));
        await renderChat();
      }
      $('#chatSearchBar').hidden = true;
      $('#chatSearchInput').blur();
      chatJumpUntil = Date.now() + 4000;
      const jump = () => {
        const el = document.querySelector(`.msg-row[data-mid="${hit.id}"]`);
        const list = $('#chatList');
        if (!el || !list) return;
        list.scrollTop += el.getBoundingClientRect().top
          - list.getBoundingClientRect().top - list.clientHeight / 3;
        el.classList.add('flash');
        setTimeout(() => el.classList.remove('flash'), 2000);
      };
      setTimeout(jump, 400);
    }));
  }, 350);
});

$('#stickerToggle').addEventListener('click', async () => {
  const panel = $('#stickerPanel');
  panel.hidden = !panel.hidden;
  if (!panel.hidden) await renderStickerPanel();
});
async function renderStickerPanel() {
  let custom = [];
  try {
    const { data } = await state.supabase.from('custom_stickers').select('*')
      .eq('couple_id', state.couple.id).order('created_at');
    custom = data || [];
  } catch { /* 未加 custom_stickers 表就淨係顯示內置 */ }
  const packs = new Map();
  for (const c of custom) {
    const pack = c.pack || '未分類';
    if (!packs.has(pack)) packs.set(pack, []);
    packs.get(pack).push(c);
  }
  let html = `
    <div id="stickerPackListView" hidden>
      ${[...new Set(STICKERS.map((x) => x.pack || '小奶奶'))].map((name) =>
        `<button type="button" class="pack-row" data-pack-jump="${name}"><span>${name}</span><span>${STICKERS.filter((x) => (x.pack || '小奶奶') === name).length} 個</span></button>`).join('')}
      ${[...packs].map(([name, items]) =>
        `<button type="button" class="pack-row" data-pack-jump="${escapeHtml(name)}"><span>${escapeHtml(name)}</span><span>${items.length} 個</span></button>`).join('')}
    </div>
    `
    + [...new Set(STICKERS.map((x) => x.pack || '小奶奶'))].map((name) =>
      `<h4 data-pack-head="${name}">${name}</h4><div class="sticker-grid">`
      + STICKERS.filter((x) => (x.pack || '小奶奶') === name).map((s) =>
        `<button type="button" data-sticker="${s.id}">${stickerSvg(s.id)}<small>${s.label}</small></button>`).join('')
      + '</div>').join('');
  for (const [pack, items] of packs) {
    const cells = await Promise.all(items.map(async (c) => {
      const url = await signedUrl('chat-photos', c.path);
      return `<div class="sticker-cell">
        <button type="button" data-sticker="custom:${c.path}" data-custom-id="${c.id}" data-custom-label="${escapeHtml(c.label || '')}" data-custom-pack="${escapeHtml(c.pack || '')}"><img class="custom-sticker" src="${url}" alt=""><small>${escapeHtml(c.label || '自製')}</small></button>
        <button type="button" class="sticker-del" data-del-sticker="${c.id}" data-del-path="${c.path}" aria-label="刪除">×</button>
      </div>`;
    }));
    html += `<h4 data-pack-head="${escapeHtml(pack)}">${escapeHtml(pack)}</h4><div class="sticker-grid">${cells.join('')}</div>`;
  }
  html += `<div class="sticker-grid" style="margin-top:.6rem">
    <label class="sticker-add">＋<small>自製 sticker</small><input id="customStickerInput" type="file" accept="image/*" hidden></label>
  </div>`;
  $('#stickerPanel').innerHTML = html;
  $('#stickerPackList').innerHTML = [...packs.keys()]
    .filter((p) => p !== '未分類')
    .map((p) => `<option value="${escapeHtml(p)}">`).join('');
  $$('[data-pack-jump]').forEach((btn) => btn.addEventListener('click', () => {
    $('#stickerPackListView').hidden = true;
    document.querySelector(`[data-pack-head="${btn.dataset.packJump}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  $$('[data-custom-id]').forEach((btn) => {
    let timer = null;
    btn.addEventListener('pointerdown', () => {
      timer = setTimeout(async () => {
        btn.dataset.longPressed = '1';
        const choice = prompt('長撳選項：打 1 改名、2 重新分類、3 刪除');
        if (choice === '1') {
          const label = prompt('新名稱？', btn.dataset.customLabel || '');
          if (label) {
            const { error } = await state.supabase.from('custom_stickers')
              .update({ label }).eq('id', btn.dataset.customId);
            toast(error ? `改唔到：${error.message}` : '改咗名');
            await renderStickerPanel();
          }
        } else if (choice === '2') {
          const pack = prompt('分類名稱？（留空即未分類）', btn.dataset.customPack || '');
          if (pack !== null) {
            const { error } = await state.supabase.from('custom_stickers')
              .update({ pack: pack || null }).eq('id', btn.dataset.customId);
            toast(error ? `分類唔到：${error.message}` : '分好類');
            await renderStickerPanel();
          }
        } else if (choice === '3') {
          if (!confirm('刪除呢個 sticker？刪咗冇得復原。')) return;
          const path = btn.dataset.sticker.slice(7);
          const { error } = await state.supabase.from('custom_stickers')
            .delete().eq('id', btn.dataset.customId);
          if (error) { toast(`刪唔到：${error.message}`); return; }
          await state.supabase.storage.from('chat-photos').remove([path]);
          toast('Sticker 已刪除');
          await renderStickerPanel();
        }
      }, 600);
    });
    ['pointerup','pointerleave','pointercancel'].forEach((ev) =>
      btn.addEventListener(ev, () => clearTimeout(timer)));
  });
  $$('[data-sticker]').forEach((btn) => btn.addEventListener('click', async () => {
    if (btn.dataset.longPressed) { delete btn.dataset.longPressed; return; }
    $('#stickerPanel').hidden = true;
    const id = btn.dataset.sticker;
    const label = STICKERS.find((s) => s.id === id)?.label || '自製';
    await sendMessage({ kind: 'sticker', sticker_id: id }, `傳咗「${label}」sticker`);
  }));
  $$('[data-del-sticker]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!confirm('刪除呢個 sticker？刪咗冇得復原。')) return;
    const { error } = await state.supabase.from('custom_stickers')
      .delete().eq('id', btn.dataset.delSticker);
    if (error) { toast(`刪唔到：${error.message}`); return; }
    await state.supabase.storage.from('chat-photos').remove([btn.dataset.delPath]);
    toast('Sticker 已刪除');
    await renderStickerPanel();
  }));
  $('#customStickerInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) openStickerEditor(file);
  });
}


/* ---------- 語音訊息：撳住錄音，放手傳送 ---------- */
let mediaRecorder = null; let recordChunks = []; let recordStart = 0; let recordStream = null;
async function startRecording() {
  if (mediaRecorder) return;
  try {
    if (!recordStream?.active) {
      recordStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    }
  } catch { toast('開唔到咪高峰，請喺設定容許使用咪高峰'); return; }
  const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']
    .find((t) => window.MediaRecorder?.isTypeSupported(t)) || '';
  mediaRecorder = new MediaRecorder(recordStream,
    { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 });
  recordChunks = [];
  mediaRecorder.ondataavailable = (e) => { if (e.data.size) recordChunks.push(e.data); };
  mediaRecorder.onstop = async () => {
    const secs = Math.round((Date.now() - recordStart) / 1000);
    // 保留咪高峰連線，同一段開 app 期間唔使再問授權；閒置 2 分鐘先放。
    clearTimeout(window.__ojMicTimer);
    window.__ojMicTimer = setTimeout(() => {
      recordStream?.getTracks().forEach((t) => t.stop());
      recordStream = null;
    }, 120000);
    $('#recordBar').hidden = true;
    const type = mediaRecorder.mimeType || 'audio/mp4';
    mediaRecorder = null;
    if (secs < 1 || !recordChunks.length) { toast('錄音太短，撳住耐少少'); return; }
    const blob = new Blob(recordChunks, { type });
    const ext = type.includes('webm') ? 'ogg' : 'm4a';
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const path = `${state.couple.id}/${stamp}-voice.${ext}`;
    toast('傳送緊語音…');
    const { error } = await state.supabase.storage.from('chat-photos')
      .upload(path, blob, { contentType: type });
    if (error) { toast(`語音傳送失敗：${error.message}`); return; }
    await sendMessage(
      { kind: 'photo', body: `${secs} 秒`, photo_original_path: path, photo_thumb_path: null },
      `傳咗一段 ${secs} 秒語音俾你`,
    );
  };
  recordStart = Date.now();
  mediaRecorder.start();
  $('#recordBar').hidden = false;
  setTimeout(() => { if (mediaRecorder?.state === 'recording') mediaRecorder.stop(); }, 120000);
}
function stopRecording() {
  if (mediaRecorder?.state === 'recording') mediaRecorder.stop();
}
const voiceBtn = $('#voiceBtn');
const MIC_SVG = voiceBtn.innerHTML;
const SEND_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" style="width:24px;height:24px"><path d="M3 11l18-8-6 18-3.5-7.5z"/></svg>';
function syncMicSend() {
  const hasText = $('#chatInput').value.trim().length > 0;
  voiceBtn.innerHTML = hasText ? SEND_SVG : MIC_SVG;
  voiceBtn.setAttribute('aria-label', hasText ? '傳送' : '撳住錄音');
}
$('#chatInput').addEventListener('input', syncMicSend);
voiceBtn.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if ($('#chatInput').value.trim()) return;
  startRecording();
});
voiceBtn.addEventListener('pointerup', () => {
  if ($('#chatInput').value.trim()) {
    $('#chatForm').requestSubmit();
    setTimeout(syncMicSend, 50);
    return;
  }
  stopRecording();
});
voiceBtn.addEventListener('pointercancel', stopRecording);
voiceBtn.addEventListener('contextmenu', (e) => e.preventDefault());


/* ---------- ＋選單：位置／活動／投票／文件 ---------- */
$('#chatList').addEventListener('click', () => {
  $('#stickerPanel').hidden = true;
  $('#plusPanel').hidden = true;
});
$('#plusToggle').addEventListener('click', () => {
  const panel = $('#plusPanel');
  panel.hidden = !panel.hidden;
});
let liveLocTimer = null;
function sendLocation(liveMinutes) {
  if (!navigator.geolocation) { toast('呢部機攞唔到位置'); return; }
  toast('攞緊位置…');
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const { latitude, longitude } = pos.coords;
    const label = liveMinutes ? `📍即時位置（${liveMinutes} 分鐘）：` : '📍位置：';
    await sendMessage({ kind: 'text', body: `${label}${latitude.toFixed(6)},${longitude.toFixed(6)}` },
      liveMinutes ? `分享咗即時位置俾你（${liveMinutes} 分鐘）` : '傳咗位置俾你');
    if (liveMinutes) {
      clearInterval(liveLocTimer);
      const until = Date.now() + liveMinutes * 60000;
      liveLocTimer = setInterval(() => {
        if (Date.now() > until) { clearInterval(liveLocTimer); return; }
        navigator.geolocation.getCurrentPosition((p) => {
          state.supabase.channel(`couple-${state.couple.id}`).send({
            type: 'broadcast', event: 'live-location',
            payload: { userId: state.user.id, lat: p.coords.latitude, lng: p.coords.longitude },
          });
        }, () => {}, { maximumAge: 30000 });
      }, 30000);
      toast(`即時位置分享緊，${liveMinutes} 分鐘後自動停（要保持開住 app）`);
    }
  }, () => toast('攞唔到位置，請容許使用定位'), { timeout: 10000 });
}
document.querySelectorAll('[data-plus]').forEach((b) => b.addEventListener('click', async () => {
  $('#plusPanel').hidden = true;
  const action = b.dataset.plus;
  if (action === 'location-menu') { $('#plusPanel').hidden = false; $('#locationMenu').hidden = false; return; }
  if (action === 'location') sendLocation(0);
  else if (action === 'live15') sendLocation(15);
  else if (action === 'live30') sendLocation(30);
  else if (action === 'live60') sendLocation(60);
  else if (action === 'event') {
    const title = prompt('活動名稱？');
    if (!title) return;
    const when = prompt('幾時？（例如 2027-01-20 19:00）');
    const start = when ? new Date(when.replace(' ', 'T')) : null;
    if (!start || Number.isNaN(start)) { toast('日期格式唔啱'); return; }
    const { error } = await state.supabase.from('events').insert({
      couple_id: state.couple.id, title, starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + 3600000).toISOString(),
      all_day: false, owner_id: null, created_by: state.user.id,
    });
    if (error) { toast(`加入唔到：${error.message}`); return; }
    await sendMessage({ kind: 'text', body: `📅 已加入日曆：${title}（${when}）` },
      `加咗活動「${title}」入日曆`);
    await loadAll();
  } else if (action === 'poll') {
    const q = prompt('投票問題？（例如：今晚食咩？）');
    if (!q) return;
    const opts = prompt('選項，用「、」分開（例如：壽司、打邊爐、茶餐廳）');
    const list = (opts || '').split(/[、,，]/).map((x) => x.trim()).filter(Boolean);
    if (list.length < 2) { toast('最少兩個選項'); return; }
    await sendMessage({ kind: 'text', body: `📊投票：${q}|${list.join('|')}` },
      `發起咗投票：${q}`);
  }
}));
document.addEventListener('click', async (e) => {
  const vote = e.target.closest?.('[data-poll-vote]');
  if (vote) await sendMessage({ kind: 'text', body: `我投：${vote.dataset.pollVote}` }, '投咗票');
});
$('#chatDocInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  $('#plusPanel').hidden = true;
  if (!file) return;
  if (file.size > 45 * 1024 * 1024) { toast('文件太大（上限 45MB）'); return; }
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase();
  const path = `${state.couple.id}/${Date.now()}-doc.${ext}`;
  toast('上載緊文件…');
  const { error } = await state.supabase.storage.from('chat-photos')
    .upload(path, file, { contentType: file.type || 'application/octet-stream' });
  if (error) { toast(`上載失敗：${error.message}`); return; }
  await sendMessage({ kind: 'photo', body: file.name, photo_original_path: path, photo_thumb_path: null },
    `傳咗文件「${file.name}」俾你（留一星期）`);
});
async function expireOldDocuments() {
  const cutoff = Date.now() - 7 * 86400000;
  const old = state.messages.filter((m) => m.kind === 'photo' && m.photo_original_path
    && !m.photo_deleted_at && /\.(pdf|docx?|xlsx?|pptx?|txt|zip)$/i.test(m.photo_original_path)
    && new Date(m.created_at).getTime() < cutoff);
  for (const m of old) {
    await state.supabase.storage.from('chat-photos').remove([m.photo_original_path]).catch(() => {});
    await state.supabase.from('messages')
      .update({ photo_deleted_at: new Date().toISOString() }).eq('id', m.id).catch(() => {});
  }
}

$('#chatPhotoInput2')?.addEventListener('change', (e) => {
  const main = $('#chatPhotoInput');
  main.files = e.target.files;
  main.dispatchEvent(new Event('change'));
  $('#plusPanel').hidden = true;
});
$('#chatPhotoInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.type.startsWith('video/') || /\.(mov|mp4|m4v|webm)$/i.test(file.name)) {
    if (file.size > 400 * 1024 * 1024) { toast('影片太大（上限 400MB）'); return; }
    toast(file.size > 45 * 1024 * 1024 ? '長片分段上載緊…' : '上載緊影片…');
    try {
      const ext = (file.name.split('.').pop() || 'mov').toLowerCase();
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const originalPath = `${state.couple.id}/${stamp}-original.${ext}`;
      const thumbPath = `${state.couple.id}/${stamp}-thumb.jpg`;
      const storage = state.supabase.storage.from('chat-photos');
      const poster = await Promise.race([
        videoPoster(file).catch(() => null),
        new Promise((r) => setTimeout(() => r(null), 8000)),
      ]);
      let finalPath = originalPath;
      if (file.size > 45 * 1024 * 1024) {
        // 分段上載：每段 40MB，避開免費版單檔 50MB 上限
        const PART = 40 * 1024 * 1024;
        const parts = [];
        for (let i = 0, off = 0; off < file.size; i += 1, off += PART) {
          const partPath = `${state.couple.id}/${stamp}-part${i}.bin`;
          toast(`上載緊第 ${i + 1}/${Math.ceil(file.size / PART)} 段…`);
          const { error } = await storage.upload(partPath, file.slice(off, off + PART),
            { contentType: 'application/octet-stream' });
          if (error) throw error;
          parts.push(partPath);
        }
        finalPath = `${state.couple.id}/${stamp}-original.ojparts`;
        const manifest = new Blob([JSON.stringify(
          { ext, type: file.type || 'video/quicktime', size: file.size, parts })],
          { type: 'application/json' });
        const { error } = await storage.upload(finalPath, manifest, { contentType: 'application/json' });
        if (error) throw error;
      } else {
        const { error } = await storage.upload(originalPath, file, { contentType: file.type || 'video/quicktime' });
        if (error) throw error;
      }
      if (poster) await storage.upload(thumbPath, poster, { contentType: 'image/jpeg' });
      await sendMessage(
        { kind: 'photo', photo_original_path: finalPath, photo_thumb_path: poster ? thumbPath : null },
        '傳咗一段影片俾你，撳入去儲存啦',
      );
    } catch (err) {
      toast(`影片上載失敗：${err.message}`);
    }
    return;
  }
  toast('上載緊相片…');
  try {
    const [original, thumb] = await Promise.all([resizeImage(file, 2048, 0.88), resizeImage(file, 1024, 0.8)]);
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const originalPath = `${state.couple.id}/${stamp}-original.jpg`;
    const thumbPath = `${state.couple.id}/${stamp}-thumb.jpg`;
    const storage = state.supabase.storage.from('chat-photos');
    for (const [path, blob] of [[originalPath, original], [thumbPath, thumb]]) {
      const { error } = await storage.upload(path, blob, { contentType: 'image/jpeg' });
      if (error) throw error;
    }
    await sendMessage(
      { kind: 'photo', photo_original_path: originalPath, photo_thumb_path: thumbPath },
      '傳咗一張相俾你，撳入去儲存啦',
    );
  } catch (err) {
    toast(`相片上載失敗：${err.message}`);
  }
});

function videoPoster(file) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.preload = 'metadata';
    video.src = URL.createObjectURL(file);
    video.onloadeddata = () => { video.currentTime = Math.min(0.5, video.duration / 2 || 0); };
    video.onseeked = () => {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 320 / video.videoWidth);
      canvas.width = video.videoWidth * scale; canvas.height = video.videoHeight * scale;
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(video.src);
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('poster'))), 'image/jpeg', 0.75);
    };
    video.onerror = reject;
  });
}

const pendingSaves = new Map();
async function fetchBlobRetry(url) {
  let lastErr;
  for (let i = 0; i < 3; i += 1) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`下載失敗（${res.status}）`);
      return await res.blob();
    } catch (err) { lastErr = err; await new Promise((r) => setTimeout(r, 1500)); }
  }
  throw lastErr;
}
async function savePhotoToPhone(messageId) {
  const m = state.messages.find((x) => x.id === messageId);
  if (!m?.photo_original_path) return;
  try {
    let pending = pendingSaves.get(messageId);
    if (!pending) {
      let blob; let ext; let removePaths = [m.photo_original_path];
      if (m.photo_original_path.endsWith('.ojparts')) {
        state.signedUrls.delete(`chat-photos/${m.photo_original_path}`);
        const manifestRes = await fetch(await signedUrl('chat-photos', m.photo_original_path), { cache: 'no-store' });
        if (!manifestRes.ok) throw new Error(`搵唔到影片資料（${manifestRes.status}）`);
        const manifest = await manifestRes.json();
        const chunks = [];
        for (let i = 0; i < manifest.parts.length; i += 1) {
          toast(`下載緊第 ${i + 1}/${manifest.parts.length} 段…`);
          state.signedUrls.delete(`chat-photos/${manifest.parts[i]}`);
          chunks.push(await fetchBlobRetry(await signedUrl('chat-photos', manifest.parts[i])));
        }
        blob = new Blob(chunks, { type: manifest.type });
        ext = manifest.ext;
        removePaths = [m.photo_original_path, ...manifest.parts];
      } else {
        blob = await fetchBlobRetry(await signedUrl('chat-photos', m.photo_original_path));
        ext = (m.photo_original_path.split('.').pop() || 'jpg').toLowerCase();
      }
      pending = { blob, ext, removePaths };
      pendingSaves.set(messageId, pending);
    }
    const { blob, ext, removePaths } = pending;
    const file = new File([blob], `our-journey-${Date.now()}.${ext}`,
      { type: blob.type || (ext === 'jpg' ? 'image/jpeg' : `video/${ext === 'mov' ? 'quicktime' : ext}`) });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); }
      catch (err) {
        if (err.name === 'NotAllowedError') {
          toast('下載好啦，再撳一次「儲存落我手機」揀儲存影像');
          return;
        }
        pendingSaves.delete(messageId); throw err;
      }
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
      URL.revokeObjectURL(a.href);
    }
    pendingSaves.delete(messageId);
    await state.supabase.storage.from('chat-photos').remove(removePaths);
    const { error } = await state.supabase.from('messages')
      .update({ photo_saved_at: new Date().toISOString(), photo_deleted_at: new Date().toISOString() })
      .eq('id', m.id);
    if (error) throw error;
    state.signedUrls.delete(`chat-photos/${m.photo_original_path}`);
    toast('儲存好啦，雲端副本已刪除');
    await loadAll();
  } catch (err) {
    if (err.name !== 'AbortError') toast(`儲存失敗：${err.message}`);
  }
}


/* ---------- 相片全屏睇 ---------- */
document.addEventListener('click', async (e) => {
  const img = e.target.closest?.('[data-full-photo]');
  if (!img) return;
  const m = state.messages.find((x) => x.id === img.dataset.fullPhoto);
  if (!m) return;
  const url = m.photo_original_path && !m.photo_deleted_at
    ? await signedUrl('chat-photos', m.photo_original_path) : img.src;
  let overlay = $('#photoViewer');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'photoViewer';
    overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1rem;padding:1rem';
    overlay.innerHTML = '<img style="max-width:100%;max-height:80dvh;object-fit:contain;border-radius:12px">'
      + '<div style="display:flex;gap:.8rem"><button class="btn btn-primary" data-viewer-save type="button">儲存落相簿</button>'
      + '<button class="btn btn-ghost" data-viewer-close type="button">關閉</button></div>';
    document.body.appendChild(overlay);
    overlay.addEventListener('click', (ev) => {
      if (ev.target === overlay || ev.target.closest('[data-viewer-close]')) overlay.hidden = true;
      const save = ev.target.closest('[data-viewer-save]');
      if (save) savePhotoToPhone(save.dataset.viewerSave);
    });
  }
  overlay.querySelector('img').src = url;
  overlay.querySelector('[data-viewer-save]').dataset.viewerSave = m.id;
  overlay.hidden = false;
});

/* ---------- 日曆 ---------- */
function ownerClass(event) {
  if (!event.owner_id) return 'together';
  return event.owner_id === state.user.id ? 'me' : 'partner';
}
function ownerLabel(event) {
  if (!event.owner_id) return '一齊';
  return nameOf(event.owner_id);
}
function filteredEvents() {
  if (state.calFilter === 'all') return state.events;
  return state.events.filter((e) => ownerClass(e) === state.calFilter);
}

let calSig = null;
function renderCalendar() {
  const sig = JSON.stringify([state.events, state.calCursor, state.calSelected,
    state.calFilter, state.me?.username, state.partner?.username]);
  if (sig === calSig) return;
  calSig = sig;
  $('#legendMe').textContent = state.me?.username || '我';
  $('#legendPartner').textContent = state.partner?.username || '佢';
  const cursor = state.calCursor;
  const year = cursor.getFullYear(); const month = cursor.getMonth();
  $('#calTitle').textContent = `${year}年${month + 1}月`;
  const first = new Date(year, month, 1);
  const gridStart = new Date(year, month, 1 - first.getDay());
  const gridEnd = new Date(gridStart.getTime() + 42 * 86400000);
  const occurrences = expandEvents(filteredEvents(), gridStart, gridEnd);
  const today = new Date();
  let html = ['日', '一', '二', '三', '四', '五', '六']
    .map((d) => `<div class="cal-dow">${d}</div>`).join('');
  for (let i = 0; i < 42; i += 1) {
    const day = new Date(gridStart.getTime() + i * 86400000);
    const dayOcc = occurrences.filter((o) => o.start <= new Date(day.getTime() + 86399999) && o.end >= day);
    const classes = ['cal-day'];
    if (day.getMonth() !== month) classes.push('other');
    if (day.toDateString() === today.toDateString()) classes.push('today');
    if (day.toDateString() === state.calSelected.toDateString()) classes.push('selected');
    const dots = [...new Set(dayOcc.map((o) => ownerClass(o.event)))]
      .map((c) => `<i class="dot ${c}"></i>`).join('');
    html += `<button type="button" class="${classes.join(' ')}" data-day="${day.toISOString()}">
      ${day.getDate()}<span class="cal-dots">${dots}</span></button>`;
  }
  $('#calGrid').innerHTML = html;
  $$('[data-day]').forEach((btn) => btn.addEventListener('click', () => {
    state.calSelected = new Date(btn.dataset.day);
    renderCalendar();
  }));

  const sel = new Date(state.calSelected); sel.setHours(0, 0, 0, 0);
  $('#calDayTitle').textContent = `${formatDateHK(sel)}嘅活動`;
  const dayOcc = expandEvents(filteredEvents(), sel, new Date(sel.getTime() + 86399999))
    .filter((o) => o.start <= new Date(sel.getTime() + 86399999) && o.end >= sel);
  $('#eventList').innerHTML = dayOcc.length
    ? dayOcc.map((o) => `<li class="${ownerClass(o.event) === 'partner' ? 'pink' : ''}">
        <strong>${escapeHtml(o.event.title)}</strong>
        <div class="meta"><i class="dot ${ownerClass(o.event)}"></i>${escapeHtml(ownerLabel(o.event))}
        · ${o.event.all_day ? '全日' : formatDateTimeHK(o.start.toISOString())}
        ${o.event.category ? ` · ${escapeHtml(o.event.category)}` : ''}
        ${o.event.location ? ` · ${escapeHtml(o.event.location)}` : ''}</div>
        ${o.event.memo ? `<div>${escapeHtml(o.event.memo)}</div>` : ''}
        <div class="item-actions">
          <button class="btn btn-ghost btn-small" data-edit-event="${o.event.id}" type="button">修改</button>
          <button class="btn btn-danger btn-small" data-del-event="${o.event.id}" type="button">刪除</button>
        </div>
      </li>`).join('')
    : '<li class="empty">呢日未有活動</li>';
  $$('[data-edit-event]').forEach((btn) => btn.addEventListener('click', () => openEventDialog(btn.dataset.editEvent)));
  $$('[data-del-event]').forEach((btn) => btn.addEventListener('click', async () => {
    if (!confirm('刪除呢個活動？')) return;
    const ev = state.events.find((e) => e.id === btn.dataset.delEvent);
    const { error } = await state.supabase.from('events').delete().eq('id', btn.dataset.delEvent);
    if (error) { toast(`刪唔到：${error.message}`); return; }
    if (ev) notifyPartner('日曆更新', `${state.me.username} 刪咗活動「${ev.title}」`, null, 'calendar');
    toast('活動已刪除');
    await loadAll();
  }));
}

$('#calPrev').addEventListener('click', () => {
  state.calCursor = new Date(state.calCursor.getFullYear(), state.calCursor.getMonth() - 1, 1);
  renderCalendar();
});
$('#calNext').addEventListener('click', () => {
  state.calCursor = new Date(state.calCursor.getFullYear(), state.calCursor.getMonth() + 1, 1);
  renderCalendar();
});
$$('#calFilters .chip').forEach((chip) => chip.addEventListener('click', () => {
  state.calFilter = chip.dataset.filter;
  $$('#calFilters .chip').forEach((c) => c.classList.toggle('active', c === chip));
  renderCalendar();
}));

function setEventOwner(owner) {
  state.eventOwner = owner;
  $$('#eventDialog [data-owner]').forEach((b) => b.classList.toggle('active', b.dataset.owner === owner));
  const meBtn = $('#eventDialog [data-owner="me"]');
  const partnerBtn = $('#eventDialog [data-owner="partner"]');
  meBtn.textContent = state.me?.username || '我';
  partnerBtn.textContent = state.partner?.username || '佢';
}
$$('#eventDialog [data-owner]').forEach((b) => b.addEventListener('click', () => setEventOwner(b.dataset.owner)));

function openEventDialog(eventId = null) {
  state.editingEventId = eventId;
  const dialog = $('#eventDialog');
  const ev = eventId ? state.events.find((e) => e.id === eventId) : null;
  $('#eventDialogTitle').textContent = ev ? '修改活動' : '新增活動';
  $('#eventDelete').hidden = !ev;
  setEventOwner(ev ? ownerClass(ev) : 'together');
  $('#eventTitle').value = ev?.title || '';
  $('#eventCategory').value = ev?.category || '約會';
  $('#eventLocation').value = ev?.location || '';
  $('#eventAllDay').checked = Boolean(ev?.all_day);
  const start = ev ? new Date(ev.starts_at) : new Date(state.calSelected.setHours(19, 0, 0, 0));
  const end = ev ? new Date(ev.ends_at) : new Date(start.getTime() + 3600000);
  $('#eventStart').value = toLocalInputValue(start);
  $('#eventEnd').value = toLocalInputValue(end);
  $('#eventRepeat').value = ev?.repeat_rule || 'none';
  $('#eventReminder').value = ev?.reminder_minutes == null ? '' : String(ev.reminder_minutes);
  $('#eventMemo').value = ev?.memo || '';
  dialog.showModal();
}
$('#addEventBtn').addEventListener('click', () => openEventDialog());
$('#eventClose').addEventListener('click', () => $('#eventDialog').close());

$('#eventStart').addEventListener('change', () => {
  const start = $('#eventStart').value;
  if (!start) return;
  const end = new Date(start);
  end.setHours(end.getHours() + 1);
  const pad = (n) => String(n).padStart(2, '0');
  $('#eventEnd').value = `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}T${pad(end.getHours())}:${pad(end.getMinutes())}`;
  const endInput = $('#eventEnd');
  endInput.focus();
  try { endInput.showPicker(); } catch { /* iOS 未必支援，focus 住等佢撳 */ }
});

$('#eventForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const ownerId = state.eventOwner === 'together' ? null
    : state.eventOwner === 'me' ? state.user.id : state.partner?.id;
  const payload = {
    couple_id: state.couple.id,
    owner_id: ownerId,
    title: $('#eventTitle').value.trim(),
    category: $('#eventCategory').value,
    location: $('#eventLocation').value.trim() || null,
    all_day: $('#eventAllDay').checked,
    starts_at: new Date($('#eventStart').value).toISOString(),
    ends_at: new Date($('#eventEnd').value).toISOString(),
    repeat_rule: $('#eventRepeat').value,
    reminder_minutes: $('#eventReminder').value === '' ? null : Number($('#eventReminder').value),
    memo: $('#eventMemo').value.trim() || null,
  };
  if (new Date(payload.ends_at) < new Date(payload.starts_at)) {
    toast('結束時間唔可以早過開始時間'); return;
  }
  const sb = state.supabase;
  const { error } = state.editingEventId
    ? await sb.from('events').update(payload).eq('id', state.editingEventId)
    : await sb.from('events').insert({ ...payload, created_by: state.user.id });
  if (error) { toast(`儲存失敗：${error.message}`); return; }
  $('#eventDialog').close();
  notifyPartner('日曆更新', `${state.me.username} ${state.editingEventId ? '改咗' : '加咗'}活動「${payload.title}」`, null, 'calendar');
  toast('活動儲存好啦');
  await loadAll();
});

$('#eventDelete').addEventListener('click', async () => {
  if (!state.editingEventId || !confirm('真係刪除呢個活動？')) return;
  const ev = state.events.find((e) => e.id === state.editingEventId);
  const { error } = await state.supabase.from('events').delete().eq('id', state.editingEventId);
  if (error) { toast(`刪除失敗：${error.message}`); return; }
  $('#eventDialog').close();
  if (ev) notifyPartner('日曆更新', `${state.me.username} 刪咗活動「${ev.title}」`, null, 'calendar');
  await loadAll();
});

/* ---------- 家務 ---------- */
let choresSig = null;
function renderChores() {
  const sig = JSON.stringify([state.chores, state.payments,
    $('#recordDate')?.value || hkToday(), state.me?.username, state.partner?.username]);
  if (sig === choresSig) return;
  choresSig = sig;
  const earned = (id) => state.chores
    .filter((c) => c.status === 'confirmed' && c.completed_by === id)
    .reduce((sum, c) => sum + c.points, 0);
  const paidBy = (id) => state.payments
    .filter((p) => p.from_user === id && p.status === 'confirmed')
    .reduce((sum, p) => sum + Number(p.amount), 0);
  const meEarned = earned(state.user.id), partnerEarned = earned(state.partner.id);
  // 淨額：正數 = 對方欠我；找數會扣減。
  const net = (meEarned - partnerEarned) - (paidBy(state.partner.id) - paidBy(state.user.id));
  $('#moneySummary').innerHTML = `
    <div class="points-row">
      <div><strong>${escapeHtml(state.me.username)}</strong><br>賺到 HK$${meEarned}<br>已找數 HK$${paidBy(state.user.id)}</div>
      <div><strong>${escapeHtml(state.partner.username)}</strong><br>賺到 HK$${partnerEarned}<br>已找數 HK$${paidBy(state.partner.id)}</div>
    </div>
    <p class="hint">${net === 0 ? '而家冇人欠邊個，數目清晒 ✅'
      : net > 0 ? `${escapeHtml(state.partner.username)} 仲欠你 HK$${net}（未找數）`
      : `你仲欠 ${escapeHtml(state.partner.username)} HK$${-net}（未找數）`}</p>`;
  const recordDateInput = $('#recordDate');
  if (recordDateInput && !recordDateInput.value) recordDateInput.value = hkToday();
  const recordDate = recordDateInput?.value || hkToday();
  const paymentsShown = state.payments.filter((p) =>
    dateValue(new Date(p.created_at)) === recordDate
    || (p.status === 'pending' && p.to_user === state.user.id));
  $('#paymentList').innerHTML = paymentsShown.length
    ? paymentsShown.map((p) => `<li class="${p.status === 'pending' ? 'pink' : ''}">
        ${escapeHtml(nameOf(p.from_user))} 過咗 HK$${p.amount} 俾 ${escapeHtml(nameOf(p.to_user))}
        <div class="meta">${formatDateHK(new Date(p.created_at))}${p.note ? ` · ${escapeHtml(p.note)}` : ''}
        · ${p.status === 'confirmed' ? '對方已確認收到 ✅' : '等對方確認收到，未入賬'}</div>
        ${p.status === 'pending' && p.to_user === state.user.id
          ? `<div class="item-actions"><button class="btn btn-primary btn-small" data-confirm-payment="${p.id}" type="button">我收到錢啦，確認</button></div>` : ''}
      </li>`).join('')
    : '<li class="empty">呢日冇找數記錄</li>';
  const proposed = state.chores.filter((c) => c.status === 'proposed');
  const openAll = state.chores.filter((c) => c.status === 'open');
  const seenOpen = new Set();
  const open = openAll.filter((c) => c.repeat || !openAll.some((r) => r.repeat && r.title === c.title))
    .filter((c) => {
      const key = `${c.title}|${c.repeat || ''}|${c.points}`;
      if (seenOpen.has(key)) return false;
      seenOpen.add(key); return true;
    });
  const pending = state.chores.filter((c) => c.status === 'pending');
  const waitingMe = pending.filter((c) => c.completed_by !== state.user.id).length
    + proposed.filter((c) => c.created_by !== state.user.id).length
    + state.payments.filter((p) => p.status === 'pending' && p.to_user === state.user.id).length;
  const badge = $('#choreBadge');
  badge.hidden = waitingMe === 0;
  badge.textContent = waitingMe;

  $('#choreProposedList').innerHTML = proposed.length ? proposed.map((c) => `<li class="pink">
      <strong>${escapeHtml(c.title)}</strong> · HK$${c.points}
      <div class="meta">${escapeHtml(nameOf(c.created_by))} 發佈 ${c.due_at ? ` · 限期 ${formatDateTimeHK(c.due_at)}` : ''}${c.repeat ? ` · ${repeatLabel(c.repeat)}` : ''}</div>
      ${c.created_by === state.user.id
        ? `<div class="meta">等對方確認呢個任務合理</div>
           <div class="item-actions"><button class="btn btn-danger btn-small" data-delete-proposal="${c.id}" type="button">刪除任務</button></div>`
        : `<div class="item-actions">
            <button class="btn btn-primary btn-small" data-approve-chore="${c.id}" type="button">合理，確認任務</button>
            <button class="btn btn-ghost btn-small" data-reject-proposal="${c.id}" type="button">唔合理，取消</button></div>
           <div class="form-row">
             <label>金額（HK$）<input type="number" min="1" max="1000" value="${c.points}" data-counter-points="${c.id}"></label>
             <label>重複頻率<select data-counter-repeat="${c.id}">
               <option value=""${!c.repeat ? ' selected' : ''}>唔重複（一次過）</option>
               <option value="daily"${c.repeat === 'daily' ? ' selected' : ''}>每日</option>
               <option value="weekly"${c.repeat === 'weekly' ? ' selected' : ''}>每星期</option>
               <option value="monthly"${c.repeat === 'monthly' ? ' selected' : ''}>每月</option>
               <option value="custom"${/^every:/.test(c.repeat || '') ? ' selected' : ''}>自訂（每幾多日一次）</option>
             </select></label>
             <label>每幾多日<input type="number" min="1" max="365" value="${/^every:(\d+)$/.test(c.repeat || '') ? c.repeat.slice(6) : 3}" data-counter-days="${c.id}"></label>
           </div>
           <div class="item-actions"><button class="btn btn-pink btn-small" data-counter-chore="${c.id}" type="button">調整後俾對方確認</button></div>`}
    </li>`).join('') : '<li class="empty">冇等確認嘅新任務</li>';

  const doneTodayTitles = new Set(state.chores
    .filter((c) => ['pending', 'confirmed'].includes(c.status) && c.completed_at
      && dateValue(new Date(c.completed_at)) === hkToday())
    .map((c) => c.title));
  $('#choreOpenList').innerHTML = open.length ? open.map((c) => `<li>
      <strong>${escapeHtml(c.title)}</strong> · HK$${c.points}
      <div class="meta">${escapeHtml(nameOf(c.created_by))} 發佈${c.due_at ? ` ${c.due_at ? ` · 限期 ${formatDateTimeHK(c.due_at)}` : ''}` : ''}</div>
      <div class="item-actions">
        ${c.repeat && c.due_at
          ? `<label class="done-date">做嘅日期 <select data-done-date="${c.id}">${scheduledDates(c).map((d, i, arr) => `<option value="${dateValue(d)}"${i === arr.length - 1 ? ' selected' : ''}>${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}${dateValue(d) < hkToday() ? '（未做）' : ''}</option>`).join('')}</select></label>`
          : `<label class="done-date">做嘅日期 <input type="date" data-done-date="${c.id}" max="${hkToday()}"></label>`}
        ${doneTodayTitles.has(c.title) ? '<span class="meta">今日已經做咗 ✅</span>' : ''}
        <button class="btn btn-primary btn-small" data-complete-chore="${c.id}" type="button">我做完啦</button></div>
    </li>`).join('') : '<li class="empty">冇等緊做嘅任務</li>';

  $('#chorePendingList').innerHTML = pending.length ? pending.map((c) => {
    const mine = c.completed_by === state.user.id;
    return `<li class="pink"><strong>${escapeHtml(c.title)}</strong> · HK$${c.points}
      <div class="meta">${escapeHtml(nameOf(c.completed_by))} 話 ${c.completed_at ? formatDateHK(new Date(c.completed_at)) : ''} 做完，等對方確認</div>
      ${mine ? '<div class="meta">等緊對方確認入賬</div>' : `<div class="item-actions">
        <button class="btn btn-primary btn-small" data-confirm-chore="${c.id}" type="button">確認完成，入賬</button>
        <button class="btn btn-ghost btn-small" data-reject-chore="${c.id}" type="button">未做得好，退回</button></div>`}
    </li>`;
  }).join('') : '<li class="empty">冇等確認嘅任務</li>';

  const done = state.chores.filter((c) => c.status === 'confirmed' && c.completed_at
      && dateValue(new Date(c.completed_at)) === recordDate)
    .sort((a, b) => new Date(b.confirmed_at || b.completed_at) - new Date(a.confirmed_at || a.completed_at));
  $('#choreDoneList').innerHTML = done.length ? done.map((c) => `<li>
      <strong>${escapeHtml(c.title)}</strong> · HK$${c.points}
      <div class="meta">${escapeHtml(nameOf(c.completed_by))} ${c.completed_at ? formatDateHK(new Date(c.completed_at)) : ''} 做完</div>
      ${c.completed_by === state.user.id
        ? `<div class="item-actions"><button class="btn btn-ghost btn-small" data-undo-chore="${c.id}" type="button">撳錯咗，取消完成</button></div>` : ''}
    </li>`).join('') : '<li class="empty">呢日冇完成記錄</li>';

  $$('[data-confirm-payment]').forEach((b) => b.addEventListener('click', async () => {
    const { error } = await state.supabase.from('payments')
      .update({ status: 'confirmed', confirmed_at: new Date().toISOString() })
      .eq('id', b.dataset.confirmPayment);
    if (error) { toast(error.message); return; }
    notifyPartner('找數確認', `${state.me.username} 確認收到錢，條數更新咗`, null, 'chores');
    await loadAll();
  }));
  $$('[data-approve-chore]').forEach((b) => b.addEventListener('click', async () => {
    const c = state.chores.find((x) => x.id === b.dataset.approveChore);
    const { error } = await state.supabase.from('chores').update({ status: 'open' }).eq('id', c.id);
    if (error) { toast(error.message); return; }
    notifyPartner('任務已確認', `${state.me.username} 確認「${c.title}」合理，邊個做咗先都得`, null, 'chores');
    await loadAll();
  }));
  $$('[data-delete-proposal]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('刪除呢個任務？')) return;
    const { error } = await state.supabase.from('chores').delete().eq('id', b.dataset.deleteProposal);
    if (error) { toast(error.message); return; }
    toast('任務已刪除');
    await loadAll();
  }));
  $$('[data-reject-proposal]').forEach((b) => b.addEventListener('click', async () => {
    const c = state.chores.find((x) => x.id === b.dataset.rejectProposal);
    if (!confirm('取消呢個任務？')) return;
    const { error } = await state.supabase.from('chores').delete().eq('id', c.id);
    if (error) { toast(error.message); return; }
    notifyPartner('任務取消', `${state.me.username} 覺得「${c.title}」唔合理，取消咗`, null, 'chores');
    await loadAll();
  }));
  $$('[data-undo-chore]').forEach((b) => b.addEventListener('click', async () => {
    const c = state.chores.find((x) => x.id === b.dataset.undoChore);
    if (!c || c.completed_by !== state.user.id) return;
    if (!confirm(`取消「${c.title}」嘅完成記錄？HK$${c.points} 會扣返，任務會返去等緊做。`)) return;
    const { error } = await state.supabase.from('chores').delete()
      .eq('id', c.id).eq('completed_by', state.user.id).eq('status', 'confirmed');
    if (error) { toast(error.message); return; }
    const openSame = state.chores.find((x) => x.id !== c.id && x.title === c.title && x.status === 'open');
    if (openSame) {
      await state.supabase.from('chores').update({ due_at: c.due_at }).eq('id', openSame.id);
    } else {
      await state.supabase.from('chores').insert({
        couple_id: state.couple.id, title: c.title, points: c.points,
        due_at: c.due_at, repeat: c.repeat, status: 'open', created_by: c.created_by,
      });
    }
    notifyPartner('取消完成', `${state.me.username} 取消咗「${c.title}」嘅完成記錄，HK$${c.points} 扣返`, null, 'chores');
    toast('取消好啦，任務返去等緊做');
    await loadAll();
  }));
  $$('[data-counter-chore]').forEach((b) => b.addEventListener('click', async () => {
    const c = state.chores.find((x) => x.id === b.dataset.counterChore);
    const points = Number(document.querySelector(`[data-counter-points="${c.id}"]`)?.value);
    const repeatSel = document.querySelector(`[data-counter-repeat="${c.id}"]`)?.value;
    const days = Number(document.querySelector(`[data-counter-days="${c.id}"]`)?.value) || 3;
    if (!(points >= 1)) { toast('金額要最少 HK$1'); return; }
    const repeat = repeatSel === 'custom'
      ? `every:${Math.max(1, Math.min(365, days))}` : (repeatSel || null);
    const { error } = await state.supabase.from('chores')
      .update({ points, repeat, created_by: state.user.id, status: 'proposed' })
      .eq('id', c.id).eq('status', 'proposed');
    if (error) { toast(error.message); return; }
    notifyPartner('任務調整等確認',
      `${state.me.username} 調整咗「${c.title}」：HK$${points}${repeat ? `，${repeatLabel(repeat)}` : '，唔重複'}，等你確認`,
      null, 'chores');
    toast('調整好啦，等對方確認');
    await loadAll();
  }));
  $$('input[data-done-date]').forEach((input) => { if (!input.value) input.value = hkToday(); });
  $$('[data-complete-chore]').forEach((b) => b.addEventListener('click', () => completeChore(b.dataset.completeChore)));
  $$('[data-confirm-chore]').forEach((b) => b.addEventListener('click', () => confirmChore(b.dataset.confirmChore, true)));
  $$('[data-reject-chore]').forEach((b) => b.addEventListener('click', () => confirmChore(b.dataset.rejectChore, false)));
}

$('#paymentForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { error } = await state.supabase.from('payments').insert({
    couple_id: state.couple.id, from_user: state.user.id, to_user: state.partner.id,
    amount: Number($('#paymentAmount').value),
    note: $('#paymentNote').value.trim() || null,
  });
  if (error) { toast(`記錄唔到：${error.message}`); return; }
  e.target.reset();
  notifyPartner('找數等確認', `${state.me.username} 話過咗錢俾你，等你確認收到`, null, 'chores');
  await loadAll();
});

$('#choreForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const due = $('#choreDue').value;
  const title = $('#choreTitle').value.trim();
  const { error } = await state.supabase.from('chores').insert({
    couple_id: state.couple.id, title,
    points: Number($('#chorePoints').value),
    due_at: due ? new Date(due).toISOString() : null,
    repeat: $('#choreRepeat').value === 'custom'
      ? `every:${Math.max(1, Math.min(365, Number($('#choreRepeatDays').value) || 1))}`
      : ($('#choreRepeat').value || null),
    status: 'proposed', created_by: state.user.id,
  });
  if (error) { toast(`發佈失敗：${error.message}`); return; }
  e.target.reset(); $('#chorePoints').value = 20; $('#choreRepeatDaysWrap').hidden = true;
  notifyPartner('新任務等確認', `${state.me.username} 發佈「${title}」，等你確認合唔合理`, null, 'chores');
  await loadAll();
});

function repeatLabel(repeat) {
  const m = /^every:(\d+)$/.exec(repeat || '');
  if (m) return `每 ${m[1]} 日重複`;
  return { daily: '每日重複', weekly: '每星期重複', monthly: '每月重複' }[repeat] || '';
}

$('#recordDate')?.addEventListener('change', () => renderChores());
$('#choreRepeat').addEventListener('change', (e) => {
  $('#choreRepeatDaysWrap').hidden = e.target.value !== 'custom';
});

function hkToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Hong_Kong' });
}
async function completeChore(id) {
  const chore = state.chores.find((c) => c.id === id);
  const dateInput = document.querySelector(`[data-done-date="${id}"]`);
  const doneDate = dateInput?.value || hkToday();
  if (doneDate > hkToday()) { toast('做嘅日期唔可以係未來'); return; }
  const doneSameDay = state.chores.some((c) => c.id !== id && c.title === chore.title
    && ['pending', 'confirmed'].includes(c.status) && c.completed_at
    && dateValue(new Date(c.completed_at)) === doneDate);
  if (doneSameDay) { toast(`「${chore.title}」${doneDate} 已經做咗，唔使重複`); return; }
  const { error } = await state.supabase.from('chores').update({
    status: 'confirmed', completed_by: state.user.id, confirmed_by: null,
    confirmed_at: new Date().toISOString(),
    completed_at: new Date(`${doneDate}T12:00:00+08:00`).toISOString(),
  }).eq('id', id).eq('status', 'open');
  if (error) { toast(error.message); return; }
  if (chore.repeat) {
    let nextDue = null;
    if (chore.due_at) {
      const base = new Date(`${doneDate}T12:00:00+08:00`);
      const dueTime = new Date(chore.due_at);
      base.setHours(dueTime.getHours(), dueTime.getMinutes(), 0, 0);
      nextDue = advanceRepeat(base, chore.repeat).toISOString();
    }
    const { error: nextError } = await state.supabase.from('chores').insert({
      couple_id: state.couple.id, title: chore.title, points: chore.points,
      due_at: nextDue, repeat: chore.repeat, status: 'open', created_by: chore.created_by,
    });
    if (nextError) toast(`下一輪開唔到，下次開 app 會自動補返：${nextError.message}`);
  }
  notifyPartner('家族任務完成', `${state.me.username} 做完「${chore.title}」（${doneDate} 做），+HK$${chore.points} 入賬`, null, 'chores');
  toast(`做完啦，+HK$${chore.points} 入賬`);
  await loadAll();
}

async function confirmChore(id, ok) {
  const chore = state.chores.find((c) => c.id === id);
  const patch = ok
    ? { status: 'confirmed', confirmed_by: state.user.id, confirmed_at: new Date().toISOString() }
    : { status: 'open', completed_by: null, completed_at: null };
  /* 只准由 pending 轉走：連撳兩下確認都只會入賬同開下一輪一次。 */
  const { data: updated, error } = await state.supabase.from('chores')
    .update(patch).eq('id', id).eq('status', 'pending').select('id');
  if (error) { toast(error.message); return; }
  if (!updated?.length) { await loadAll(); return; }
  if (ok && chore.repeat) {
    let nextDue = null;
    if (chore.due_at) {
      const base = new Date(chore.completed_at || chore.due_at);
      const dueTime = new Date(chore.due_at);
      base.setHours(dueTime.getHours(), dueTime.getMinutes(), 0, 0);
      nextDue = advanceRepeat(base, chore.repeat).toISOString();
    }
    const { error: nextError } = await state.supabase.from('chores').insert({
      couple_id: state.couple.id, title: chore.title, points: chore.points,
      due_at: nextDue, repeat: chore.repeat, status: 'open', created_by: chore.created_by,
    });
    if (nextError) toast(`下一輪開唔到，下次開 app 會自動補返：${nextError.message}`);
  }
  notifyPartner(ok ? '金額入賬' : '任務退回',
    ok ? `「${chore.title}」確認完成，${nameOf(chore.completed_by)} +HK$${chore.points}` : `「${chore.title}」俾退回，要再做過`, null, 'chores');
  await loadAll();
}


/* ---------- 設定 ---------- */
async function renderSettings() {
  $('#accountInfo').textContent = `登入緊：${state.user?.email || ''}（${state.me?.username || ''}）`;
  $('#myUsername').value = state.me?.username || '';
  $('#partnerName').textContent = state.partner?.username || '未加入';
  $('#partnerAvatar').src = await avatarUrl(state.partner);
  updateNotifyStatus();
}

$('#profileForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const patch = { username: $('#myUsername').value.trim() };
    const file = $('#myAvatarInput').files[0];
    if (file) {
      const blob = await resizeImage(file, 512, 0.85);
      const path = `${state.couple.id}/${state.user.id}/avatar-${Date.now()}.jpg`;
      const { error } = await state.supabase.storage.from('avatars')
        .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
      if (error) throw error;
      patch.avatar_path = path;
    }
    // RLS 只容許改自己嗰行；對方名同相改唔到。
    const { error } = await state.supabase.from('profiles').update(patch).eq('id', state.user.id);
    if (error) throw error;
    $('#myAvatarInput').value = '';
    toast('儲存好啦');
    await loadAll();
  } catch (err) { toast(`儲存失敗：${err.message}`); }
});

$('#backgroundForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const patch = { background_overlay: Number($('#backgroundOverlay').value) / 100 };
    const file = $('#backgroundInput').files[0];
    if (file) {
      const blob = await resizeImage(file, 1600, 0.85);
      const path = `${state.couple.id}/background-${Date.now()}.jpg`;
      const { error } = await state.supabase.storage.from('backgrounds')
        .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
      if (error) throw error;
      patch.background_path = path;
    }
    const { error } = await state.supabase.from('couples').update(patch).eq('id', state.couple.id);
    if (error) throw error;
    $('#backgroundInput').value = '';
    toast('背景更新好啦，雙方都見到');
    await loadAll();
  } catch (err) { toast(`儲存失敗：${err.message}`); }
});

$('#backgroundRemove').addEventListener('click', async () => {
  const { error } = await state.supabase.from('couples')
    .update({ background_path: null }).eq('id', state.couple.id);
  if (error) { toast(error.message); return; }
  await loadAll();
});

/* ---------- 匯出備份 ---------- */
$('#exportBtn').addEventListener('click', async () => {
  const status = $('#exportStatus');
  status.textContent = '匯出緊…';
  try {
    const sb = state.supabase; const cid = state.couple.id;
    const fetchAll = async (table) => {
      const rows = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from(table).select('*')
          .eq('couple_id', cid).order('created_at').range(from, from + 999);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 1000) break;
      }
      return rows;
    };
    const [messages, events, chores, rewards, redemptions] = await Promise.all(
      ['messages', 'events', 'chores', 'rewards', 'redemptions'].map(fetchAll));
    // 找數同自製 sticker 係後加嘅表：有就一齊備份，未加表就跳過，唔好令成個匯出失敗。
    const fetchOptional = async (table) => { try { return await fetchAll(table); } catch { return []; } };
    const [payments, customStickers] = await Promise.all(
      ['payments', 'custom_stickers'].map(fetchOptional));
    const backup = {
      app: 'Our Journey', exported_at: new Date().toISOString(),
      profiles: state.profiles.map(({ id, username, slot }) => ({ id, username, slot })),
      messages, events, chores, rewards, redemptions, payments,
      custom_stickers: customStickers,
    };
    const name = `our-journey-backup-${new Date().toISOString().slice(0, 10)}.txt`;
    const file = new File([JSON.stringify(backup, null, 2)], name, { type: 'text/plain' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Our Journey 備份' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    status.textContent = `備份完成：${messages.length} 條訊息、${events.length} 個活動。`;
  } catch (err) {
    status.textContent = err.name === 'AbortError' ? '已取消匯出。' : `匯出失敗：${err.message}`;
  }
});

/* 易讀版對話紀錄：用戶名 + 日期時間 + 內容，喺 Drive 直接睇得明。 */
$('#exportChatBtn').addEventListener('click', async () => {
  const status = $('#exportStatus');
  status.textContent = '匯出緊對話紀錄…';
  try {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await state.supabase.from('messages').select('*')
        .eq('couple_id', state.couple.id).order('created_at').range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    const fmt = new Intl.DateTimeFormat('zh-HK', {
      timeZone: 'Asia/Hong_Kong', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
    const lines = ['Our Journey 對話紀錄', '小謙與小亂嘅秘密空間', ''];
    let lastDay = '';
    for (const m of rows) {
      const when = fmt.format(new Date(m.created_at));
      const day = when.slice(0, 10);
      if (day !== lastDay) { lines.push('', `—— ${day} ——`, ''); lastDay = day; }
      const content = m.kind === 'text' ? m.body
        : m.kind === 'sticker'
          ? `[sticker：${STICKERS.find((x) => x.id === m.sticker_id)?.label || m.sticker_id}]`
          : '[相片]';
      lines.push(`${nameOf(m.sender_id)}（${when.slice(11)}）：${content}`);
    }
    const name = `our-journey-chat-${new Date().toISOString().slice(0, 10)}.txt`;
    const file = new File([lines.join('\n')], name, { type: 'text/plain' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Our Journey 對話紀錄' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    status.textContent = `對話紀錄匯出完成：共 ${rows.length} 條。`;
  } catch (err) {
    status.textContent = err.name === 'AbortError' ? '已取消匯出。' : `匯出失敗：${err.message}`;
  }
});

$('#logoutBtn').addEventListener('click', async () => {
  await state.supabase.auth.signOut();
  location.reload();
});

/* ---------- Push 通知 ---------- */
function updateNotifyStatus() {
  const el = $('#notifyStatus');
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    el.textContent = '呢個瀏覽器唔支援 push；iPhone 請加到主畫面再由圖示開啟（iOS 16.4+）。';
    return;
  }
  el.textContent = Notification.permission === 'granted'
    ? '通知已開啟。（v135）' : '通知未開啟，撳上面個掣開啟。（v135）';
}

$('#notifyBtn').addEventListener('click', async () => {
  try {
    if (!cfg.vapidPublicKey || cfg.vapidPublicKey.includes('YOUR-')) {
      toast('未設定 VAPID public key，睇 README'); return;
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') { toast('你未允許通知'); updateNotifyStatus(); return; }
    const registration = await navigator.serviceWorker.ready;
    // 強制換新 subscription：舊 endpoint 可能綁住已刪除嘅主畫面 app，
    // Apple 收咗 push 都送唔到而家呢個 app。
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      await state.supabase.from('push_subscriptions')
        .delete().eq('endpoint', existing.endpoint);
      await existing.unsubscribe();
    }
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey),
    });
    const json = subscription.toJSON();
    const { error } = await state.supabase.from('push_subscriptions').upsert({
      user_id: state.user.id, couple_id: state.couple.id, endpoint: json.endpoint,
      p256dh: json.keys.p256dh, auth: json.keys.auth, user_agent: navigator.userAgent,
    }, { onConflict: 'endpoint' });
    if (error) throw error;
    toast('通知開啟好啦');
    updateNotifyStatus();
  } catch (err) { toast(`開啟通知失敗：${err.message}`); }
});

// 每次開 app 靜靜地確認 push subscription 仲有效，過期就即刻補返，
// 唔使等到收唔到通知先知。
async function refreshPushSubscription() {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (!cfg.vapidPublicKey || cfg.vapidPublicKey.includes('YOUR-')) return;
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey),
      });
    }
    const json = subscription.toJSON();
    await state.supabase.from('push_subscriptions').upsert({
      user_id: state.user.id, couple_id: state.couple.id, endpoint: json.endpoint,
      p256dh: json.keys.p256dh, auth: json.keys.auth, user_agent: navigator.userAgent,
    }, { onConflict: 'endpoint' });
  } catch { /* 下次開 app 再試 */ }
}

/* ---------- 登入 ---------- */
function authMessage(msg) { $('#authMsg').textContent = msg; }

async function enterApp(session) {
  state.user = session.user;
  // 之前登入過就記住 couple，唔使每次開 app 都等 claim_profile 嗰一轉。
  try {
    const cached = JSON.parse(localStorage.getItem('oj-couple') || 'null');
    if (cached?.userId === session.user.id && cached?.coupleId) {
      state.couple = { id: cached.coupleId };
      $('#authView').hidden = true;
      $('#appView').hidden = false; document.querySelector('.tab-bar').hidden = false;
      await loadAll();
      refreshPushSubscription();
      subscribeRealtime();
      if (!userChoseTab) switchTab(tabFromUrl()); clearTabParam();
      return;
    }
  } catch { /* 用返正常流程 */ }
  const { data: profile, error } = await state.supabase.rpc('claim_profile');
  if (error) {
    authMessage(`呢個電郵未獲授權入呢個秘密空間（${error.message}）。請確認 allowed_emails 已加入你嘅電郵。`);
    await state.supabase.auth.signOut();
    return;
  }
  state.couple = { id: profile.couple_id };
  try {
    localStorage.setItem('oj-couple',
      JSON.stringify({ userId: session.user.id, coupleId: profile.couple_id }));
  } catch { /* 私隱模式 */ }
  $('#authView').hidden = true;
  $('#appView').hidden = false; document.querySelector('.tab-bar').hidden=false;
  await loadAll();
  refreshPushSubscription();
  subscribeRealtime();
  if (!userChoseTab) switchTab(tabFromUrl()); clearTabParam();
}

function wireAuth() {
  $('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    authMessage('登入緊…');
    try {
      const { data, error } = await state.supabase.auth.signInWithPassword({
        email: $('#authEmail').value.trim(), password: $('#authPassword').value,
      });
      if (error) { authMessage(error.message); return; }
      authMessage('登入成功，載入緊…');
      await enterApp(data.session);
    } catch (err) { authMessage(`登入出錯：${err.message}`); }
  });
  $('#signUpBtn').addEventListener('click', async () => {
    const password = $('#authPassword').value;
    if (password.length < 8) { authMessage('密碼最少 8 個字，或者用 magic link。'); return; }
    const { data, error } = await state.supabase.auth.signUp({
      email: $('#authEmail').value.trim(), password,
    });
    if (error) { authMessage(error.message); return; }
    if (data.session) await enterApp(data.session);
    else authMessage('帳戶建立好啦，去電郵撳確認連結，再返嚟登入。');
  });
  $('#forgotPasswordBtn').addEventListener('click', async () => {
    const email = $('#authEmail').value.trim();
    if (!email) { authMessage('填咗電郵先。'); return; }
    const { error } = await state.supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + '?reset=1' });
    authMessage(error ? error.message : '重設密碼電郵已寄出，去電郵撳連結，返嚟設定新密碼。');
  });
  $('#magicLinkBtn').addEventListener('click', async () => {
    const email = $('#authEmail').value.trim();
    if (!email) { authMessage('填咗電郵先。'); return; }
    const { error } = await state.supabase.auth.signInWithOtp({
      email, options: { emailRedirectTo: location.href },
    });
    authMessage(error ? error.message : 'Magic link 已寄出，去電郵撳連結登入。');
  });
}


/* ---------- 啟動 ---------- */
async function boot() {
if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  // 之前登入過就即刻入 app 畫面，唔好停喺登入頁等網絡確認。
  let optimistic = false;
  try { optimistic = Boolean(JSON.parse(localStorage.getItem('oj-couple') || 'null')?.coupleId); } catch { /* ignore */ }
  $('#authView').hidden = optimistic;
  $('#appView').hidden = !optimistic;
  document.querySelector('.tab-bar').hidden = !optimistic;
  if (isPasswordRecovery()) {
    $('#resetPasswordBtn').hidden = false;
    authMessage('喺上面密碼欄填新密碼，再撳「設定新密碼」。');
  }
  if (!configured) {
    $('#setupNotice').hidden = false;
    $$('#authForm button').forEach((b) => { b.disabled = true; });
    return;
  }
  try {
    state.supabase = await initSupabase();
  } catch {
    authMessage('載入唔到 Supabase 程式庫，檢查網絡再試。');
    return;
  }
  wireAuth();
  const isRecovery = isPasswordRecovery();
  state.supabase.auth.onAuthStateChange(async (event, session) => {
    if (event === 'PASSWORD_RECOVERY') {
      $('#resetPasswordBtn').hidden = false;
      authMessage('喺上面密碼欄填新密碼，再撳「設定新密碼」。');
      return;
    }
    if (event === 'SIGNED_IN' && session && !state.user && !isRecovery) await enterApp(session);
  });
  $('#resetPasswordBtn').addEventListener('click', async () => {
    const password = $('#authPassword').value;
    if (password.length < 8) { authMessage('新密碼最少 8 個字。'); return; }
    const { data, error } = await state.supabase.auth.updateUser({ password });
    if (error) { authMessage(error.message); return; }
    $('#resetPasswordBtn').hidden = true;
    try { sessionStorage.removeItem('oj-password-recovery'); } catch { /* 私隱模式 */ }
    history.replaceState(null, '', location.pathname);
    const { data: sessionData } = await state.supabase.auth.getSession();
    if (sessionData.session) await enterApp(sessionData.session);
    else authMessage('新密碼設定好啦，而家用新密碼登入。');
  });
  const { data } = await state.supabase.auth.getSession();
  if (data.session && !isRecovery) await enterApp(data.session); // 自動登入
  if (isRecovery && data.session) {
    $('#resetPasswordBtn').hidden = false;
    authMessage('喺上面密碼欄填新密碼，再撳「設定新密碼」。');
  } else if (isRecovery && !data.session) {
    // 連結可能已過期或用過：唔好留低個掣誤導，叫用戶重新寄一封。
    try { sessionStorage.removeItem('oj-password-recovery'); } catch { /* 私隱模式 */ }
    $('#resetPasswordBtn').hidden = true;
    authMessage('呢條重設連結可能已過期或用過，請重新寄一封 recover email 再撳新連結。');
  }
}

/* ---------- 自製 sticker 編輯器：去背景 / 畫畫 / caption ---------- */
let stickerFile = null;
let stickerDrawing = false;
let stickerDrawMode = false;
let drawEraser = false;

function drawStickerImage(img) {
  const canvas = $('#stickerCanvas');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  const scale = Math.min(512 / img.width, 512 / img.height);
  const w = img.width * scale, h = img.height * scale;
  ctx.drawImage(img, (512 - w) / 2, (512 - h) / 2, w, h);
}

let bgRemovalModule = null;
function preloadBgRemoval() {
  if (!bgRemovalModule) {
    bgRemovalModule = import(
      'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm')
      .then(async (m) => { try { await m.preload({ model: 'medium' }); } catch { /* 預載失敗唔緊要 */ } return m; })
      .catch(() => null);
  }
  return bgRemovalModule;
}

async function openStickerEditor(file) {
  stickerFile = file;
  preloadBgRemoval();
  stickerDrawMode = false;
  $('#stickerCaption').value = '';
  captionState.x = 0.5; captionState.y = 0.86; captionState.size = 44; captionState.angle = 0;
  syncCaptionOverlay();
  $('#stickerEditorStatus').textContent = '';
  const img = await createImageBitmap(file);
  drawStickerImage(img);
  $('#stickerEditor').showModal();
}

$('#stickerBgBtn').addEventListener('click', async () => {
  const status = $('#stickerEditorStatus');
  status.textContent = '去背景中…第一次用要下載模型，可能要等一陣。';
  try {
    let mod = await preloadBgRemoval();
    if (!mod) {
      bgRemovalModule = null;
      mod = await import('https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm');
    }
    const input = await resizeImage(stickerFile, 1024, 0.92);
    const blob = await mod.removeBackground(input, {
      model: 'medium',
      progress: (key, current, total) => {
        if (total) status.textContent = `去背景中…${Math.round(current / total * 100)}%`;
      },
    });
    const img = await createImageBitmap(blob);
    drawStickerImage(img);
    status.textContent = '背景去好啦，可以再畫畫或者加 caption。';
  } catch (err) {
    status.textContent = `去唔到背景（${err.message}），可以用返原圖。`;
  }
});

$('#stickerDrawBtn').addEventListener('click', () => {
  stickerDrawMode = !stickerDrawMode;
  if (stickerDrawMode) drawEraser = false;
  $('#stickerEditorStatus').textContent = stickerDrawMode ? '畫畫模式：用手指喺圖上面畫。' : '';
});

$('#stickerTrimBtn').addEventListener('click', () => {
  stickerDrawMode = true;
  drawEraser = true;
  $('#stickerEditorStatus').textContent =
    '修邊模式：用手指捽走唔想要嘅位，粗幼可以調。捽錯咗就再撳一次自動去背景重嚟。';
});

let drawLast = null;
$('#drawEraserBtn').addEventListener('click', () => {
  drawEraser = !drawEraser;
  $('#drawEraserBtn').textContent = drawEraser ? '用返筆' : '擦膠';
});
function canvasPos(e) {
  const rect = e.target.getBoundingClientRect();
  return {
    x: (e.clientX - rect.left) * 512 / rect.width,
    y: (e.clientY - rect.top) * 512 / rect.height,
  };
}
$('#stickerCanvas').addEventListener('pointerdown', (e) => {
  if (!stickerDrawMode) return;
  stickerDrawing = true;
  drawLast = canvasPos(e);
  e.target.setPointerCapture(e.pointerId);
});
$('#stickerCanvas').addEventListener('pointermove', (e) => {
  if (!stickerDrawMode || !stickerDrawing) return;
  const pos = canvasPos(e);
  const ctx = e.target.getContext('2d');
  ctx.strokeStyle = $('#drawColor').value;
  ctx.lineWidth = Number($('#drawSize').value);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalCompositeOperation = drawEraser ? 'destination-out' : 'source-over';
  ctx.beginPath();
  ctx.moveTo(drawLast.x, drawLast.y);
  ctx.lineTo(pos.x, pos.y);
  ctx.stroke();
  ctx.globalCompositeOperation = 'source-over';
  drawLast = pos;
});
$('#stickerCanvas').addEventListener('pointerup', () => {
  stickerDrawing = false; drawLast = null;
});

$('#stickerCancelBtn').addEventListener('click', () => $('#stickerEditor').close());

const captionState = { x: 0.5, y: 0.86, size: 44, angle: 0 };
function syncCaptionOverlay() {
  const overlay = $('#stickerCaptionOverlay');
  const text = $('#stickerCaption').value.trim();
  overlay.hidden = !text;
  overlay.textContent = text;
  const stageW = $('#stickerStage').clientWidth || 360;
  overlay.style.left = `${captionState.x * 100}%`;
  overlay.style.top = `${captionState.y * 100}%`;
  overlay.style.fontSize = `${captionState.size * stageW / 512}px`;
  overlay.style.transform = `translate(-50%,-50%) rotate(${captionState.angle}rad)`;
  overlay.style.color = $('#captionColor').value;
  overlay.style.background = $('#captionBgOn').checked ? $('#captionBg').value : 'transparent';
}
['stickerCaption', 'captionColor', 'captionBg', 'captionBgOn'].forEach((id) =>
  document.getElementById(id).addEventListener('input', syncCaptionOverlay));
$('#captionBigger').addEventListener('click', () => {
  captionState.size = Math.min(120, captionState.size + 8); syncCaptionOverlay();
});
$('#captionSmaller').addEventListener('click', () => {
  captionState.size = Math.max(20, captionState.size - 8); syncCaptionOverlay();
});
(() => {
  const stage = $('#stickerStage');
  const pointers = new Map();
  let pinchStart = null;
  let dragOffset = null;
  const toStage = (e) => {
    const rect = stage.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width,
             y: (e.clientY - rect.top) / rect.height };
  };
  stage.addEventListener('pointerdown', (e) => {
    if ($('#stickerCaptionOverlay').hidden || stickerDrawMode) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stage.setPointerCapture(e.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchStart = { dist: Math.hypot(a.x - b.x, a.y - b.y), size: captionState.size,
        angle: Math.atan2(b.y - a.y, b.x - a.x), captionAngle: captionState.angle };
      dragOffset = null;
    } else if (pointers.size === 1) {
      const pos = toStage(e);
      dragOffset = { x: captionState.x - pos.x, y: captionState.y - pos.y };
    }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinchStart) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchStart.dist > 0) {
        captionState.size = Math.min(140, Math.max(16,
          pinchStart.size * dist / pinchStart.dist));
        captionState.angle = pinchStart.captionAngle
          + (Math.atan2(b.y - a.y, b.x - a.x) - pinchStart.angle);
        syncCaptionOverlay();
      }
      return;
    }
    if (pointers.size === 1 && dragOffset) {
      const pos = toStage(e);
      captionState.x = Math.min(0.95, Math.max(0.05, pos.x + dragOffset.x));
      captionState.y = Math.min(0.95, Math.max(0.05, pos.y + dragOffset.y));
      syncCaptionOverlay();
    }
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = null;
    if (pointers.size === 0) dragOffset = null;
    else dragOffset = null; // 放開一隻手指後唔好跳去剩低嗰隻手指位置
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
})();

$('#stickerSaveBtn').addEventListener('click', async () => {
  const status = $('#stickerEditorStatus');
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.drawImage($('#stickerCanvas'), 0, 0);
    const caption = $('#stickerCaption').value.trim();
    if (caption) {
      ctx.font = `bold ${captionState.size}px "Huninn", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const cx = captionState.x * 512, cy = captionState.y * 512;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(captionState.angle);
      if ($('#captionBgOn').checked) {
        const w = ctx.measureText(caption).width + captionState.size * 0.7;
        const h = captionState.size * 1.45;
        ctx.fillStyle = $('#captionBg').value;
        ctx.beginPath();
        ctx.roundRect(-w / 2, -h / 2, w, h, h / 3);
        ctx.fill();
      }
      ctx.fillStyle = $('#captionColor').value;
      ctx.fillText(caption, 0, 0);
      ctx.restore();
    }
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    const path = `${state.couple.id}/custom-stickers/${Date.now()}.png`;
    const { error: upErr } = await state.supabase.storage.from('chat-photos')
      .upload(path, blob, { contentType: 'image/png' });
    if (upErr) throw upErr;
    const row = {
      couple_id: state.couple.id, created_by: state.user.id, path,
      label: caption || '自製',
      pack: $('#stickerPack').value.trim() || null,
    };
    let { error } = await state.supabase.from('custom_stickers').insert(row);
    if (error && /pack/.test(error.message || '')) {
      // pack 欄 SQL 未 Run 都照存到 sticker，之後加欄先分到組
      delete row.pack;
      ({ error } = await state.supabase.from('custom_stickers').insert(row));
    }
    if (error) throw error;
    $('#stickerEditor').close();
    toast('自製 sticker 加好啦');
    await renderStickerPanel();
  } catch (err) { status.textContent = `儲存失敗：${err.message}`; }
});

async function checkPendingTab() {
  try {
    const cache = await caches.open('our-journey-pending');
    const res = await cache.match('./pending-tab');
    if (!res) return;
    const { tab, at } = await res.json();
    await cache.delete('./pending-tab');
    if (tab && Date.now() - at < 120000) {
      switchTab(tab); clearTabParam(); loadAll().catch(() => {});
    }
  } catch { /* ignore */ }
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type === 'open-tab') { switchTab(e.data.tab || 'chat'); clearTabParam(); loadAll().catch(() => {}); }
    if (e.data?.type === 'push-received' && state.user) {
      refreshMessages().catch(() => {});
      setTimeout(() => refreshMessages().catch(() => {}), 1500);
      loadAll().catch(() => {});
    }
  });
}
try {
  new BroadcastChannel('our-journey').addEventListener('message', (e) => {
    if (e.data?.type === 'open-tab') { switchTab(e.data.tab || 'chat'); loadAll().catch(() => {}); }
  });
} catch { /* ignore */ }
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkPendingTab();
});
window.addEventListener('focus', checkPendingTab);
window.addEventListener('pageshow', checkPendingTab);
// iOS 撳通知返前景嗰下，visibilitychange 可能早過 SW 寫低目標分頁；
// 定時兜底檢查，確保跳得去啱嘅分頁。
setInterval(() => { if (!document.hidden && state.user) checkPendingTab(); }, 2000);
checkPendingTab();
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest('.chat-list,.msg-menu')) e.preventDefault();
});
try {
  if (!localStorage.getItem('oj-cache-v108')) {
    localStorage.removeItem('oj-signed'); localStorage.removeItem('oj-bg');
    localStorage.setItem('oj-cache-v108', '1');
  }
} catch { /* ignore */ }
signedCacheLoad();
try {
  const snap = localStorage.getItem('oj-chat-snapshot');
  if (snap) { $('#chatList').innerHTML = snap; lastChatHtml = snap; scrollChatToBottom(); }
} catch { /* ignore */ }
boot();
