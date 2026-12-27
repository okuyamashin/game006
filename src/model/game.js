// 4人打ちリーチ麻雀の局面とルール。画面にもAIにも依存しない。
//   newGame(options) → state
//   legalActions(state) → { 席番号: [action, ...] }   今、判断が必要な席だけ
//   applyAction(state, seat, action) → 新しい state（元の state は変更しない）
//   viewOf(state, seat) → その席から見える情報だけ
// state はただの JSON なので、そのまま保存・複製・巻き戻しができる。
import { kindOf, isRed, isYaochu, countKinds, doraFromIndicator } from './tiles.js';
import { shanten, waitsOf } from './shanten.js';
import { evaluateWin, ronPoints, tsumoPoints } from './score.js';

const LIVE_END = 122; // 136 - 王牌14
const SEATS = [0, 1, 2, 3];
const clone = (x) => JSON.parse(JSON.stringify(x));

function nextRandom(s) {
  s.rng = (s.rng + 0x6d2b79f5) | 0;
  let t = Math.imul(s.rng ^ (s.rng >>> 15), 1 | s.rng);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function newGame({ seed = (Math.random() * 2 ** 31) | 0, length = 8 } = {}) {
  const s = {
    seed, rng: seed | 0, length, kyoku: 0, honba: 0, sticks: 0,
    scores: [25000, 25000, 25000, 25000], startDealer: 0,
  };
  s.startDealer = Math.floor(nextRandom(s) * 4);
  deal(s);
  return s;
}

export const dealerOf = (s) => (s.startDealer + s.kyoku) % 4;
export const seatWind = (s, seat) => (seat - dealerOf(s) + 4) % 4;
export const roundWind = (s) => (s.kyoku >> 2) % 4;
export const remaining = (s) => LIVE_END - s.kans - s.pos;
export const roundName = (s) => '東南西北'[(s.kyoku >> 2) % 4] + ((s.kyoku % 4) + 1) + '局';
export const doraIndicators = (s) => Array.from({ length: s.kans + 1 }, (_, i) => s.wall[LIVE_END + 4 + i * 2]);
export const uraIndicators = (s) => Array.from({ length: s.kans + 1 }, (_, i) => s.wall[LIVE_END + 5 + i * 2]);

function shuffledWall(s) {
  const wall = Array.from({ length: 136 }, (_, i) => i);
  for (let i = 135; i > 0; i--) {
    const j = Math.floor(nextRandom(s) * (i + 1));
    [wall[i], wall[j]] = [wall[j], wall[i]];
  }
  return wall;
}

// 決まった山から1局を始める（牌譜の再現用）。山の並びは deal() と WALL を参照
export function roundFromWall({ wall, kyoku, honba, sticks, scores, length = 8 }) {
  const s = { seed: 0, rng: (Math.random() * 2 ** 31) | 0, length, kyoku, honba, sticks, scores: scores.slice(), startDealer: 0 };
  deal(s, wall.slice());
  return s;
}
// 0-51 配牌（席ごとに13枚）/ 52- ツモ / 122-125 嶺上牌 / 126,128.. ドラ表示 / 127,129.. 裏ドラ表示
export const WALL = { draw: 52, rinshan: LIVE_END, dora: LIVE_END + 4, ura: LIVE_END + 5 };

function deal(s, wall = shuffledWall(s)) {
  Object.assign(s, {
    wall, pos: 52, seq: 0, kans: 0,
    hands: SEATS.map((p) => wall.slice(p * 13, p * 13 + 13).sort((a, b) => a - b)),
    melds: [[], [], [], []],
    rivers: [[], [], [], []],
    riichi: [0, 0, 0, 0],
    ippatsu: [false, false, false, false],
    passed: [[], [], [], []], // その席が見逃した（＝今その席に当たらない）牌種。公開情報
    furiten: [false, false, false, false], // 同巡・リーチ後フリテン
    first: true, // 第一巡で鳴きなし
    phase: 'discard', turn: dealerOf(s), drawn: null, rinshan: false,
    banned: [], pending: null, replies: {}, result: null,
  });
  draw(s, s.turn, false);
}

function draw(s, seat, rinshan) {
  const tile = rinshan ? s.wall[LIVE_END + s.kans - 1] : s.wall[s.pos++];
  s.hands[seat].push(tile);
  Object.assign(s, { phase: 'discard', turn: seat, drawn: tile, rinshan, banned: [], pending: null, replies: {} });
  if (!s.riichi[seat]) { s.passed[seat] = []; s.furiten[seat] = false; }
}

export const isClosed = (s, seat) => s.melds[seat].every((m) => m.type === 'ankan');
const waits = (s, seat, hand = s.hands[seat]) => waitsOf(countKinds(hand), s.melds[seat].length);
export function isFuriten(s, seat) {
  if (s.furiten[seat]) return true;
  const w = waits(s, seat);
  return s.rivers[seat].some((r) => w.includes(kindOf(r.tile)));
}

function countDora(s, tiles, indicators) {
  let n = 0;
  for (const i of indicators) {
    const d = doraFromIndicator(kindOf(i));
    for (const t of tiles) if (kindOf(t) === d) n++;
  }
  return n;
}

function winInfo(s, seat, tile, tsumo, chankan = false) {
  const hand = tsumo ? s.hands[seat] : [...s.hands[seat], tile];
  const counts = countKinds(hand);
  if (shanten(counts, s.melds[seat].length) !== -1) return null;
  const tiles = [...hand, ...s.melds[seat].flatMap((m) => m.tiles)];
  return evaluateWin({
    counts, melds: s.melds[seat], win: kindOf(tile), tsumo,
    seatWind: seatWind(s, seat), roundWind: roundWind(s),
    riichi: s.riichi[seat], ippatsu: s.ippatsu[seat],
    rinshan: tsumo && s.rinshan, chankan, last: remaining(s) === 0 && !chankan,
    first: s.first && s.rivers[seat].length === 0,
    dora: countDora(s, tiles, doraIndicators(s)), red: tiles.filter(isRed).length,
    ura: s.riichi[seat] ? countDora(s, tiles, uraIndicators(s)) : 0,
  });
}

function turnActions(s) {
  const p = s.turn, hand = s.hands[p], out = [];
  const counts = countKinds(hand), closed = isClosed(s, p), n = s.melds[p].length;
  if (s.drawn !== null) {
    if (winInfo(s, p, s.drawn, true)) out.push({ type: 'tsumo' });
    if (remaining(s) > 0 && s.kans < 4) {
      for (let k = 0; k < 34; k++) {
        if (counts[k] !== 4) continue;
        if (s.riichi[p]) { // 待ちが変わる暗槓は不可
          if (kindOf(s.drawn) !== k) continue;
          const before = hand.filter((t) => t !== s.drawn);
          const after = countKinds(hand.filter((t) => kindOf(t) !== k));
          if (waits(s, p, before).join() !== waitsOf(after, n + 1).join()) continue;
        }
        out.push({ type: 'ankan', kind: k });
      }
      if (!s.riichi[p]) for (const t of hand) {
        if (s.melds[p].some((m) => m.type === 'pon' && m.kind === kindOf(t))) out.push({ type: 'kakan', tile: t });
      }
    }
    if (s.first && !s.rivers[p].length && counts.filter((c, k) => c && isYaochu(k)).length >= 9) out.push({ type: 'kyuushu' });
  }
  if (s.riichi[p]) { out.push({ type: 'discard', tile: s.drawn }); return out; }
  const canRiichi = closed && s.drawn !== null && s.scores[p] >= 1000 && remaining(s) >= 4 && shanten(counts, n) <= 0;
  for (const t of hand) {
    const k = kindOf(t);
    if (s.banned.includes(k)) continue;
    out.push({ type: 'discard', tile: t });
    if (canRiichi) {
      counts[k]--;
      if (shanten(counts, n) === 0) out.push({ type: 'discard', tile: t, riichi: true });
      counts[k]++;
    }
  }
  return out;
}

const nonRedFirst = (a, b) => isRed(a) - isRed(b) || a - b;
// 同じ種類から n 枚選ぶ。赤の有無で変わるものだけ別の選択肢にする
function pickSame(tiles, n) {
  const plain = tiles.slice().sort(nonRedFirst).slice(0, n);
  const red = tiles.find(isRed);
  if (red === undefined || plain.includes(red)) return [plain];
  return [plain, [red, ...plain.slice(0, n - 1)]];
}

function callOptions(s) {
  const { seat: from, tile, kind: why } = s.pending;
  const k = kindOf(tile), out = {};
  for (const p of SEATS) {
    if (p === from) continue;
    const list = [], hand = s.hands[p];
    if (waits(s, p).includes(k) && !isFuriten(s, p) && winInfo(s, p, tile, false, why === 'kakan')) list.push({ type: 'ron' });
    if (why === 'discard' && remaining(s) > 0 && !s.riichi[p]) {
      const same = hand.filter((t) => kindOf(t) === k);
      const playable = (used, banned) => hand.some((t) => !used.includes(t) && !banned.includes(kindOf(t)));
      if (same.length >= 2) for (const tiles of pickSame(same, 2)) if (playable(tiles, [k])) list.push({ type: 'pon', tiles });
      if (same.length === 3 && s.kans < 4) list.push({ type: 'minkan', tiles: same });
      if (p === (from + 1) % 4 && k < 27) {
        for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) {
          const r = k % 9;
          if (r + a < 0 || r + b > 8) continue;
          const A = hand.filter((t) => kindOf(t) === k + a), B = hand.filter((t) => kindOf(t) === k + b);
          if (!A.length || !B.length) continue;
          for (const [x] of pickSame(A, 1)) for (const [y] of pickSame(B, 1)) {
            if (playable([x, y], chiBanned(k, a))) list.push({ type: 'chi', tiles: [x, y] });
          }
        }
      }
    }
    if (list.length) out[p] = [...list, { type: 'pass' }];
  }
  return out;
}

