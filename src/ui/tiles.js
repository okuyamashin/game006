// 牌の絵柄（SVG）。<symbol id="t0">〜<symbol id="t33">、赤は r4 / r13 / r22、裏は tb。60x80。
import { kindOf, isRed, tileName } from '../model/tiles.js';

const INK = '#1b2430', RED = '#c4202f', GREEN = '#0d7a4a', BLUE = '#1f4e96';
const NUM = '一二三四五六七八九';
const SERIF = "'Shippori Mincho','Hiragino Mincho ProN','Yu Mincho','Noto Serif CJK JP',serif";

const text = (ch, y, size, fill) => `<text x="30" y="${y}" font-size="${size}" fill="${fill}" text-anchor="middle" font-weight="800" font-family="${SERIF}">${ch}</text>`;

function man(n, red) {
  return text(NUM[n], 36, 31, red ? RED : INK) + text('萬', 70, 31, RED);
}

const P = [
  [[30, 40]], [[30, 21], [30, 59]], [[15, 17], [30, 40], [45, 63]],
  [[17, 22], [43, 22], [17, 58], [43, 58]], [[16, 19], [44, 19], [30, 40], [16, 61], [44, 61]],
  [[18, 17], [42, 17], [18, 44], [42, 44], [18, 64], [42, 64]],
  [[13, 14], [30, 21], [47, 28], [18, 47], [42, 47], [18, 66], [42, 66]],
  [[19, 13], [41, 13], [19, 31], [41, 31], [19, 49], [41, 49], [19, 67], [41, 67]],
  [[13, 16], [30, 16], [47, 16], [13, 40], [30, 40], [47, 40], [13, 64], [30, 64], [47, 64]],
];
function pin(n, red) {
  if (n === 0) {
    let petals = '';
    for (let i = 0; i < 12; i++) petals += `<circle cx="${30 + 14 * Math.cos(i * Math.PI / 6)}" cy="${40 + 14 * Math.sin(i * Math.PI / 6)}" r="2.6" fill="${BLUE}"/>`;
    return `<circle cx="30" cy="40" r="21" fill="none" stroke="${GREEN}" stroke-width="4"/>${petals}<circle cx="30" cy="40" r="8" fill="${RED}"/>`;
  }
  const r = [0, 13, 10.5, 10.5, 9, 9, 8, 8, 7.6][n];
  const color = (i) => {
    if (red) return RED;
    if (n === 1) return i ? BLUE : GREEN;
    if (n === 2) return [BLUE, RED, GREEN][i];
    if (n === 3) return i === 0 || i === 3 ? BLUE : GREEN;
    if (n === 4) return i === 2 ? RED : i === 0 || i === 4 ? BLUE : GREEN;
    if (n === 5) return i < 2 ? GREEN : RED;
    if (n === 6) return i < 3 ? GREEN : RED;
    if (n === 8) return i < 3 ? BLUE : i < 6 ? RED : GREEN;
    return BLUE;
  };
  return P[n].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color(i)}"/><circle cx="${x}" cy="${y}" r="${r * 0.58}" fill="none" stroke="#fffdf4" stroke-width="1.6"/><circle cx="${x}" cy="${y}" r="${r * 0.2}" fill="#fffdf4"/>`).join('');
}

