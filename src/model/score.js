// 役と点数。
import { isYaochu } from './tiles.js';
import { shantenChiitoi, shantenKokushi } from './shanten.js';

const DRAGON_NAMES = { 31: '白', 32: '發', 33: '中' };
const WINDS = '東南西北';
const GREEN = new Set([19, 20, 21, 23, 25, 32]);

function decompose(counts, sets) {
  const c = counts.slice();
  const out = [];
  const groups = [];
  const rec = (i, pair) => {
    while (i < 34 && !c[i]) i++;
    if (i === 34) {
      if (groups.length === sets) out.push({ pair, groups: groups.slice() });
      return;
    }
    if (groups.length === sets) return;
    if (c[i] >= 3) {
      c[i] -= 3; groups.push({ t: 'tri', k: i });
      rec(i, pair);
      groups.pop(); c[i] += 3;
    }
    if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) {
      c[i]--; c[i + 1]--; c[i + 2]--; groups.push({ t: 'run', k: i });
      rec(i, pair);
      groups.pop(); c[i]++; c[i + 1]++; c[i + 2]++;
    }
  };
  for (let p = 0; p < 34; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2; rec(0, p); c[p] += 2;
  }
  return out;
}

export function basePoints(han, fu, yakuman = 0) {
  if (yakuman) return 8000 * yakuman;
  if (han >= 13) return 8000;
  if (han >= 11) return 6000;
  if (han >= 8) return 4000;
  if (han >= 6) return 3000;
  if (han >= 5) return 2000;
  return Math.min(2000, fu * 2 ** (han + 2));
}

export function limitName(han, fu, yakuman = 0) {
  if (yakuman) return yakuman > 1 ? `${yakuman}倍役満` : '役満';
  const b = basePoints(han, fu);
  return b >= 8000 ? '数え役満' : b >= 6000 ? '三倍満' : b >= 4000 ? '倍満' : b >= 3000 ? '跳満' : b >= 2000 ? '満貫' : '';
}

const up100 = (x) => Math.ceil(x / 100) * 100;
export const ronPoints = (base, dealer) => up100(base * (dealer ? 6 : 4));
export const tsumoPoints = (base, dealer) => dealer
  ? { fromDealer: 0, fromOther: up100(base * 2), total: up100(base * 2) * 3 }
  : { fromDealer: up100(base * 2), fromOther: up100(base), total: up100(base * 2) + up100(base) * 2 };

/**
 * 和了の評価。役なし・和了形でないときは null。
 * w: { counts(和了牌込みの門前部分), melds:[{type,kind}], win(kind), tsumo, seatWind(0-3), roundWind(0-3),
 *      riichi(0|1|2), ippatsu, rinshan, chankan, last, first, dora, red, ura }
 * meld.type: chi | pon | minkan | kakan | ankan
 */