// 喰い替え禁止の牌種
export function chiBanned(k, a) {
  const r = k % 9, out = [k];
  if (a === 1 && r + 3 <= 8) out.push(k + 3);
  if (a === -2 && r - 3 >= 0) out.push(k - 3);
  return out;
}

export function legalActions(s) {
  if (s.phase === 'discard') return { [s.turn]: turnActions(s) };
  if (s.phase === 'call') {
    return Object.fromEntries(Object.entries(s.pending.options).filter(([p]) => !s.replies[p]));
  }
  if (s.phase === 'roundEnd') return { 0: [{ type: 'next' }] };
  return {};
}

export const sameAction = (a, b) => a.type === b.type && a.tile === b.tile && a.kind === b.kind
  && !!a.riichi === !!b.riichi && (a.tiles || []).join() === (b.tiles || []).join();

export function applyAction(state, seat, action) {
  const legal = legalActions(state)[seat];
  if (!legal || !legal.some((a) => sameAction(a, action))) throw new Error(`illegal action: seat ${seat} ${JSON.stringify(action)}`);
  const s = clone(state);
  if (s.phase === 'call') {
    s.replies[seat] = action;
    if (Object.keys(s.pending.options).every((p) => s.replies[p])) resolveCalls(s);
    return s;
  }
  switch (action.type) {
    case 'next': nextRound(s); break;
    case 'tsumo': finishWin(s, [seat], null, s.drawn); break;
    case 'kyuushu': finishAbort(s, '九種九牌'); break;
    case 'ankan': {
      const tiles = s.hands[seat].filter((t) => kindOf(t) === action.kind);
      s.hands[seat] = s.hands[seat].filter((t) => kindOf(t) !== action.kind);
      s.melds[seat].push({ type: 'ankan', kind: action.kind, tiles, from: seat, called: null });
      completeKan(s, seat);
      break;
    }
    case 'kakan':
      s.hands[seat] = s.hands[seat].filter((t) => t !== action.tile);
      s.pending = { seat, tile: action.tile, kind: 'kakan' };
      openCalls(s);
      break;
    case 'discard': {
      const tsumogiri = action.tile === s.drawn;
      s.hands[seat] = s.hands[seat].filter((t) => t !== action.tile).sort((a, b) => a - b);
      s.rivers[seat].push({ tile: action.tile, tsumogiri, riichi: !!action.riichi, called: false, n: s.seq = (s.seq || 0) + 1 }); // n は全員通しの打牌順
      s.ippatsu[seat] = false;
      s.drawn = null;
      s.pending = { seat, tile: action.tile, kind: 'discard', riichi: !!action.riichi };
      openCalls(s);
      break;
    }
  }
  return s;
}

