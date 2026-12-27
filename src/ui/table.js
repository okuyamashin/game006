// 卓の描画。state を受け取って SVG を返すだけで、何も変更しない。
// 座標は卓の中心が原点。席ごとに同じ向きで描いて 90 度ずつ回す。
import { kindOf } from '../model/tiles.js';
import { doraIndicators, remaining, roundName, seatWind, dealerOf } from '../model/game.js';
import { symbolOf } from './tiles.js';

const W = 50, H = 66;
export const SEAT_LABEL = ['あなた', '下家', '対面', '上家'];

const use = (sym, x, y, w, h, cls = '') => `<use href="#${sym}" x="${x}" y="${y}" width="${w}" height="${h}" class="${cls}"/>`
  + (/last|mark|clue/.test(cls) ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" class="ring ${/clue/.test(cls) ? 'why' : /mark/.test(cls) ? 'same' : ''}"/>` : '');
// 横向きの牌（左下を基準に倒す）
const sideways = (sym, x, bottom, w, h, cls = '') => `<g transform="translate(${x} ${bottom}) rotate(-90)">${use(sym, 0, 0, w, h, cls)}</g>`;

function river(state, seat, mark, focus) {
  const last = state.pending?.kind === 'discard' && state.pending.seat === seat ? state.pending.tile : null;
  let x = -153, y = 158, out = '';
  let turned = false;
  state.rivers[seat].forEach((r, i) => {
    if (i === 6 || i === 12) { x = -153; y += H + 3; }
    const cls = [r.called ? 'called' : '', r.tsumogiri ? 'giri' : '', r.tile === last ? 'last' : '', mark !== null && kindOf(r.tile) === mark ? 'mark' : '', focus.has(r.tile) ? 'clue' : ''].join(' ');
    // リーチ宣言牌が鳴かれたら次の牌を横にする
    if (r.riichi) turned = true;
    if (turned && !r.called) { out += sideways(symbolOf(r.tile), x, y + H, W, H, cls); x += H + 1; turned = false; } else { out += use(symbolOf(r.tile), x, y, W, H, cls); x += W + 1; }
  });
  return out;
}

function meldsOf(state, seat, mark, focus) {
  const w = 34, h = 45.3, base = 462;
  let x = 490, out = '';
  for (const m of state.melds[seat]) {
    const tiles = m.tiles.slice();
    const cls = (t) => (focus.has(t) ? 'clue' : mark !== null && kindOf(t) === mark ? 'mark' : '');
    if (m.type === 'ankan') {
      for (let i = 3; i >= 0; i--) { x -= w; out += use(i === 0 || i === 3 ? 'tb' : symbolOf(tiles[i]), x, base - h, w, h, i === 1 || i === 2 ? cls(tiles[i]) : ''); }
    } else {
      const added = m.type === 'kakan' ? tiles.pop() : null;
      const rest = tiles.filter((t) => t !== m.called);
      const rel = (m.from - seat + 4) % 4; // 1=下家 2=対面 3=上家
      const at = rel === 3 ? 0 : rel === 2 ? 1 : rest.length;
      const row = [...rest.slice(0, at), m.called, ...rest.slice(at)];
      for (const t of row.reverse()) {
        if (t === m.called) {
          x -= h;
          out += sideways(symbolOf(t), x, base, w, h, cls(t));
          if (added !== null) out += sideways(symbolOf(added), x, base - w, w, h, cls(added));
        } else { x -= w; out += use(symbolOf(t), x, base - h, w, h, cls(t)); }
      }
    }
    x -= 7;
  }
  return out;
}

function hiddenHand(state, seat, open) {
  const w = 31, h = 41.3;
  return state.hands[seat].map((t, i) => {
    const gap = t === state.drawn && state.turn === seat ? 10 : 0;
    return use(open ? symbolOf(t) : 'tb', -385 + i * (w + 0.5) + gap, 420, w, h);
  }).join('');
}

export function renderTable(state, { human = 0, open = false, mark = null, focus = new Set(), names = null } = {}) {
  let out = '<svg class="table" viewBox="-500 -500 1000 975" role="img" aria-label="麻雀卓">';
  out += '<rect x="-500" y="-500" width="1000" height="975" rx="26" fill="var(--felt)"/><rect x="-484" y="-484" width="968" height="943" rx="16" fill="none" stroke="var(--line)" stroke-width="2"/>';
  for (let d = 0; d < 4; d++) {
    const seat = (human + d) % 4;
    const active = state.turn === seat && state.phase === 'discard';
    out += `<g transform="rotate(${-90 * d})">`;
    out += river(state, seat, mark, focus) + meldsOf(state, seat, mark, focus);
    if (d) out += hiddenHand(state, seat, open || state.phase === 'roundEnd' && shows(state, seat));
    if (active) out += '<rect x="-120" y="140" width="240" height="6" rx="3" fill="var(--gold)"/>';
    if (state.riichi[seat]) out += '<g><rect x="-60" y="122" width="120" height="11" rx="4" fill="#fffdf4"/><circle cx="0" cy="127.5" r="3" fill="#c4202f"/></g>';
    const wind = '東南西北'[seatWind(state, seat)];
    out += `<text x="-62" y="112" class="wind${seat === dealerOf(state) ? ' dealer' : ''}" text-anchor="middle">${wind}</text>`;
    out += `<text x="18" y="111" class="score" text-anchor="middle">${state.scores[seat].toLocaleString()}</text>`;
    out += `<text x="-385" y="${d ? 408 : 452}" class="who">${SEAT_LABEL[d]}${names ? ' ' + escapeText(names[seat]) : ''}</text>`;
    out += '</g>';
  }
  out += `<g><text y="-18" class="round" text-anchor="middle">${roundName(state)}</text><text y="14" class="sub" text-anchor="middle">${state.honba}本場・供託${state.sticks}</text><text y="42" class="sub" text-anchor="middle">残り${Math.max(0, remaining(state))}枚</text></g>`;
  out += '</svg>';
  return out;
}

export const escapeText = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const shows = (state, seat) => {
  const r = state.result;
  return r?.type === 'win' ? r.wins.some((w) => w.seat === seat) : !!r?.tenpai.includes(seat);
};

export const indicatorsOf = (state) => doraIndicators(state);
