// 手の将来性。残りツモ回数ごとの和了率と期待打点を、有効牌を引いていく先読みで計算する。
import { kindOf, isRed, isYaochu, doraFromIndicator } from '../model/tiles.js';
import { shanten } from '../model/shanten.js';
import { evaluateWin, ronPoints, tsumoPoints } from '../model/score.js';

const TILE_RON = [1, 1, 0.9, 0.72, 0.66, 0.72, 0.9, 1, 1];
export const DEEP = 2; // この向聴数までは先読み、それより遠い手は近似式

export const REFINE = { rate: 0.4, typical: [0, 26, 52, 75, 90, 100, 110], far: 0.45, trust: 0.5, block: 2200 };
// block: 自分が和了すると他家の和了を防げる分の価値（点）。v に含める。trust: 近似式の割引

export class HandValue {
  constructor(view, unseen, survive) {
    this.view = view;
    this.unseen = unseen;
    this.total = Math.max(1, unseen.reduce((a, b) => a + b, 0));
    this.T = Math.max(0, Math.min(18, Math.ceil(view.remaining / 4)));
    this.deep = DEEP;
    this.survive = survive; // 1巡のあいだ誰も和了しない確率
    this.doras = view.indicators.map((t) => doraFromIndicator(kindOf(t)));
    this.dealer = view.seat === view.dealer;
    this.river = new Set(view.rivers[view.seat].map((r) => kindOf(r.tile)));
    this.handReds = new Set(view.hand.filter(isRed).map(kindOf));
    this.memo = new Map();
  }

  sh(c, melds) {
    return shanten(c, melds.length);
  }

  bonus(c, melds) {
    let red = 0, dora = 0;
    for (const k of this.handReds) if (c[k]) red++;
    for (const m of melds) for (const t of m.tiles) { if (isRed(t)) red++; if (this.doras.length) for (const d of this.doras) if (kindOf(t) === d) dora++; }
    for (const d of this.doras) dora += c[d];
    return { red, dora };
  }

  waits(c, melds) {
    const out = [];
    for (let k = 0; k < 34; k++) {
      if (c[k] >= 4) continue;
      c[k]++;
      if (this.sh(c, melds) === -1) out.push(k);
      c[k]--;
    }
    return out;
  }

  // 聴牌形（3n+1枚）の評価。mode: 'riichi' | 'dama'
  tenpai(c, melds, mode, waits = this.waits(c, melds)) {
    const { view, T } = this;
    const furiten = waits.some((k) => this.river.has(k));
    const riichi = mode === 'riichi' ? 1 : 0;
    let p = 0, pv = 0;
    const detail = [];
    for (const k of waits) {
      const rem = this.unseen[k];
      if (!rem) { detail.push({ kind: k, rem, ron: 0, tsumo: 0 }); continue; }
      c[k]++;
      const { red, dora } = this.bonus(c, melds);
      const base = { counts: c, melds, win: k, seatWind: view.seatWinds[view.seat], roundWind: view.roundWind, riichi, red, dora, ura: 0 };
      const value = (tsumo) => {
        const at = (ura) => {
          const r = evaluateWin({ ...base, tsumo, ura });
          if (!r) return 0;
          return (tsumo ? tsumoPoints(r.base, this.dealer).total : ronPoints(r.base, this.dealer)) + view.honba * 300 + view.sticks * 1000;
        };
        return riichi ? at(0) * 0.62 + at(1) * 0.38 : at(0); // 一発・裏ドラの見込み
      };
      const vt = value(true), vr = furiten ? 0 : value(false);
      c[k]--;
      const pt = vt ? rem / this.total : 0;
      const ease = (riichi ? 0.72 : 1.15) * (k >= 27 ? 1.35 : TILE_RON[k % 9]);
      const pr = vr ? (rem / this.total) * ease : 0;
      p += pt + pr;
      pv += pt * (vt + REFINE.block) + pr * (vr + REFINE.block);
      detail.push({ kind: k, rem, ron: vr, tsumo: vt });
    }
    p = Math.min(0.9, p);
    const w = new Float64Array(T + 1), v = new Float64Array(T + 1);
    v[0] = 900; // 流局時の聴牌料
    for (let t = 1; t <= T; t++) {
      w[t] = p + (1 - p) * this.survive * w[t - 1];
      v[t] = pv + (1 - p) * this.survive * v[t - 1];
    }
    return { w, v, waits: detail, furiten };
  }

  // 3n+1 枚の手の評価
  eval(c, melds, s = this.sh(c, melds)) {
    const key = String.fromCharCode(melds.length, ...c);
    const hit = this.memo.get(key);
    if (hit) return hit;
    let r;
    if (s <= 0) {
      const waits = this.waits(c, melds);
      r = this.tenpai(c, melds, 'dama', waits);
      if (this.view.remaining >= 4 && this.view.scores[this.view.seat] >= 1000 && melds.every((m) => m.type === 'ankan')) {
        const q = this.tenpai(c, melds, 'riichi', waits);
        if (q.v[this.T] > r.v[this.T]) r = q;
      }
    } else if (s <= this.deep) r = this.search(c, melds, s);
    else r = this.estimate(c, melds, s);
    this.memo.set(key, r);
    return r;
  }