function openCalls(s) {
  s.phase = 'call';
  s.replies = {};
  s.pending.options = callOptions(s);
  if (!Object.keys(s.pending.options).length) resolveCalls(s);
}

function resolveCalls(s) {
  const { seat: from, tile, kind: why, riichi } = s.pending;
  const k = kindOf(tile);
  const order = [1, 2, 3].map((d) => (from + d) % 4);
  const rons = order.filter((p) => s.replies[p]?.type === 'ron');
  if (rons.length) return finishWin(s, rons, from, tile);

  for (const p of order) {
    if (waits(s, p).includes(k)) s.furiten[p] = true;
    if (!s.passed[p].includes(k)) s.passed[p].push(k);
  }
  if (why === 'kakan') {
    const m = s.melds[from].find((x) => x.type === 'pon' && x.kind === k);
    m.type = 'kakan';
    m.tiles.push(tile);
    return completeKan(s, from);
  }
  if (riichi) {
    s.riichi[from] = s.first && s.rivers[from].length === 1 ? 2 : 1;
    s.ippatsu[from] = true;
    s.scores[from] -= 1000;
    s.sticks++;
  }
  const caller = order.find((p) => ['pon', 'minkan'].includes(s.replies[p]?.type)) ?? order.find((p) => s.replies[p]?.type === 'chi');
  if (s.riichi.every(Boolean)) return finishAbort(s, '四家立直');
  if (s.kans === 4 && !SEATS.some((p) => s.melds[p].filter((m) => m.type.endsWith('kan')).length === 4)) return finishAbort(s, '四開槓');
  if (s.first && k >= 27 && k < 31 && s.rivers.every((r) => r.length === 1 && kindOf(r[0].tile) === k)) return finishAbort(s, '四風連打');

  if (caller !== undefined) {
    const a = s.replies[caller];
    s.rivers[from].at(-1).called = true;
    s.hands[caller] = s.hands[caller].filter((t) => !a.tiles.includes(t));
    const kinds = [k, ...a.tiles.map(kindOf)];
    const low = Math.min(...kinds);
    s.melds[caller].push({ type: a.type, kind: low, tiles: [...a.tiles, tile].sort((x, y) => x - y), from, called: tile, at: s.seq || 0 });
    s.ippatsu = [false, false, false, false];
    s.first = false;
    if (a.type === 'minkan') return completeKan(s, caller);
    const banned = a.type === 'pon' ? [k] : chiBanned(k, Math.min(...a.tiles.map(kindOf)) - k);
    Object.assign(s, { phase: 'discard', turn: caller, drawn: null, rinshan: false, banned, pending: null, replies: {} });
    s.passed[caller] = []; s.furiten[caller] = false;
    return;
  }
  const next = (from + 1) % 4;
  if (s.first && next === dealerOf(s)) s.first = false;
  if (remaining(s) <= 0) return finishDraw(s);
  draw(s, next, false);
}

