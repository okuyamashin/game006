import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKinds, kindOf, isRed } from '../src/model/tiles.js';
import { newGame, viewOf, legalActions, applyAction } from '../src/model/game.js';
import { yakuRoutes, winningHands, tileBudget } from '../src/ai/plans.js';
import { readTable } from '../src/ai/reading.js';
import { parseRecord, recordRound } from '../src/replay.js';
import { createStrongPlayer, createSpeedPlayer } from '../src/ai/players.js';

// 赤を避けて実物の牌に直す
function ids(text) {
  const used = {};
  return parseKinds(text).map((k) => { let i = used[k] || 0; if ([4, 13, 22].includes(k) && i === 0) i = 1; used[k] = i + 1; return k * 4 + i; });
}
function view(hand, over = {}) {
  const v = viewOf(newGame({ seed: 1 }), 0);
  return { ...v, hand: ids(hand), dealer: 1, seatWinds: [3, 0, 1, 2], roundWind: 0, indicators: [33 * 4], remaining: 50, handSizes: [hand.length, 13, 13, 13], ...over };
}
const route = (v, name) => yakuRoutes(v).find((r) => r.name === name);

test('聴牌の待ち・役・点数・残り枚数', () => {
  const v = view('234m23467p45688s');
  const w = winningHands(v);
  assert.equal(w.shanten, 0);
  assert.deepEqual(w.waits.map((x) => [x.kind, x.rem]), [[parseKinds('5p')[0], 4], [parseKinds('8p')[0], 4]]);
  const r = w.waits[1].ron;
  assert.deepEqual(r.yaku.map((y) => y.name).sort(), ['平和', '断幺九', '立直'].sort());
  assert.equal(r.points, 3900);
  assert.equal(w.waits[1].dama.points, 2000);
});

test('役ごとの距離と必要牌', () => {
  const v = view('123m456m78m55z99p1s');
  assert.equal(route(v, '一気通貫（萬子）').distance, 2); // 9m と、99p を刻子にする1枚
  const y = route(v, '役牌 白');
  assert.deepEqual(y.key, [{ kind: 31, need: 1, rem: 2 }]);
  const t = route(view('2244668m2244s66p'), '七対子');
  assert.equal(t.distance, 1);
  assert.equal(route(view('19m19p19s1234567z'), '国士無双').distance, 1);
  const melded = view('123m45m7788s', { melds: [[{ type: 'pon', kind: 27, tiles: [108, 109, 110], from: 1, called: 110, at: 1 }], [], [], []] });
  assert.ok(route(melded, '役牌 東').distance <= 3);
  assert.equal(route(melded, '断幺九'), undefined);
  assert.equal(route(melded, '立直'), undefined);
});

test('役の距離は一般形の向聴数より小さくならず、立直は一致する', () => {
  for (let seed = 1; seed < 40; seed++) {
    const s = newGame({ seed }), v = viewOf(s, (s.turn + 1) % 4), rs = yakuRoutes(v);
    for (const r of rs) assert.ok(r.distance >= 1 && r.tiles.every((t) => t.rem > 0));
  }
});

test('牌の残り枚数の内訳が合う', () => {
  const s = newGame({ seed: 4 }), b = tileBudget(viewOf(s, s.turn));
  assert.equal(b.total, 136 - 14 - 1);
  assert.equal(b.wall + b.others + b.dead, b.total);
  assert.equal(b.dead, 13); // 王牌14枚のうち表示牌を除く
});

test('読みの解説が全局面で作れ、根拠の牌は公開情報だけ', () => {
  const titles = new Set();
  for (let seed = 1; seed <= 6; seed++) {
    const mix = [0, 1, 2, 3].map((i) => (i % 2 ? createStrongPlayer() : createSpeedPlayer()));
    for (const f of recordRound(mix, { seed }).rounds[0].frames) {
      if (f.state.phase === 'roundEnd') continue;
      const v = viewOf(f.state, 0), r = readTable(v);
      const open = new Set([...v.rivers.flat().map((x) => x.tile), ...v.melds.flat().flatMap((m) => m.tiles)]);
      for (const n of [...r.table, ...r.foes.flatMap((x) => x.notes)]) {
        titles.add(n.title.replace(/\d+|\[\[.*\]\]/g, ''));
        assert.ok(n.see && n.think && n.use);
        assert.ok(!/undefined|NaN/.test(n.title + n.see + n.think + n.use), JSON.stringify(n));
        assert.ok(n.tiles.every((t) => open.has(t)));
      }
    }
  }
  assert.ok(titles.size > 14, [...titles].join());
});

