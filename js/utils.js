// 純函數工具：唔依賴 DOM，方便用 Node 測試。
export const MET_DATE = '2022-05-21';
export const WEDDING_DATE = '2026-09-05';

export function parseDateOnly(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function daysBetween(from, to) {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86400000);
}

/** 由相識第一日起計第幾日（相識嗰日 = 第 1 日）。 */
export function daysTogether(today = new Date(), met = MET_DATE) {
  return daysBetween(parseDateOnly(met), today) + 1;
}

/** 下一次週年紀念仲有幾多日；今日就係嘅話回傳 0。 */
export function daysUntilAnniversary(dateStr, today = new Date()) {
  const base = parseDateOnly(dateStr);
  let next = new Date(today.getFullYear(), base.getMonth(), base.getDate());
  if (daysBetween(today, next) < 0) {
    next = new Date(today.getFullYear() + 1, base.getMonth(), base.getDate());
  }
  return { days: daysBetween(today, next), date: next, years: next.getFullYear() - base.getFullYear() };
}

export function formatDateHK(d) {
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

export function formatDateTimeHK(iso, allDay = false) {
  const d = new Date(iso);
  const base = formatDateHK(d);
  if (allDay) return base;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${base} ${hh}:${mm}`;
}

export function toLocalInputValue(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function addRepeat(d, rule) {
  const next = new Date(d);
  if (rule === 'daily') next.setDate(next.getDate() + 1);
  else if (rule === 'weekly') next.setDate(next.getDate() + 7);
  else if (rule === 'monthly') next.setMonth(next.getMonth() + 1);
  else if (rule === 'yearly') next.setFullYear(next.getFullYear() + 1);
  return next;
}

/**
 * 將一個活動（可能重複）展開做指定範圍內嘅 occurrence。
 * event: { starts_at, ends_at, repeat_rule, ... }
 * 回傳 [{ event, start: Date, end: Date }]
 */
export function expandEvent(event, rangeStart, rangeEnd) {
  const start0 = new Date(event.starts_at);
  const duration = new Date(event.ends_at) - start0;
  const rule = event.repeat_rule || 'none';
  const out = [];
  let cur = new Date(start0);
  let guard = 0;
  while (cur <= rangeEnd && guard < 1000) {
    guard += 1;
    const end = new Date(cur.getTime() + duration);
    if (end >= rangeStart) out.push({ event, start: new Date(cur), end });
    if (rule === 'none') break;
    cur = addRepeat(cur, rule);
  }
  return out;
}

export function expandEvents(events, rangeStart, rangeEnd) {
  return events
    .flatMap((e) => expandEvent(e, rangeStart, rangeEnd))
    .sort((a, b) => a.start - b.start);
}

/** 積分：已確認家務賺分 − 已兌換獎勵扣分。 */
export function computePoints(userId, chores, redemptions) {
  const earned = chores
    .filter((c) => c.status === 'confirmed' && c.completed_by === userId)
    .reduce((sum, c) => sum + (c.points || 0), 0);
  const spent = redemptions
    .filter((r) => r.redeemed_by === userId)
    .reduce((sum, r) => sum + (r.cost || 0), 0);
  return earned - spent;
}

export function escapeHtml(s) {
  return String(s ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replaceAll('-', '+').replaceAll('_', '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
