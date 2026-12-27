import test from 'node:test';
import assert from 'node:assert/strict';
import { parseKinds, doraFromIndicator } from '../src/model/tiles.js';
import { shanten, waitsOf } from '../src/model/shanten.js';
import { evaluateWin, ronPoints, tsumoPoints } from '../src/model/score.js';
import { newGame, legalActions, applyAction, viewOf, reshuffleWall, doraIndicators } from '../src/model/game.js';

const C = (t) => { const c = new Array(34).fill(0); for (const k of parseKinds(t)) c[k]++; return c; };
const K = (t) => parseKinds(t)[0];
const win = (hand, w, opt = {}) => evaluateWin({
  counts: C(hand), melds: [], win: K(w), tsumo: false, seatWind: 1, roundWind: 0, riichi: 0, dora: 0, red: 0, ura: 0, ...opt,
});
const names = (r) => r.yaku.map((y) => y.name).sort();

test('向聴数', () => {
  assert.equal(shanten(C('123m456p789s1122z')), 0);
  assert.equal(shanten(C('123m456p789s11222z')), -1);
  assert.equal(shanten(C('19m19p19s1234567z')), 0);
  assert.equal(shanten(C('1122m3344p5566s7z')), 0);
  assert.equal(shanten(C('147m258p369s1234z')), 6);
  assert.equal(shanten(C('1111m123p456s789s')), 1); // 1mを4枚使い切り単騎は聴牌にしない
  assert.deepEqual(waitsOf(C('2345678p111s22z'), 0).length > 0, false);
  assert.deepEqual(waitsOf(C('1112345678999m'), 0), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual(waitsOf(C('23m11z'), 3), [0, 3]);
});

test('役と符', () => {
  let r = win('234m345p456s67888s', '8s', { riichi: 1 });
  assert.deepEqual([r.han, r.fu], [3, 30]); // 立直・平和・断幺九
  assert.deepEqual(names(r), ['平和', '断幺九', '立直'].sort());
  r = win('234m345p45667888s', '3m', { tsumo: true });
  assert.ok(names(r).includes('断幺九') && !names(r).includes('平和'));
  r = win('112233m778899p55s', '7p');
  assert.ok(names(r).includes('二盃口') && !names(r).includes('七対子'));
  r = win('1122m3344p5566s77z', '7z');
  assert.deepEqual([r.han, r.fu, ronPoints(r.base, false)], [2, 25, 1600]);
  r = win('19m19p19s12345677z', '7z'); assert.equal(r.yakuman, 1);
  r = win('111m222p333s44455z', '5z'); assert.deepEqual(names(r), ['四暗刻']);
  r = win('111m222p333s44455z', '1m'); assert.equal(r.yakuman, 0);
  assert.ok(names(r).includes('三暗刻') && names(r).includes('対々和'));
  assert.equal(win('123m456p789s11444z', '1m'), null); // 役なし
  r = win('11123456789999s', '9s'); assert.deepEqual(names(r), ['九蓮宝燈']);
  r = win('123m123p123s78m99p9m', '9m'); assert.ok(names(r).includes('純全帯幺九') && names(r).includes('三色同順'));
  r = win('234m567p55s', '5s', { melds: [{ type: 'chi', kind: K('2s') }, { type: 'pon', kind: K('8p') }] });
  assert.deepEqual([r.han, r.fu], [1, 30]);
  r = win('234m22p', '2p', { melds: [{ type: 'ankan', kind: K('1z') }, { type: 'ankan', kind: K('9m') }, { type: 'chi', kind: K('2s') }] });
  assert.deepEqual([r.han, r.fu], [1, 90]); // 20+32+32+2 → 90
});

test('点数', () => {
  assert.equal(ronPoints(30 * 2 ** 5, false), 3900);
  assert.equal(ronPoints(2000, true), 12000);
  assert.deepEqual(tsumoPoints(30 * 2 ** 4, false), { fromDealer: 1000, fromOther: 500, total: 2000 });
  assert.equal(doraFromIndicator(K('9m')), K('1m'));
  assert.equal(doraFromIndicator(K('4z')), K('1z'));
  assert.equal(doraFromIndicator(K('7z')), K('5z'));
});

// 合法手をランダムに選んで最後まで進め、毎手で不変条件を確かめる
test('ランダム対局で牌と点棒が保存される', () => {
  let x = 12345;
  const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  const seen = new Set();
  for (let g = 0; g < 60; g++) {
    let s = newGame({ seed: g, length: 4 });
    for (let i = 0; s.phase !== 'gameEnd'; i++) {
      assert.ok(i < 20000);
      const [seat, acts] = Object.entries(legalActions(s))[0];
      assert.ok(acts.length);
      const good = acts.find((a) => ['tsumo', 'ron'].includes(a.type)) || (rnd() < 0.7 && acts.find((a) => a.riichi || /kan|pon|chi/.test(a.type)));
      const a = good || acts[Math.floor(rnd() * acts.length)];
      seen.add(a.type);
      const before = JSON.stringify(s);
      const n = applyAction(s, Number(seat), a);
      assert.equal(JSON.stringify(s), before);
      s = n;
      assert.equal(s.scores.reduce((p, q) => p + q, 0) + s.sticks * 1000, 100000);
      const tiles = [...s.hands.flat(), ...s.melds.flat().flatMap((m) => m.tiles), ...s.rivers.flat().filter((r) => !r.called).map((r) => r.tile)];
      if (s.pending?.kind === 'kakan') tiles.push(s.pending.tile);
      assert.equal(new Set(tiles).size, tiles.length);
      assert.equal(tiles.length, s.pos + s.kans);
    }
  }
  for (const t of ['discard', 'pon', 'chi', 'ankan', 'kakan', 'minkan', 'tsumo', 'ron']) assert.ok(seen.has(t), t);
});

test('見える情報に他家の手牌と山が含まれない', () => {
  const s = newGame({ seed: 1 });
  const seat = s.turn, v = viewOf(s, seat);
  assert.equal(v.wall, undefined);
  assert.equal(v.hands, undefined);
  // 見えない牌を入れ替えても view は同じ
  const t = reshuffleWall(s, 99);
  assert.notDeepEqual(t.wall, s.wall);
  assert.deepEqual(t.wall.slice().sort((a, b) => a - b), s.wall.slice().sort((a, b) => a - b));
  assert.deepEqual(doraIndicators(t), doraIndicators(s));
  assert.deepEqual(viewOf(t, seat), v);
});
