// 自分の手から狙える役・点数・当たり牌の残りを調べる。
//   yakuRoutes(view, hand)  役ごとに「あと何枚」「どの牌が必要で何枚残っているか」
//   winningHands(view, hand) 聴牌・1向聴のとき、実際にできあがる和了形の役と点数
import { kindOf, isRed, isYaochu, countKinds, kindName, doraFromIndicator } from '../model/tiles.js';
import { shanten, waitsOf, shantenChiitoi, shantenKokushi } from '../model/shanten.js';
import { evaluateWin, ronPoints, tsumoPoints, basePoints } from '../model/score.js';
import { unseenCounts } from './danger.js';

const INF = 99;
const any = () => true, none = () => false;

// 使ってよい順子・刻子・雀頭を rule で絞って、sets 面子 + 雀頭に足りない枚数を求める
const cache = new Map();
function table(c, o, len, rule) {
  let key = rule.id + ':' + o + ':';
  for (let i = 0; i < len; i++) key += c[o + i];
  const hit = cache.get(key);
  if (hit) return hit;
  let cur = new Uint8Array(90).fill(INF);
  cur[0] = 0;
  for (let i = 0; i < len; i++) {
    const nxt = new Uint8Array(90).fill(INF), have = c[o + i], kind = o + i;
    const runs = len === 9 && i <= 6 && rule.run(kind) ? 2 : 0, tris = rule.tri(kind) ? 1 : 0, pairs = rule.pair(kind) ? 1 : 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let p = 0; p < 2; p++) for (let k = 0; k < 5; k++) {
      const v = cur[(a * 3 + b) * 10 + p * 5 + k];
      if (v >= INF) continue;
      for (let r = 0; r <= runs && k + r <= 4; r++) for (let t = 0; t <= tris && k + r + t <= 4; t++) for (let q = 0; q <= pairs && q + p < 2; q++) {
        const use = a + b + r + 3 * t + 2 * q;
        if (use > 4) continue;
        const j = (b * 3 + r) * 10 + (p + q) * 5 + k + r + t, cost = v + Math.max(0, use - have);
        if (cost < nxt[j]) nxt[j] = cost;
      }
    }
    cur = nxt;
  }
  const out = cur.slice(0, 10);
  if (cache.size > 60000) cache.clear();
  cache.set(key, out);
  return out;
}
function restricted(c, sets, rule) {
  let acc = null;
  for (const [o, len] of [[0, 9], [9, 9], [18, 9], [27, 7]]) {
    const x = table(c, o, len, rule);
    if (!acc) { acc = x; continue; }
    const r = new Uint8Array(10).fill(INF);
    for (let i = 0; i <= sets; i++) for (let j = 0; i + j <= sets; j++) {
      r[i + j] = Math.min(r[i + j], acc[i] + x[j]);
      r[5 + i + j] = Math.min(r[5 + i + j], acc[5 + i] + x[j], acc[i] + x[5 + j]);
    }
    acc = r;
  }
  return acc[5 + sets];
}

const ALL = { id: 'all', run: any, tri: any, pair: any };
const simple = (k) => !isYaochu(k);
const groupTiles = (g) => (g.t === 'run' ? [g.k, g.k + 1, g.k + 2] : g.t === 'pair' ? [g.k, g.k] : [g.k, g.k, g.k]);

