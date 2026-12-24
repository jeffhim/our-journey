// 小奶奶 sticker：跟 Muse avatar 嘅顏色同特徵
// 淺金棕短毛、面中央闊白紋、頭頂白毛延伸成一條連續皺眉白線、
// 頸膊一圈白毛、粉紅鼻、淺棕帶粉紅腳掌。
const FUR = '#e8c08d';       // 淺金棕（avatar 主色）
const FUR_DARK = '#d3a671';  // 耳仔 / 陰影
const WHITE = '#fffaf2';
const PINK = '#f2a7bb';      // 鼻 / 腳掌
const INK = '#4a3421';

function face({ eyes, mouth, extra = '', blush = true }) {
  return `
  <ellipse cx="60" cy="66" rx="46" ry="40" fill="${FUR}"/>
  <ellipse cx="22" cy="42" rx="13" ry="16" fill="${FUR_DARK}" transform="rotate(-24 22 42)"/>
  <ellipse cx="98" cy="42" rx="13" ry="16" fill="${FUR_DARK}" transform="rotate(24 98 42)"/>
  <ellipse cx="24" cy="44" rx="6" ry="9" fill="${PINK}" opacity=".65" transform="rotate(-24 24 44)"/>
  <ellipse cx="96" cy="44" rx="6" ry="9" fill="${PINK}" opacity=".65" transform="rotate(24 96 44)"/>
  <!-- 頸膊白圈 -->
  <path d="M18 88 Q60 112 102 88 L102 104 Q60 124 18 104 Z" fill="${WHITE}"/>
  <!-- 面中央闊白紋 -->
  <path d="M48 30 Q60 24 72 30 L70 78 Q60 88 50 78 Z" fill="${WHITE}"/>
  <!-- 頭頂一條連續皺眉白線 -->
  <path d="M34 40 Q60 30 86 40 Q60 36 34 40 Z" fill="${WHITE}"/>
  <path d="M32 44 Q60 32 88 44" stroke="${WHITE}" stroke-width="7" fill="none" stroke-linecap="round"/>
  <g stroke="#e8dcc8" stroke-width="1.6" stroke-linecap="round" opacity=".9">
    <path d="M40 70 L22 66M40 76 L24 78M80 70 L98 66M80 76 L96 78"/>
  </g>
  ${blush ? `<ellipse cx="30" cy="74" rx="8" ry="5" fill="${PINK}" opacity=".55"/>
  <ellipse cx="90" cy="74" rx="8" ry="5" fill="${PINK}" opacity=".55"/>` : ''}
  ${eyes}
  <ellipse cx="60" cy="72" rx="6" ry="4.5" fill="${PINK}"/>
  ${mouth}
  <!-- 腳掌 -->
  <ellipse cx="38" cy="108" rx="10" ry="6" fill="${FUR}"/>
  <ellipse cx="82" cy="108" rx="10" ry="6" fill="${FUR}"/>
  <ellipse cx="38" cy="109" rx="5" ry="3" fill="${PINK}"/>
  <ellipse cx="82" cy="109" rx="5" ry="3" fill="${PINK}"/>
  ${extra}`;
}

const openEyes = `
  <circle cx="42" cy="58" r="5.5" fill="${INK}"/><circle cx="78" cy="58" r="5.5" fill="${INK}"/>
  <circle cx="44" cy="56" r="1.8" fill="#fff"/><circle cx="80" cy="56" r="1.8" fill="#fff"/>`;
const happyEyes = `
  <path d="M35 60 Q42 52 49 60" stroke="${INK}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
  <path d="M71 60 Q78 52 85 60" stroke="${INK}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
const sleepyEyes = `
  <path d="M35 58 Q42 62 49 58" stroke="${INK}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
  <path d="M71 58 Q78 62 85 58" stroke="${INK}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`;