function completeKan(s, seat) {
  s.kans++;
  s.first = false;
  s.ippatsu = [false, false, false, false];
  draw(s, seat, true);
}

function finishWin(s, winners, from, tile) {
  const delta = [0, 0, 0, 0], dealer = dealerOf(s), wins = [];
  const chankan = s.pending?.kind === 'kakan';
  winners.forEach((p, i) => {
    const info = winInfo(s, p, tile, from === null, chankan);
    const honba = i === 0 ? s.honba : 0;
    let points;
    if (from === null) {
      const t = tsumoPoints(info.base, p === dealer);
      points = t.total;
      for (const q of SEATS) if (q !== p) {
        const pay = (q === dealer ? t.fromDealer : t.fromOther) + honba * 100;
        delta[q] -= pay; delta[p] += pay;
      }
    } else {
      points = ronPoints(info.base, p === dealer);
      delta[from] -= points + honba * 300;
      delta[p] += points + honba * 300;
    }
    if (i === 0) delta[p] += s.sticks * 1000;
    wins.push({ seat: p, from, tile, points, ...info });
  });
  s.sticks = 0;
  finish(s, { type: 'win', wins, delta, renchan: winners.includes(dealer), ura: winners.some((p) => s.riichi[p]) ? uraIndicators(s) : [] });
}