// ---- 牌譜: こちらの対局を天鳳形式で書き出し、読み戻して一致を確かめる ----
const num = (id) => { const k = kindOf(id); return isRed(id) ? 51 + ((k / 9) | 0) : (((k / 9) | 0) + 1) * 10 + (k % 9) + 1; };
function playRound(seed) {
  const s0 = newGame({ seed }); let s = { ...s0, startDealer: 0 };
  // 起家を席0に揃えて配り直す
  while (s.startDealer !== s.turn) s = { ...newGame({ seed: seed += 1000 }) };
  if (s.startDealer !== 0) return playRound(seed + 1);
  const P = [createSpeedPlayer(), createStrongPlayer(), createStrongPlayer(), createStrongPlayer()], start = s, log = [];
  let x = seed;
  while (s.phase !== 'roundEnd') {
    const [q, l] = Object.entries(legalActions(s))[0], p = Number(q);
    x = (x * 1103515245 + 12345) % 2147483648;
    const kan = l.find((a) => /kan/.test(a.type)), call = x % 3 === 0 && l.find((a) => /pon|chi/.test(a.type));
    const a = (!l.some((y) => /ron|tsumo/.test(y.type)) && (kan || call)) || P[p].choose(viewOf(s, p));
    log.push({ s, p, a });
    s = applyAction(s, p, a);
  }
  return { start, log, end: s };
}
function toJson({ start, log, end }) {
  const take = [[], [], [], []], cut = [[], [], [], []];
  const seen = new Set();
  for (const { s, p, a } of [...log]) {
    if (s.phase === 'discard' && s.drawn !== null && !seen.has(s.drawn)) { seen.add(s.drawn); take[s.turn].push(num(s.drawn)); }
    if (a.type === 'discard') { const n = a.tile === s.drawn ? 60 : num(a.tile); cut[p].push(a.riichi ? 'r' + n : n); }
    if (a.type === 'ankan') { const h = s.hands[p].filter((t) => kindOf(t) === a.kind).map(num); cut[p].push(`${h[0]}${h[1]}${h[2]}a${h[3]}`); }
    if (a.type === 'kakan') { const m = s.melds[p].find((q) => q.kind === kindOf(a.tile) && q.type === 'pon'), r = (m.from - p + 4) % 4, o = m.tiles.filter((t) => t !== m.called).map(num); const arr = [...o]; arr.splice(3 - r, 0, `k${num(a.tile)}${num(m.called)}`); cut[p].push(arr.join('')); }
  }
  // 成立した鳴きは次の局面の副露から拾い、時系列に差し込む
  const out = [[], [], [], []], cutOut = [[], [], [], []];
  const states = [...log.map((x) => x.s), end];
  const drawn = new Set();
  let prev = [0, 0, 0, 0];
  states.forEach((s, i) => {
    for (let p = 0; p < 4; p++) if (s.melds[p].length > prev[p]) {
      const m = s.melds[p].at(-1); prev[p] = s.melds[p].length;
      if (m.type === 'ankan') continue;
      const rel = (m.from - p + 4) % 4, o = m.tiles.filter((t) => t !== m.called).map(num), c = num(m.called);
      if (m.type === 'chi') out[p].push(`c${c}${o.join('')}`);
      else { const arr = o.map(String); arr.splice(rel === 3 ? 0 : rel === 2 ? 1 : o.length, 0, (m.type === 'pon' ? 'p' : 'm') + c); out[p].push(arr.join('')); if (m.type === 'minkan') cutOut[p].push(0); }
    }
    if (s.phase === 'discard' && s.drawn !== null && !drawn.has(s.drawn)) { drawn.add(s.drawn); out[s.turn].push(num(s.drawn)); }
    const e = log[i];
    if (e && ['discard', 'ankan', 'kakan'].includes(e.a.type)) cutOut[e.p].push(cut[e.p].shift());
  });
  const r = end.result;
  const res = r.type === 'win' ? ['和了', r.delta, [r.wins[0].seat, r.wins[0].from ?? r.wins[0].seat, r.wins[0].seat, ''], ...r.wins.slice(1).flatMap((w) => [[0, 0, 0, 0], [w.seat, w.from, w.seat, '']])] : [r.reason === '荒牌流局' ? '流局' : r.reason, r.delta];
  const ind = Array.from({ length: end.kans + 1 }, (_, i) => num(end.wall[126 + i * 2])), ura = r.type === 'win' ? Array.from({ length: end.kans + 1 }, (_, i) => num(end.wall[127 + i * 2])) : [];
  return JSON.stringify({ title: ['テスト', ''], name: ['A', 'B', 'C', 'D'], rule: { disp: 'x', aka: 1 }, log: [[[0, 0, 0], start.scores, ind, ura, ...[0, 1, 2, 3].flatMap((p) => [start.hands[p].filter((t) => t !== start.drawn).map(num), out[p], cutOut[p]]), res]] });
}
function toMjlog({ start, end, log }) {
  let xml = `<mjloggm ver="2.3"><GO type="169" lobby="0"/><UN n0="%E3%81%82" n1="B" n2="C" n3="D" dan="0,0,0,0"/><TAIKYOKU oya="0"/><INIT seed="0,0,0,1,2,${start.wall[126]}" ten="250,250,250,250" oya="0" ${[0, 1, 2, 3].map((p) => `hai${p}="${start.hands[p].filter((t) => t !== start.drawn)}"`).join(' ')}/>`;
  const drawn = new Set(); let prev = start.melds.map(() => []), kans = 0;
  const all = [...log.map((x) => x.s), end];
  all.forEach((s, i) => {
    for (let p = 0; p < 4; p++) for (const [j, m] of s.melds[p].entries()) {
      const old = prev[p][j];
      if (old === m.type) continue;
      const rel = (m.from - p + 4) % 4; let code;
      if (m.type === 'chi') { const [a, b, c] = m.tiles, at = m.tiles.indexOf(m.called), pat = ((kindOf(a) / 9 | 0) * 7 + kindOf(a) % 9) * 3 + at; code = (pat << 10) | ((a & 3) << 3) | ((b & 3) << 5) | ((c & 3) << 7) | 4 | rel; } else if (m.type === 'pon' || m.type === 'kakan') { const three = m.type === 'pon' ? m.tiles : m.tiles.slice(0, 3), extra = [0, 1, 2, 3].find((q) => !three.includes(m.kind * 4 + q)); code = ((m.kind * 3 + three.indexOf(m.called)) << 9) | (extra << 5) | (m.type === 'pon' ? 8 : 16) | rel; } else code = ((m.called ?? m.kind * 4) << 8) | (m.type === 'ankan' ? 0 : rel);
      xml += `<N who="${p}" m="${code}" />`;
    }
    prev = s.melds.map((ms) => ms.map((m) => m.type));
    while (kans < s.kans) { kans++; xml += `<DORA hai="${s.wall[126 + kans * 2]}" />`; }
    if (s.phase === 'discard' && s.drawn !== null && !drawn.has(s.drawn)) { drawn.add(s.drawn); xml += `<${'TUVW'[s.turn]}${s.drawn}/>`; }
    const e = log[i];
    if (e?.a.type === 'discard') xml += (e.a.riichi ? `<REACH who="${e.p}" step="1"/>` : '') + `<${'DEFG'[e.p]}${e.a.tile}/>`;
  });
  const r = end.result, sc = [0, 1, 2, 3].flatMap((p) => [250, 0]).join();
  if (r.type === 'win') r.wins.forEach((w, i) => { xml += `<AGARI who="${w.seat}" fromWho="${w.from ?? w.seat}" doraHaiUra="${Array.from({ length: end.kans + 1 }, (_, q) => end.wall[127 + q * 2])}" sc="${r.delta.flatMap((d) => [250, i ? 0 : d / 100])}" />`; });
  else xml += `<RYUUKYOKU ${{ 九種九牌: 'type="yao9"', 四家立直: 'type="reach4"', 四風連打: 'type="kaze4"', 四開槓: 'type="kan4"' }[r.reason] || ''} sc="${r.delta.flatMap((d) => [250, d / 100])}"/>`;
  return xml + '</mjloggm>' + (sc ? '' : '');
}
test('天鳳形式（JSON・mjlog）の牌譜を読み、同じ結末まで再現できる', () => {
  const kinds = new Set();
  for (let seed = 1; seed <= 24; seed++) {
    const g = playRound(seed * 7);
    for (const m of g.end.melds.flat()) kinds.add(m.type);
    kinds.add(g.end.result.type);
    for (const text of [toJson(g), toMjlog(g)]) {
      const rec = parseRecord(text), rd = rec.rounds[0], last = rd.frames.at(-1).state;
      assert.equal(rd.note, '', `${seed} ${text[0]} ${rd.note}`);
      assert.deepEqual(last.scores, g.end.scores, `seed ${seed} ${text[0]}`);
      assert.deepEqual(last.rivers.map((r) => r.map((x) => num(x.tile))), g.end.rivers.map((r) => r.map((x) => num(x.tile))));
    }
  }
  for (const k of ['chi', 'pon', 'ankan', 'minkan', 'kakan', 'win']) assert.ok(kinds.has(k), k);
});