const angryEyes = `
  <path d="M34 52 L50 58" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
  <path d="M86 52 L70 58" stroke="${INK}" stroke-width="3.5" stroke-linecap="round"/>
  <circle cx="42" cy="62" r="4.5" fill="${INK}"/><circle cx="78" cy="62" r="4.5" fill="${INK}"/>`;

export const STICKERS = [
  { id: 'morning', label: '早晨', svg: face({ eyes: happyEyes, mouth: `<path d="M52 82 Q60 90 68 82" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>`, extra: `<circle cx="102" cy="20" r="10" fill="#ffd66e"/><g stroke="#ffd66e" stroke-width="3" stroke-linecap="round"><path d="M102 4v5M116 10l-4 4M88 10l4 4"/></g>` }) },
  { id: 'night', label: '晚安', svg: face({ eyes: sleepyEyes, mouth: `<ellipse cx="60" cy="84" rx="4" ry="5" fill="${INK}"/>`, extra: `<path d="M104 12a12 12 0 1 0 8 20 14 14 0 0 1-8-20Z" fill="#a8d8ea"/><text x="92" y="34" font-size="13" fill="#3d9bc4" font-weight="bold">z</text><text x="100" y="24" font-size="16" fill="#3d9bc4" font-weight="bold">Z</text>` }) },
  { id: 'miss', label: '掛住你', svg: face({ eyes: openEyes, mouth: `<path d="M53 84 Q60 89 67 84" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>`, extra: `<path d="M60 18c-4-7-16-7-16 2 0 7 9 10 16 16 7-6 16-9 16-16 0-9-12-9-16-2Z" fill="#f28bab"/>` }) },
  { id: 'angry', label: '嬲嬲', svg: face({ eyes: angryEyes, mouth: `<path d="M52 88 Q60 82 68 88" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>`, blush: false, extra: `<path d="M100 26l4 8M108 30l-8 4" stroke="#e87ea3" stroke-width="3.5" stroke-linecap="round"/>` }) },
  { id: 'eat', label: '食飯未', svg: face({ eyes: openEyes, mouth: `<ellipse cx="60" cy="84" rx="6" ry="5" fill="${INK}"/>`, extra: `<path d="M44 100h32a16 10 0 0 1-32 0Z" fill="#a8d8ea"/><ellipse cx="60" cy="99" rx="14" ry="4" fill="#fff"/>` }) },
  { id: 'hug', label: '攬攬', svg: face({ eyes: happyEyes, mouth: `<path d="M52 82 Q60 90 68 82" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>`, extra: `<path d="M14 78q-8 12 4 18M106 78q8 12-4 18" stroke="${FUR_DARK}" stroke-width="9" fill="none" stroke-linecap="round"/><path d="M26 24c-3-5-12-5-12 2 0 5 7 8 12 12 5-4 12-7 12-12 0-7-9-7-12-2Z" fill="#f9c5d5"/>` }) },
  { id: 'ok', label: '收到', svg: face({ eyes: openEyes, mouth: `<path d="M52 82 Q60 90 68 82" stroke="${INK}" stroke-width="3" fill="none" stroke-linecap="round"/>`, extra: `<circle cx="100" cy="86" r="14" fill="#a8d8ea"/><path d="M93 86l5 5 9-10" stroke="#fff" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` }) },
  { id: 'love', label: '愛你', svg: face({ eyes: happyEyes, mouth: `<path d="M50 80 Q60 92 70 80 Q60 86 50 80Z" fill="${INK}"/>`, extra: `<g fill="#f28bab"><path d="M20 30c-3-6-14-6-14 2 0 6 8 9 14 14 6-5 14-8 14-14 0-8-11-8-14-2Z"/><path d="M100 22c-2-5-11-5-11 2 0 5 6 7 11 11 5-4 11-6 11-11 0-7-9-7-11-2Z"/></g>` }) },
];

export function stickerSvg(id) {
  const s = STICKERS.find((x) => x.id === id) || STICKERS[0];
  return `<svg class="sticker-svg" viewBox="0 0 120 120" role="img" aria-label="${s.label}">${s.svg}</svg>`;
}