function definitions(view) {
  const yakuhai = (k) => (k >= 31 ? 1 : 0) + (k === 27 + view.roundWind ? 1 : 0) + (k === 27 + view.seatWinds[view.seat] ? 1 : 0);
  const pinfu = { id: `pinfu${view.roundWind}${view.seatWinds[view.seat]}`, run: any, tri: none, pair: (k) => !yakuhai(k) };
  const defs = [
    { name: '立直', note: '鳴かずに聴牌して宣言。どんな形でも役になる', han: [1, 0], rule: ALL, riichi: true },
    { name: '平和', note: '全部が順子で、雀頭は役牌以外、両面待ち', han: [1, 0], rule: pinfu, fu: 30 },
    { name: '断幺九', note: '2〜8の数牌だけで作る', han: [1, 1], rule: { id: 'tanyao', run: (k) => k % 9 >= 1 && k % 9 <= 5, tri: simple, pair: simple } },
    { name: '対々和', note: '全部を刻子（同じ牌3枚）で作る', han: [2, 2], rule: { id: 'toitoi', run: none, tri: any, pair: any }, fu: 40 },
    { name: '混全帯幺九', note: '全部の面子と雀頭に1・9・字牌が入る', han: [2, 1], rule: { id: 'chanta', run: (k) => k % 9 === 0 || k % 9 === 6, tri: isYaochu, pair: isYaochu } },
    { name: '純全帯幺九', note: '全部の面子と雀頭に1か9が入る', han: [3, 2], rule: { id: 'junchan', run: (k) => k % 9 === 0 || k % 9 === 6, tri: (k) => k < 27 && isYaochu(k), pair: (k) => k < 27 && isYaochu(k) } },
    { name: '七対子', note: '2枚組を7種類集める', han: [2, 0], special: (c) => shantenChiitoi(c) + 1, uses: any, fu: 25 },
    { name: '国士無双', note: '1・9・字牌13種を全部集める', han: [13, 0], special: (c) => shantenKokushi(c) + 1, uses: isYaochu, yakuman: true },
    { name: '大三元', note: '白・發・中を全部刻子にする', han: [13, 13], rule: ALL, fixed: [31, 32, 33].map((k) => ({ t: 'tri', k })), yakuman: true },
  ];
  for (let k = 27; k < 34; k++) if (yakuhai(k)) defs.push({ name: `役牌 ${kindName(k)}`, note: '3枚そろえるだけで役になる。鳴いてもよい', han: [yakuhai(k), yakuhai(k)], rule: ALL, fixed: [{ t: 'tri', k }] });
  for (let s = 0; s < 3; s++) {
    const inSuit = (k) => ((k / 9) | 0) === s, name = ['萬子', '筒子', '索子'][s];
    defs.push({ name: `混一色（${name}）`, note: `${name}と字牌だけで作る`, han: [3, 2], rule: { id: 'hon' + s, run: inSuit, tri: (k) => k >= 27 || inSuit(k), pair: (k) => k >= 27 || inSuit(k) } });
    defs.push({ name: `清一色（${name}）`, note: `${name}だけで作る`, han: [6, 5], rule: { id: 'chin' + s, run: inSuit, tri: (k) => k < 27 && inSuit(k), pair: (k) => k < 27 && inSuit(k) } });
    defs.push({ family: 'ittsu', name: `一気通貫（${name}）`, note: `${name}で123・456・789をそろえる`, han: [2, 1], rule: ALL, fixed: [0, 3, 6].map((r) => ({ t: 'run', k: s * 9 + r })) });
  }
  for (let r = 0; r < 7; r++) defs.push({ family: 'sanshoku', name: `三色同順（${r + 1}${r + 2}${r + 3}）`, note: '萬子・筒子・索子で同じ数字の順子をそろえる', han: [2, 1], rule: ALL, fixed: [0, 9, 18].map((o) => ({ t: 'run', k: o + r })) });
  for (let k = 0; k < 27; k++) if (k % 9 <= 6) defs.push({ family: 'iipeiko', name: '一盃口', note: '同じ順子を2組作る', han: [1, 0], rule: ALL, fixed: [{ t: 'run', k }, { t: 'run', k }] });
  return defs;
}

// 鳴いた面子と両立するか。両立するなら、残りの面子数と未完成の固定面子を返す
function fit(def, melds) {
  if (def.special) return melds.length ? null : { sets: 4, fixed: [] };
  const fixed = (def.fixed || []).slice();
  for (const m of melds) {
    const run = m.type === 'chi';
    const i = fixed.findIndex((g) => g.k === m.kind && (g.t === 'run') === run);
    if (i >= 0) fixed.splice(i, 1);
    else if (!(run ? def.rule.run(m.kind) : def.rule.tri(m.kind))) return null;
  }
  const sets = 4 - melds.length - fixed.length;
  return sets < 0 ? null : { sets, fixed };
}
function distance(def, c, f) {
  if (def.special) return def.special(c);
  if (!f.fixed.length) return restricted(c, f.sets, def.rule);
  const rest = c.slice();
  let lack = 0;
  for (const g of f.fixed) for (const k of groupTiles(g)) { if (rest[k] > 0) rest[k]--; else lack++; }
  return lack + restricted(rest, f.sets, def.rule);
}