const S = [
  null, [[30, 22], [30, 58]], [[30, 22], [17, 58], [43, 58]], [[17, 22], [43, 22], [17, 58], [43, 58]],
  [[15, 22], [45, 22], [30, 40], [15, 58], [45, 58]], [[14, 22], [30, 22], [46, 22], [14, 58], [30, 58], [46, 58]],
  [[30, 15], [14, 41], [30, 41], [46, 41], [14, 65], [30, 65], [46, 65]], null,
  [[14, 15], [30, 15], [46, 15], [14, 40], [30, 40], [46, 40], [14, 65], [30, 65], [46, 65]],
];
function stick(x, y, h, color, rot = 0) {
  return `<g transform="translate(${x} ${y}) rotate(${rot})"><rect x="-4" y="${-h / 2}" width="8" height="${h}" rx="3.6" fill="${color}"/><path d="M-4 0h8M0 ${-h / 2 + 4}V-3M0 3V${h / 2 - 4}" stroke="#fffdf4" stroke-width="1.5"/></g>`;
}
function sou(n, red) {
  if (n === 0) {
    return `<path d="M30 74C14 66 9 50 14 34c4 8 8 11 12 13C22 34 24 22 34 14c8 3 11 9 9 16l8 5-9 3c1 14-2 26-12 36Z" fill="${GREEN}"/><path d="M29 70c-4-9-3-18 2-27M23 62c-3-6-4-12-3-18" stroke="#fffdf4" stroke-width="2" fill="none"/><circle cx="36" cy="24" r="2.6" fill="#fffdf4"/><path d="M34 14c-1-4 1-7 4-9 0 4 0 6-1 9" fill="${RED}"/><path d="m22 76 8-9 8 9" stroke="${RED}" stroke-width="3" fill="none"/>`;
  }
  if (n === 7) {
    const row = (y, f) => stick(12, y, 28, GREEN) + stick(24, y, 27, GREEN, f * 28) + stick(36, y, 27, GREEN, -f * 28) + stick(48, y, 28, GREEN);
    return row(22, -1) + row(58, 1);
  }
  const h = n === 6 || n === 8 ? 21 : 29;
  const color = (i) => {
    if (red) return RED;
    if (n === 4 && i === 2) return RED;
    if (n === 6 && i === 0) return RED;
    if (n === 8 && i % 3 === 1) return RED;
    return GREEN;
  };
  return S[n].map(([x, y], i) => stick(x, y, h, color(i))).join('');
}

function face(k, red = false) {
  if (k < 9) return man(k, red);
  if (k < 18) return pin(k - 9, red);
  if (k < 27) return sou(k - 18, red);
  if (k === 31) return `<rect x="11" y="13" width="38" height="54" rx="3" fill="none" stroke="${BLUE}" stroke-width="3.5"/><rect x="17" y="19" width="26" height="42" rx="1" fill="none" stroke="${BLUE}" stroke-width="1.2"/>`;
  return text('東南西北白發中'[k - 27], 57, 47, k === 32 ? GREEN : k === 33 ? RED : INK);
}

const body = (inner) => `<rect x=".5" y=".5" width="59" height="79" rx="7" fill="#c9b98f"/><rect x=".5" y=".5" width="59" height="75" rx="7" fill="#fffdf4"/><g transform="translate(1.2 .4) scale(.96 .94)">${inner}</g>`;

export function tileSymbols() {
  const sym = (id, inner) => `<symbol id="${id}" viewBox="0 0 60 80">${inner}</symbol>`;
  let out = '';
  for (let k = 0; k < 34; k++) out += sym(`t${k}`, body(face(k)));
  for (const k of [4, 13, 22]) out += sym(`r${k}`, body(face(k, true) + `<circle cx="53" cy="8" r="4" fill="${RED}"/>`));
  out += sym('tb', '<rect x=".5" y=".5" width="59" height="79" rx="7" fill="#fffdf4"/><rect x=".5" y=".5" width="59" height="73" rx="7" fill="#d98a1f"/><rect x="7" y="7" width="46" height="60" rx="4" fill="none" stroke="#f0b456" stroke-width="2"/>');
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${out}</svg>`;
}

export const symbolOf = (id) => (isRed(id) ? 'r' : 't') + kindOf(id);
export const tileSvg = (id, cls = 'tile') => `<svg class="${cls}" viewBox="0 0 60 80" role="img" aria-label="${tileName(id)}"><use href="#${symbolOf(id)}"/></svg>`;
export const kindSvg = (k, cls = 'tile') => tileSvg(k * 4 + ([4, 13, 22].includes(k) ? 1 : 0), cls);
