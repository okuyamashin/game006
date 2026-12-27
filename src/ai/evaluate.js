// 局面の評価。AIの着手と、画面の分析表示の両方がこの結果を使う。
// 入力は viewOf() の「自分から見える情報」だけ。
import { kindOf, isRed, countKinds } from '../model/tiles.js';
import { shanten } from '../model/shanten.js';
import { chiBanned } from '../model/game.js';
import { unseenCounts, readOpponents, dangerReason } from './danger.js';
import { HandValue, REFINE } from './handvalue.js';

export function evaluate(view) {
  const unseen = unseenCounts(view);
  const opponents = readOpponents(view, unseen);
  const survive = Math.max(0.5, 1 - opponents.reduce((a, o) => a + 0.012 + 0.065 * o.tenpai, 0));
  const hv = new HandValue(view, unseen, survive);
  const ctx = { view, unseen, opponents, hv, ...situation(view) };
  const rows = view.phase === 'call' ? callRows(ctx) : turnRows(ctx);
  rows.sort((a, b) => b.ev - a.ev);
  return { rows, opponents, unseen };
}

// 押し引きの係数。tools/arena.mjs の対戦結果で調整する
export const TUNE = { hazard: 0.055, push: 0.5, stage: [1, 0.85, 0.85, 0.85], callRate: 0.7 };

// 遠い手ほど、危なくなってからオリる余地がある
const stage = (s) => TUNE.stage[Math.min(3, s)];

// 終盤の順位による押し引きの重み
function situation(view) {
  let winMul = 1, lossMul = 1;
  if (view.kyoku >= view.length - 1) {
    const me = view.scores[view.seat], rank = view.scores.filter((x, i) => i !== view.seat && x > me).length;
    if (rank === 0) { winMul = 0.95; lossMul = 1.3; }
    if (rank === 3) { winMul = 1.15; lossMul = 0.8; }
  }
  return { winMul, lossMul };
}

// 和了したときの平均打点（表示用。他家の和了を防ぐ価値は除く）
const averageValue = (w, v) => (w > 0.001 ? Math.max(0, v / w - REFINE.block) : 0);

function risk({ opponents, lossMul }, kind) {
  let keep = 1, cost = 0;
  const by = opponents.map((o) => {
    const p = o.tenpai * o.rates[kind];
    keep *= 1 - p;
    cost += p * o.loss * lossMul;
    return { seat: o.seat, p };
  });
  return { dealIn: 1 - keep, cost, by };
}

// 14枚（副露込み換算）から1枚切る評価
function discardRow(ctx, counts, melds, tile, { riichi = false, legalRiichi = false } = {}) {
  const { view, hv, opponents, unseen, winMul } = ctx;
  const kind = kindOf(tile), T = hv.T;
  counts[kind]--;
  const redGone = isRed(tile) && hv.handReds.delete(kind);
  const memo = hv.memo;
  if (redGone) hv.memo = new Map();
  const s = shanten(counts, melds.length);
  const e = s === 0 ? hv.tenpai(counts, melds, riichi ? 'riichi' : 'dama') : hv.eval(counts, melds, s);
  const ukeire = [];
  let count = 0;
  for (let k = 0; k < 34; k++) {
    if (counts[k] >= 4) continue;
    counts[k]++;
    if (shanten(counts, melds.length) < s) { ukeire.push({ kind: k, rem: unseen[k] }); count += unseen[k]; }
    counts[k]--;
  }
  if (redGone) { hv.handReds.add(kind); hv.memo = memo; }
  counts[kind]++;

  const r = risk(ctx, kind);
  const win = e.w[T] || 0, gain = e.v[T] || 0;
  // 押し続けた場合にこの先で放銃する見込み。遠い手ほど途中でオリられる
  const turns = Math.min(T, 7);
  const perTurn = opponents.reduce((a, o) => a + o.tenpai * o.loss * ctx.lossMul * TUNE.hazard, 0);
  const push = perTurn * turns * TUNE.push * (riichi ? 1.3 : stage(s)) + (riichi ? 1000 * (1 - win) * 0.7 : 0);
  // オリる場合は手の価値を捨て、残りの放銃だけが小さく残る
  const fold = -perTurn * turns * 0.1 + gain * 0.04;
  const attack = gain * winMul - push;
  const pushing = attack >= fold;
  return {
    action: { type: 'discard', tile, ...(riichi ? { riichi: true } : {}) },
    kind, tile, riichi, shanten: s, ukeire, ukeireCount: count,
    win, value: averageValue(win, gain), gain, furiten: !!e.furiten, waits: e.waits || null,
    dealIn: r.dealIn, dealInBy: r.by.map((x, i) => ({ ...x, reason: dangerReason(opponents[i], kind, unseen) })),
    riskCost: r.cost, stance: pushing ? '押し' : 'オリ', deep: s <= 2,
    ev: Math.max(attack, fold) - r.cost, legalRiichi,
  };
}