const doraKinds = (view) => view.indicators.map((t) => doraFromIndicator(kindOf(t)));

export function yakuRoutes(view, hand = view.hand) {
  const c = countKinds(hand), melds = view.melds[view.seat], unseen = unseenCounts(view);
  const closed = melds.every((m) => m.type === 'ankan'), dealer = view.seat === view.dealer;
  const fastest = Math.max(1, shanten(c, melds.length) + 1);
  const doras = doraKinds(view), owned = [...hand, ...melds.flatMap((m) => m.tiles)];
  const best = new Map();
  for (const def of definitions(view)) {
    const han = def.han[closed ? 0 : 1];
    if (!han) continue;
    const f = fit(def, melds);
    if (!f) continue;
    // 固定した牌が場に出尽くしていたら作れない
    if (f.fixed.length) {
      const need = {};
      for (const g of f.fixed) for (const k of groupTiles(g)) need[k] = (need[k] || 0) + 1;
      if (Object.entries(need).some(([k, n]) => c[k] + unseen[k] < n)) continue;
    }
    const d = distance(def, c, f);
    if (d > Math.min(6, fastest + (def.yakuman ? 1 : 2))) continue;
    const key = def.family || def.name, prev = best.get(key);
    if (!prev || d < prev.distance) best.set(key, { def, f, distance: d, han });
  }
  const out = [];
  for (const { def, f, distance: d, han } of best.values()) {
    const tiles = [];
    for (let k = 0; k < 34; k++) {
      if (!unseen[k] || c[k] >= 4) continue;
      c[k]++;
      if (distance(def, c, f) < d) tiles.push({ kind: k, rem: unseen[k] });
      c[k]--;
    }
    if (d > 0 && !tiles.length) continue;
    // 決まった牌が要る役（役牌・三色など）は、まだ持っていない分だけを取り出す
    const rest = c.slice(), key = new Map();
    for (const g of f.fixed) for (const k of groupTiles(g)) { if (rest[k] > 0) rest[k]--; else key.set(k, (key.get(k) || 0) + 1); }
    const uses = def.uses || ((k) => def.rule.pair(k) || def.rule.tri(k) || [k, k - 1, k - 2].some((x) => x >= 0 && x < 27 && x % 9 <= 6 && ((x / 9) | 0) === ((k / 9) | 0) && def.rule.run(x)));
    let dora = 0;
    for (const t of owned) if (uses(kindOf(t))) dora += (isRed(t) ? 1 : 0) + doras.filter((x) => x === kindOf(t)).length;
    const points = (h, fu) => ronPoints(basePoints(h, fu, def.yakuman ? 1 : 0), dealer);
    const base = han + dora, withRiichi = base + (closed && !def.riichi ? 1 : 0);
    out.push({
      name: def.name, note: def.note, han, dora, distance: d, tiles, fixed: f.fixed.length > 0, key: [...key].map(([kind, need]) => ({ kind, need, rem: unseen[kind] })), remaining: tiles.reduce((a, x) => a + x.rem, 0),
      callable: def.han[1] > 0, openHan: def.han[1], yakuman: !!def.yakuman,
      points: points(withRiichi, def.fu || (closed ? 40 : 30)),
      openPoints: closed && def.han[1] && !def.yakuman ? points(def.han[1] + dora, def.fu === 40 ? 40 : 30) : null,
    });
  }
  return out.sort((a, b) => a.distance - b.distance || b.han - a.han || b.remaining - a.remaining);
}