function finishDraw(s) {
  const delta = [0, 0, 0, 0], dealer = dealerOf(s);
  const tenpai = SEATS.filter((p) => waits(s, p).length > 0);
  const nagashi = SEATS.filter((p) => s.rivers[p].length && s.rivers[p].every((r) => !r.called && isYaochu(kindOf(r.tile))));
  if (nagashi.length) {
    for (const p of nagashi) for (const q of SEATS) if (q !== p) {
      const pay = p === dealer || q === dealer ? 4000 : 2000;
      delta[q] -= pay; delta[p] += pay;
    }
  } else if (tenpai.length % 4) {
    for (const p of SEATS) delta[p] = tenpai.includes(p) ? 3000 / tenpai.length : -3000 / (4 - tenpai.length);
  }
  finish(s, { type: 'draw', reason: nagashi.length ? '流し満貫' : '荒牌流局', tenpai, delta, renchan: tenpai.includes(dealer) });
}

function finishAbort(s, reason) {
  finish(s, { type: 'draw', reason, abort: true, tenpai: [], delta: [0, 0, 0, 0], renchan: true });
}

function finish(s, result) {
  result.before = s.scores.slice();
  s.scores = s.scores.map((x, i) => x + result.delta[i]);
  Object.assign(s, { phase: 'roundEnd', result, replies: {} });
}

export const ranking = (s) => SEATS.slice().sort((a, b) => s.scores[b] - s.scores[a] || seatOrder(s, a) - seatOrder(s, b));
const seatOrder = (s, p) => (p - s.startDealer + 4) % 4;

function nextRound(s) {
  const r = s.result, dealer = dealerOf(s), top = ranking(s)[0];
  const enough = s.scores[top] >= 30000;
  let over = s.scores.some((x) => x < 0);
  if (r.renchan) {
    if (s.kyoku >= s.length - 1 && !r.abort && top === dealer && enough) over = true;
    s.honba++;
  } else {
    s.kyoku++;
    s.honba = r.type === 'draw' ? s.honba + 1 : 0;
    if (s.kyoku >= s.length && enough) over = true;
    if (s.kyoku >= s.length + 4) over = true;
  }
  if (over) {
    s.scores[top] += s.sticks * 1000;
    s.sticks = 0;
    s.phase = 'gameEnd';
    s.final = ranking(s);
    return;
  }
  deal(s);
}

// 誰にも見えていない山の残り（王牌含む）だけを混ぜ直す。各自の手牌と河はそのまま。
export function reshuffleWall(state, salt = (Math.random() * 2 ** 31) | 0) {
  const s = clone(state);
  s.rng = (s.rng ^ salt) | 0;
  const hidden = [];
  for (let i = s.pos; i < 136; i++) {
    const d = i - LIVE_END;
    if (d >= 0 && d < s.kans) continue; // 使用済みの嶺上牌
    if (d >= 4 && d % 2 === 0 && (d - 4) / 2 <= s.kans) continue; // 表示中のドラ表示牌
    hidden.push(i);
  }
  for (let i = hidden.length - 1; i > 0; i--) {
    const a = hidden[i], b = hidden[Math.floor(nextRandom(s) * (i + 1))];
    [s.wall[a], s.wall[b]] = [s.wall[b], s.wall[a]];
  }
  return s;
}

// AI・分析に渡す情報。他家の手牌と山は含めない。
export function viewOf(s, seat) {
  return clone({
    seat, length: s.length, kyoku: s.kyoku, honba: s.honba, sticks: s.sticks, scores: s.scores,
    dealer: dealerOf(s), seatWinds: SEATS.map((p) => seatWind(s, p)), roundWind: roundWind(s),
    hand: s.hands[seat], drawn: s.turn === seat ? s.drawn : null,
    handSizes: s.hands.map((h) => h.length),
    melds: s.melds, rivers: s.rivers, riichi: s.riichi, passed: s.passed, furiten: s.furiten[seat],
    indicators: doraIndicators(s), remaining: remaining(s), phase: s.phase, turn: s.turn, banned: s.banned,
    pending: s.pending && { seat: s.pending.seat, tile: s.pending.tile, kind: s.pending.kind, riichi: s.pending.riichi },
    legal: legalActions(s)[seat] || [],
  });
}
