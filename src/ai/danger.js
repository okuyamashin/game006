// 守備の読み。相手の公開情報だけから「聴牌していそうか」「この牌は当たりそうか」「当たったら何点か」を見積もる。
import { kindOf, isRed, isYaochu, doraFromIndicator } from '../model/tiles.js';

export function unseenCounts(view) {
  const u = new Array(34).fill(4);
  for (const t of view.hand) u[kindOf(t)]--;
  for (const ms of view.melds) for (const m of ms) for (const t of m.tiles) u[kindOf(t)]--;
  for (const r of view.rivers) for (const d of r) if (!d.called) u[kindOf(d.tile)]--;
  for (const t of view.indicators) u[kindOf(t)]--;
  if (view.pending?.kind === 'kakan') u[kindOf(view.pending.tile)]--;
  return u;
}

const TENPAI = [ // 副露数ごとの [巡目, 聴牌率]
  [[4, 0.01], [8, 0.05], [12, 0.13], [18, 0.28]],
  [[4, 0.04], [8, 0.16], [12, 0.34], [18, 0.5]],
  [[4, 0.12], [8, 0.35], [12, 0.58], [18, 0.72]],
  [[4, 0.4], [8, 0.65], [12, 0.82], [18, 0.9]],
  [[1, 0.95], [18, 1]],
];
function lerp(table, x) {
  if (x <= table[0][0]) return table[0][1] * Math.max(0.2, x / table[0][0]);
  for (let i = 1; i < table.length; i++) {
    const [x0, y0] = table[i - 1], [x1, y1] = table[i];
    if (x <= x1) return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
  }
  return table.at(-1)[1];
}

export function readOpponents(view, unseen = unseenCounts(view)) {
  const doras = view.indicators.map((t) => doraFromIndicator(kindOf(t)));
  const out = [];
  for (let d = 1; d < 4; d++) {
    const seat = (view.seat + d) % 4;
    const river = view.rivers[seat], melds = view.melds[seat], opened = melds.filter((m) => m.type !== 'ankan');
    const dealer = seat === view.dealer, riichi = !!view.riichi[seat];
    const turn = Math.max(1, river.length);
    const tenpai = riichi ? 1 : lerp(TENPAI[opened.length], turn);

    const tiles = melds.flatMap((m) => m.tiles);
    let han = tiles.filter(isRed).length;
    for (const t of tiles) for (const x of doras) if (kindOf(t) === x) han++;
    for (const m of melds) if (m.type !== 'chi') {
      if (m.kind >= 31) han++;
      if (m.kind === 27 + view.roundWind) han++;
      if (m.kind === 27 + view.seatWinds[seat]) han++;
    }
    // 染め手の気配: 2副露以上が1色と字牌だけ
    let flush = -1;
    const suits = new Set(melds.filter((m) => m.kind < 27).map((m) => (m.kind / 9) | 0));
    if (opened.length >= 2 && suits.size === 1) {
      const s = [...suits][0];
      const thrown = river.filter((r) => kindOf(r.tile) < 27 && ((kindOf(r.tile) / 9) | 0) === s).length;
      if (thrown <= turn * 0.2) flush = s;
    }
    let loss = riichi ? 5700 * 1.25 ** han : opened.length ? [2000, 3200, 5200, 8000, 8000, 11000, 12000, 16000][Math.min(7, han + (flush >= 0 ? 2 : 0))] : 4000;
    if (dealer) loss *= 1.45;
    loss = Math.round(loss + view.honba * 300);

    const safe = new Set([...river.map((r) => kindOf(r.tile)), ...view.passed[seat]]);
    out.push({ seat, riichi, tenpai, loss, flush, safe, rates: dealInRates(safe, unseen, flush, doras), dealer, opened: opened.length });
  }
  return out;
}

// 聴牌している相手に各牌が当たる確率。ありえる待ちの形を、見えていない牌の枚数で重み付けして数える。
// 筋（フリテンで否定される両面）も壁（残り枚数0）もここから自然に出てくる。
function dealInRates(safe, u, flush, doras) {
  const hit = new Array(34).fill(0);
  let total = 0;
  const color = (k) => flush < 0 ? 1 : k >= 27 ? 1.5 : ((k / 9) | 0) === flush ? 2.5 : 0.35;
  const add = (kinds, w) => {
    if (!(w > 0) || kinds.some((k) => safe.has(k))) return;
    total += w;
    for (const k of kinds) hit[k] += w;
  };
  for (let s = 0; s < 27; s += 9) for (let r = 0; r < 8; r++) {
    const a = s + r;
    if (r === 0) add([a + 2], u[a] * u[a + 1] * 0.45 * color(a)); // 辺張
    else if (r === 7) add([a - 1], u[a] * u[a + 1] * 0.45 * color(a));
    else add([a - 1, a + 2], u[a] * u[a + 1] * color(a));
    if (r < 7) add([a + 1], u[a] * u[a + 2] * 0.32 * color(a)); // 嵌張
  }
  for (let k = 0; k < 34; k++) {
    const c = color(k), popular = isYaochu(k) ? 1.5 : 0.8;
    add([k], (u[k] * (u[k] - 1) / 2) * 1.0 * popular * c); // 双碰（片側）
    add([k], u[k] * 0.35 * popular * c); // 単騎
  }
  // 双碰は待ちが2種あるので分母は半分ずつ数えたことになり、概ね釣り合う
  return hit.map((h, k) => {
    if (safe.has(k) || !total) return 0;
    return Math.min(0.4, (h / total) * (doras.includes(k) ? 1.25 : 1));
  });
}

export function dangerReason(o, k, unseen) {
  if (o.safe.has(k)) return '現物・通過牌';
  if (k >= 27) return unseen[k] === 0 ? '字牌（単騎のみ）' : `字牌（残り${unseen[k]}枚）`;
  const r = k % 9, sides = [];
  if (r >= 3) sides.push([k - 3, k - 2, k - 1]);
  if (r <= 5) sides.push([k + 3, k + 1, k + 2]);
  const dead = sides.map(([far, a, b]) => o.safe.has(far) ? '筋' : !unseen[a] || !unseen[b] ? '壁' : '');
  if (dead.every(Boolean)) return dead.includes('壁') ? (dead.includes('筋') ? '筋・壁' : '壁') : '筋';
  return dead.some(Boolean) ? '片筋' : '無筋';
}