// 13枚換算の手を完成まで追い、できあがる形を役の組み合わせごとにまとめる
export function winningHands(view, hand = view.hand) {
  const melds = view.melds[view.seat], unseen = unseenCounts(view);
  const closed = melds.every((m) => m.type === 'ankan'), dealer = view.seat === view.dealer;
  const n = melds.length, full = countKinds(hand), doras = doraKinds(view);
  const s = shanten(full, n), reds = new Set(hand.filter(isRed).map(kindOf));
  const meldTiles = melds.flatMap((m) => m.tiles);
  const canRiichi = closed && (view.riichi[view.seat] || (view.remaining >= 4 && view.scores[view.seat] >= 1000));
  const furitenBy = new Set(view.rivers[view.seat].map((r) => kindOf(r.tile)));
  const seen = new Map();

  const finish = (c, w, weight, list) => {
    c[w]++;
    let red = 0, dora = 0;
    for (const k of reds) if (c[k]) red++;
    for (const t of meldTiles) { if (isRed(t)) red++; dora += doras.filter((d) => d === kindOf(t)).length; }
    for (const d of doras) dora += c[d];
    const base = { counts: c, melds, win: w, seatWind: view.seatWinds[view.seat], roundWind: view.roundWind, red, dora, ura: 0 };
    const riichi = view.riichi[view.seat] || (canRiichi ? 1 : 0);
    const ron = evaluateWin({ ...base, tsumo: false, riichi }), dama = evaluateWin({ ...base, tsumo: false, riichi: view.riichi[view.seat] });
    const tsumo = evaluateWin({ ...base, tsumo: true, riichi });
    c[w]--;
    list({ kind: w, weight, rem: unseen[w], ron: ron && { ...ron, points: ronPoints(ron.base, dealer) }, dama: dama && { ...dama, points: ronPoints(dama.base, dealer) }, tsumo: tsumo && { ...tsumo, points: tsumoPoints(tsumo.base, dealer).total } });
  };

  const explore = (c, sh, visit) => {
    if (sh === 0) {
      for (const w of waitsOf(c, n)) visit(c, w, unseen[w]);
      return;
    }
    for (let k = 0; k < 34; k++) {
      if (!unseen[k] || c[k] >= 4) continue;
      c[k]++;
      if (shanten(c, n) < sh) for (let d = 0; d < 34; d++) {
        if (!c[d] || d === k) continue;
        c[d]--;
        if (shanten(c, n) === 0) for (const w of waitsOf(c, n)) visit(c, w, unseen[k] * unseen[w]);
        c[d]++;
      }
      c[k]--;
    }
  };

  const fourteen = hand.length % 3 === 2;
  if (s < 0) return { shanten: s, waits: [], forms: [] };
  if (s > 1) return { shanten: s, waits: null, forms: [] };
  const waits = [];
  const visit = (c, w, weight) => {
    if (!weight && s > 0) return;
    const key = String.fromCharCode(w, ...c);
    if (seen.has(key)) return;
    seen.set(key, 1);
    finish(c, w, weight, (r) => {
      waits.push(r);
    });
  };
  if (fourteen) {
    for (let d = 0; d < 34; d++) {
      if (!full[d]) continue;
      full[d]--;
      if (shanten(full, n) === s) explore(full, s, visit);
      full[d]++;
    }
  } else explore(full, s, visit);

  const forms = new Map();
  let total = 0;
  for (const r of waits) {
    if (!r.weight) continue;
    const e = r.ron || r.tsumo;
    const names = e ? e.yaku.map((y) => y.name).filter((x) => !/ドラ|門前清自摸和/.test(x)) : [];
    const id = e ? names.join('・') || 'ツモのみ' : '役なし';
    const f = forms.get(id) || { name: id, weight: 0, low: Infinity, high: 0, han: 0, waits: new Map() };
    total += r.weight;
    f.weight += r.weight;
    if (e) { f.low = Math.min(f.low, e.points); f.high = Math.max(f.high, e.points); f.han = Math.max(f.han, e.han); }
    f.waits.set(r.kind, r.rem);
    forms.set(id, f);
  }
  const list = [...forms.values()].map((f) => ({ ...f, share: f.weight / total, low: f.high ? f.low : 0, waits: [...f.waits].map(([kind, rem]) => ({ kind, rem })) }))
    .sort((a, b) => b.share - a.share);
  return {
    shanten: s, forms: list, waits: s === 0 && !fourteen ? waits : null,
    furiten: s === 0 && !fourteen && (view.furiten || waits.some((w) => furitenBy.has(w.kind))),
  };
}

// 山と見えていない牌の枚数
export function tileBudget(view) {
  const unseen = unseenCounts(view), total = unseen.reduce((a, b) => a + b, 0);
  const others = view.handSizes.reduce((a, n, i) => a + (i === view.seat ? 0 : n), 0);
  return { unseen, total, wall: view.remaining, others, dead: total - others - view.remaining, draws: Math.ceil(view.remaining / 4), inWall: view.remaining / Math.max(1, total) };
}