function discardRows(ctx, counts, melds, tiles, legal) {
  const rows = [], seen = new Set();
  for (const tile of tiles.slice().sort((a, b) => isRed(a) - isRed(b))) {
    const id = kindOf(tile) + (isRed(tile) ? 'r' : '');
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push(discardRow(ctx, counts, melds, tile));
    if (legal?.some((a) => a.riichi && a.tile === tile)) rows.push(discardRow(ctx, counts, melds, tile, { riichi: true }));
  }
  return rows;
}

function turnRows(ctx) {
  const { view, opponents } = ctx;
  const counts = countKinds(view.hand), melds = view.melds[view.seat];
  const legal = view.legal;
  const rows = discardRows(ctx, counts, melds, legal.filter((a) => a.type === 'discard' && !a.riichi).map((a) => a.tile), legal);
  const best = Math.max(...rows.map((r) => r.ev));
  for (const a of legal) {
    if (a.type === 'tsumo') rows.push({ action: a, ev: 1e6, note: '和了' });
    if (a.type === 'kyuushu') {
      const kinds = counts.filter((c, k) => c && (k >= 27 || k % 9 === 0 || k % 9 === 8)).length;
      rows.push({ action: a, ev: best + (kinds >= 11 || best > 1500 ? -500 : 500), note: `么九牌${kinds}種` });
    }
    if (a.type === 'ankan' || a.type === 'kakan') {
      const k = a.type === 'ankan' ? a.kind : kindOf(a.tile);
      const s0 = Math.min(...rows.filter((r) => r.shanten !== undefined).map((r) => r.shanten));
      const c = counts.slice();
      let m = melds;
      if (a.type === 'ankan') { c[k] = 0; m = [...melds, { type: 'ankan', kind: k, tiles: [k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 3] }]; } else c[k]--;
      const s = shanten(c, m.length);
      const threat = opponents.some((o) => o.tenpai > 0.5);
      let ev = best - 600, note = '向聴が戻る';
      if (view.riichi[view.seat]) { ev = best + 100; note = '待ちは変わらない'; } else if (s <= s0) {
        const hot = a.type === 'kakan' ? risk(ctx, k).cost : 0;
        ev = threat && s > 0 ? best - 300 : best + (s <= 1 ? 250 : 40) - hot;
        note = threat && s > 0 ? '相手の打点も上がる' : 'ツモが1回増える';
      }
      rows.push({ action: a, kind: k, shanten: s, ev, note });
    }
  }
  return rows;
}

function callRows(ctx) {
  const { view, hv, opponents, winMul } = ctx;
  const melds = view.melds[view.seat], counts = countKinds(view.hand);
  const s0 = shanten(counts, melds.length);
  const e = hv.eval(counts, melds, s0), T = hv.T;
  const turns = Math.min(T, 7);
  const perTurn = opponents.reduce((a, o) => a + o.tenpai * o.loss * ctx.lossMul * TUNE.hazard, 0);
  const attack = e.v[T] * winMul - perTurn * turns * TUNE.push * stage(s0), fold = -perTurn * turns * 0.1 + e.v[T] * 0.04;
  const rows = [{
    action: { type: 'pass' }, shanten: s0, win: e.w[T], gain: e.v[T], value: averageValue(e.w[T], e.v[T]), ev: Math.max(attack, fold), deep: s0 <= 2,
  }];
  for (const a of view.legal) {
    if (a.type === 'ron') rows.push({ action: a, ev: 1e6, note: '和了' });
    if (a.type === 'minkan') rows.push({ action: a, ev: rows[0].ev - 800, note: '手が固定され守備力も落ちる' });
    if (a.type !== 'pon' && a.type !== 'chi') continue;
    const called = view.pending.tile, k = kindOf(called);
    const kinds = a.tiles.map(kindOf), low = Math.min(k, ...kinds);
    const meld = { type: a.type, kind: low, tiles: [...a.tiles, called], from: view.pending.seat, called };
    const hand = view.hand.filter((t) => !a.tiles.includes(t));
    const banned = a.type === 'pon' ? [k] : chiBanned(k, Math.min(...kinds) - k);
    const saved = hv.handReds;
    hv.handReds = new Set(hand.filter(isRed).map(kindOf));
    // 手に残る赤が変わる鳴きでは先読みの記憶を使い回さない
    const memo = hv.memo;
    hv.memo = new Map();
    const next = discardRows(ctx, countKinds(hand), [...melds, meld], hand.filter((t) => !banned.includes(kindOf(t))));
    hv.memo = memo;
    hv.handReds = saved;
    next.sort((x, y) => y.ev - x.ev);
    const b = next[0];
    rows.push({ ...b, ev: b.ev - Math.max(0, b.ev) * (1 - TUNE.callRate), action: a, then: b.tile, note: b.shanten < s0 ? '' : '向聴は進まない' });
  }
  return rows;
}