  search(c, melds, s) {
    const { T, unseen, total } = this;
    const w = new Float64Array(T + 1), v = new Float64Array(T + 1);
    // 鳴いている手は他家の捨て牌からも進む
    const speed = melds.some((m) => m.type !== 'ankan') ? 1.7 : 1.3;
    const branches = [];
    let sum = 0;
    for (let k = 0; k < 34; k++) {
      if (!unseen[k] || c[k] >= 4) continue;
      c[k]++;
      if (this.sh(c, melds) < s) {
        const bw = new Float64Array(T + 1), bv = new Float64Array(T + 1).fill(-1);
        for (let d = 0; d < 34; d++) {
          if (!c[d] || d === k) continue;
          c[d]--;
          if (this.sh(c, melds) === s - 1) {
            const e = this.eval(c, melds, s - 1);
            for (let t = 0; t <= T; t++) if (e.v[t] > bv[t]) { bv[t] = e.v[t]; bw[t] = e.w[t]; }
          }
          c[d]++;
        }
        const p = Math.min(1, (unseen[k] / total) * speed);
        if (bv[0] >= 0) { branches.push([p, bw, bv]); sum += p; }
      }
      c[k]--;
    }
    // 受け入れが狭い手も、手変わりでだんだん普通の広さに近づく
    const wide = REFINE.rate * Math.max(0, REFINE.typical[s] / total * speed - sum);
    const scale = sum > 0 ? Math.min(0.95, sum + wide) / sum : 1;
    const stay = 1 - sum * scale;
    for (let t = 1; t <= T; t++) {
      let a = stay * w[t - 1], b = stay * v[t - 1];
      for (const [p, bw, bv] of branches) { a += p * scale * bw[t - 1]; b += p * scale * bv[t - 1]; }
      w[t] = a * this.survive;
      v[t] = b * this.survive;
    }
    return { w, v };
  }

  // 遠い手: 受け入れ枚数・打点の種・役の見込みからの近似
  estimate(c, melds, s) {
    const { T, unseen, view } = this;
    let acc = 0;
    for (let k = 0; k < 34; k++) {
      if (!unseen[k] || c[k] >= 4) continue;
      c[k]++;
      if (this.sh(c, melds) < s) acc += unseen[k];
      c[k]--;
    }
    acc += REFINE.rate * Math.max(0, REFINE.typical[s] - acc);
    const open = melds.some((m) => m.type !== 'ankan');
    const yakuhai = (k) => (k >= 31 ? 1 : 0) + (k === 27 + view.roundWind ? 1 : 0) + (k === 27 + view.seatWinds[view.seat] ? 1 : 0);
    let han = open ? 0 : 1.6, yaku = open ? 0 : 1, shape = 0;
    const suit = [0, 0, 0, 0];
    let yaochu = 0, tiles = 0;
    for (let k = 0; k < 34; k++) {
      if (!c[k]) continue;
      tiles += c[k];
      suit[k >= 27 ? 3 : (k / 9) | 0] += c[k];
      if (isYaochu(k)) yaochu += c[k];
      const y = yakuhai(k);
      if (y && c[k] >= 3) { han += y; yaku = 1; } else if (y && c[k] === 2 && unseen[k]) { han += y * 0.5; yaku = Math.max(yaku, 0.55); } else if (y && unseen[k] >= 2) shape += 0.5 * y;
      if (k < 27) {
        const r = k % 9;
        shape += [0, 0.5, 1.1, 1.3, 1.4, 1.3, 1.1, 0.5, 0][r];
        if (r < 8 && c[k + 1]) shape += 1.2;
        if (r < 7 && c[k + 2]) shape += 0.6;
      }
    }
    const meldYaochu = melds.some((m) => isYaochu(m.kind) || (m.type === 'chi' && m.kind % 9 === 6));
    for (const m of melds) {
      suit[m.kind >= 27 ? 3 : (m.kind / 9) | 0] += 3;
      if (m.type !== 'chi' && yakuhai(m.kind)) { han += yakuhai(m.kind); yaku = 1; }
    }
    if (!meldYaochu && yaochu <= 2) { han += [1, 0.8, 0.5][yaochu]; yaku = Math.max(yaku, [1, 0.85, 0.6][yaochu]); }
    const flush = Math.max(suit[0], suit[1], suit[2]) + suit[3];
    if (flush >= 10) { han += (flush - 9) * 0.6; yaku = Math.max(yaku, (flush - 9) * 0.22); }
    const { red, dora } = this.bonus(c, melds);
    han += red + dora;
    const value = Math.min(12000, 1000 * 1.75 ** han) * (this.dealer ? 1.5 : 1) + view.honba * 300 + view.sticks * 1000;
    const r = { w: new Float64Array(T + 1), v: new Float64Array(T + 1) };
    // 係数は3向聴を厳密に先読みした結果（約2700手牌）への回帰。1向聴遠くなるごとに約半分とみなす
    const typical = Math.exp(4.61 + 0.495 * Math.log(value)) * (1 + 0.012 * shape);
    const far = REFINE.trust * Math.pow(REFINE.far, s - 3) * (open ? 1.8 : 1) * Math.min(1, yaku);
    for (let t = 1; t <= T; t++) {
      r.w[t] = Math.min(0.5, far * Math.exp(-7.066 + 0.654 * Math.log(t) + 1.34 * Math.log(acc) + 0.614 * t * Math.log(this.survive) - 20.7 / t));
      r.v[t] = r.w[t] * (typical + REFINE.block) + 40;
    }
    return r;
  }
}