export function evaluateWin(w) {
  const { counts, melds, win, tsumo } = w;
  const closed = melds.every((m) => m.type === 'ankan');
  const seat = 27 + w.seatWind, round = 27 + w.roundWind;
  const all = counts.slice();
  for (const m of melds) {
    if (m.type === 'chi') { all[m.kind]++; all[m.kind + 1]++; all[m.kind + 2]++; } else all[m.kind] += 3;
  }

  // 面子の取り方によらない役
  const common = [];
  if (w.riichi === 2) common.push(['ダブル立直', 2]); else if (w.riichi) common.push(['立直', 1]);
  if (w.riichi && w.ippatsu) common.push(['一発', 1]);
  if (closed && tsumo) common.push(['門前清自摸和', 1]);
  if (w.rinshan) common.push(['嶺上開花', 1]);
  if (w.chankan) common.push(['槍槓', 1]);
  if (w.last && !w.rinshan) common.push([tsumo ? '海底摸月' : '河底撈魚', 1]);

  let hasHonor = false, hasSimple = false, hasTerminal = false, green = true, suits = 0;
  for (let k = 0; k < 34; k++) {
    if (!all[k]) continue;
    if (k >= 27) hasHonor = true;
    else { suits |= 1 << ((k / 9) | 0); if (isYaochu(k)) hasTerminal = true; else hasSimple = true; }
    if (!GREEN.has(k)) green = false;
  }
  if (!hasHonor && !hasTerminal) common.push(['断幺九', 1]);
  const oneSuit = suits === 1 || suits === 2 || suits === 4;
  if (oneSuit) common.push(hasHonor ? ['混一色', closed ? 3 : 2] : ['清一色', closed ? 6 : 5]);

  const ymCommon = [];
  if (w.first && tsumo) ymCommon.push([w.seatWind === 0 ? '天和' : '地和', 1]);
  if (!suits) ymCommon.push(['字一色', 1]);
  if (!hasHonor && !hasSimple) ymCommon.push(['清老頭', 1]);
  if (green) ymCommon.push(['緑一色', 1]);

  let best = null;
  const consider = (yaku, fu, yms) => {
    let r;
    if (yms.length) {
      r = { yakuman: yms.length, han: 13 * yms.length, fu, yaku: yms.map(([name]) => ({ name, han: 13 })) };
    } else {
      let han = yaku.reduce((s, y) => s + y[1], 0);
      if (!han) return;
      const list = yaku.map(([name, h]) => ({ name, han: h }));
      for (const [name, h] of [['ドラ', w.dora], ['赤ドラ', w.red], ['裏ドラ', w.ura]]) if (h) { list.push({ name, han: h }); han += h; }
      r = { yakuman: 0, han, fu, yaku: list };
    }
    r.base = basePoints(r.han, fu, r.yakuman);
    if (!best || r.base > best.base || (r.base === best.base && (r.han > best.han || (r.han === best.han && r.fu > best.fu)))) best = r;
  };

  if (!melds.length) {
    if (shantenKokushi(counts) === -1) {
      consider([], 30, [['国士無双', 1], ...ymCommon.filter(([n]) => n === '天和' || n === '地和')]);
      return best;
    }
    if (shantenChiitoi(counts) === -1) {
      const y = [...common, ['七対子', 2]];
      if (!hasSimple) y.push(['混老頭', 2]);
      consider(y, 25, ymCommon);
    }
  }

  const fixed = melds.map((m) => ({
    t: m.type === 'chi' ? 'run' : m.type === 'pon' ? 'tri' : 'kan', k: m.kind, open: m.type !== 'ankan', meld: true,
  }));
  for (const d of decompose(counts, 4 - melds.length)) {
    const spots = d.pair === win ? [-1] : [];
    const tried = new Set();
    d.groups.forEach((g, i) => {
      const has = g.t === 'tri' ? g.k === win : win < 27 && win >= g.k && win <= g.k + 2;
      const id = g.t + g.k;
      if (has && !tried.has(id)) { tried.add(id); spots.push(i); }
    });
    for (const spot of spots) {
      const gs = d.groups.map((g, i) => ({ ...g, open: false, wait: i === spot }));
      if (spot >= 0 && !tsumo && gs[spot].t === 'tri') gs[spot].open = true;
      const G = gs.concat(fixed);
      const runs = G.filter((g) => g.t === 'run');
      const tris = G.filter((g) => g.t !== 'run');
      const y = common.slice();
      const ym = ymCommon.slice();

      let ryanmen = false, waitFu = 0;
      if (spot === -1) waitFu = 2;
      else if (gs[spot].t === 'run') {
        const off = win - gs[spot].k, r = gs[spot].k % 9;
        if (off === 1 || (off === 2 && r === 0) || (off === 0 && r === 6)) waitFu = 2; else ryanmen = true;
      }
      const pairFu = (d.pair >= 31 ? 2 : 0) + (d.pair === seat ? 2 : 0) + (d.pair === round ? 2 : 0);
      const pinfu = closed && runs.length === 4 && !pairFu && ryanmen;
      let fu;
      if (pinfu) { y.push(['平和', 1]); fu = tsumo ? 20 : 30; } else {
        fu = 20 + waitFu + pairFu + (tsumo ? 2 : closed ? 10 : 0);
        for (const g of tris) fu += 2 * (isYaochu(g.k) ? 2 : 1) * (g.open ? 1 : 2) * (g.t === 'kan' ? 4 : 1);
        fu = Math.max(30, Math.ceil(fu / 10) * 10);
      }

      for (const g of tris) {
        if (g.k >= 31) y.push([`役牌 ${DRAGON_NAMES[g.k]}`, 1]);
        if (g.k === round) y.push([`場風 ${WINDS[w.roundWind]}`, 1]);
        if (g.k === seat) y.push([`自風 ${WINDS[w.seatWind]}`, 1]);
      }
      const hasRun = (k) => runs.some((g) => g.k === k);
      const hasTri = (k) => tris.some((g) => g.k === k);
      if (closed) {
        const m = new Map();
        for (const g of runs) m.set(g.k, (m.get(g.k) || 0) + 1);
        let pairs = 0;
        for (const n of m.values()) pairs += n >> 1;
        if (pairs === 2) y.push(['二盃口', 3]); else if (pairs === 1) y.push(['一盃口', 1]);
      }
      for (let r = 0; r < 7; r++) if (hasRun(r) && hasRun(r + 9) && hasRun(r + 18)) y.push(['三色同順', closed ? 2 : 1]);
      for (let r = 0; r < 9; r++) if (hasTri(r) && hasTri(r + 9) && hasTri(r + 18)) y.push(['三色同刻', 2]);
      for (let s = 0; s < 27; s += 9) if (hasRun(s) && hasRun(s + 3) && hasRun(s + 6)) y.push(['一気通貫', closed ? 2 : 1]);
      const outside = isYaochu(d.pair) && G.every((g) => g.t === 'run' ? g.k % 9 === 0 || g.k % 9 === 6 : isYaochu(g.k));
      if (outside && runs.length) y.push(hasHonor ? ['混全帯幺九', closed ? 2 : 1] : ['純全帯幺九', closed ? 3 : 2]);
      if (!hasSimple) y.push(['混老頭', 2]);
      if (tris.length === 4) y.push(['対々和', 2]);
      const anko = tris.filter((g) => !g.open).length;
      if (anko === 3) y.push(['三暗刻', 2]);
      if (anko === 4) ym.push(['四暗刻', 1]);
      const kans = tris.filter((g) => g.t === 'kan').length;
      if (kans === 3) y.push(['三槓子', 2]);
      if (kans === 4) ym.push(['四槓子', 1]);
      const dr = tris.filter((g) => g.k >= 31).length;
      if (dr === 3) ym.push(['大三元', 1]); else if (dr === 2 && d.pair >= 31) y.push(['小三元', 2]);
      const wd = tris.filter((g) => g.k >= 27 && g.k < 31).length;
      if (wd === 4) ym.push(['大四喜', 1]); else if (wd === 3 && d.pair >= 27 && d.pair < 31) ym.push(['小四喜', 1]);
      if (!melds.length && oneSuit && !hasHonor) {
        const s = suits === 1 ? 0 : suits === 2 ? 9 : 18;
        let ok = true;
        for (let r = 0; r < 9; r++) if (counts[s + r] < (r === 0 || r === 8 ? 3 : 1)) ok = false;
        if (ok) ym.push(['九蓮宝燈', 1]);
      }
      consider(y, fu, ym);
    }
  }
  return best;
}
