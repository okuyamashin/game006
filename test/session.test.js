import test from 'node:test';
import assert from 'node:assert/strict';
import { Session } from '../src/session.js';
import { viewOf } from '../src/model/game.js';
import { evaluate } from '../src/ai/evaluate.js';
import { createSpeedPlayer } from '../src/ai/players.js';

const advance = (s) => { while (s.stepOthers()); };
const auto = (s) => { advance(s); const l = s.legal(); if (l.length) s.act(l.length === 1 ? l[0] : s.analyze().rows[0].action); };

test('半荘を最後まで進められ、推奨手は常に合法で損失0', () => {
  const s = new Session({ length: 4, seed: 3 });
  for (let i = 0; s.state.phase !== 'gameEnd'; i++) { assert.ok(i < 3000); auto(s); }
  assert.ok(s.decisions.length > 20);
  assert.ok(s.decisions.every((d) => d.review.loss === 0));
});

test('戻る・別の手を打つ・元の進行に切り替える', () => {
  const s = new Session({ seed: 11 });
  while (s.decisions.length < 5) auto(s);
  advance(s);
  const old = s.state, target = s.decisions[2].state;
  assert.ok(s.goTo(2));
  assert.equal(s.state, target);
  assert.equal(s.decisions.length, 2);
  assert.equal(s.lines.length, 1);
  auto(s); advance(s);
  const now = s.state;
  assert.ok(s.switchTo(s.lines[0].id));
  assert.equal(s.state, old);
  assert.equal(s.decisions.length, 5);
  assert.ok(s.lines.some((l) => l.state === now));
});

test('混ぜ直して戻っても自分から見える局面は同じ', () => {
  const s = new Session({ seed: 11 });
  while (s.decisions.length < 4) auto(s);
  const before = viewOf(s.decisions[1].state, 0);
  s.goTo(1, { reshuffle: true });
  assert.deepEqual(viewOf(s.state, 0), before);
});

test('保存と復元', () => {
  const s = new Session({ seed: 5 });
  while (s.decisions.length < 3) auto(s);
  const t = new Session();
  assert.ok(t.restore(JSON.parse(JSON.stringify(s))));
  assert.deepEqual(t.state, s.state);
  auto(t);
});

test('リーチ者の現物は放銃率0と評価する', () => {
  for (let seed = 1; seed < 30; seed++) {
    const s = new Session({ seed, players: [0, 1, 2, 3].map(() => createSpeedPlayer()) });
    for (let i = 0; i < 60 && s.state.phase !== 'gameEnd'; i++) {
      auto(s);
      const st = s.state;
      if (st.phase !== 'discard' || st.turn !== 0 || !st.riichi[1] || st.riichi[0]) continue;
      const e = evaluate(viewOf(st, 0));
      const safe = e.rows.filter((r) => st.rivers[1].some((x) => x.tile >> 2 === r.kind));
      if (!safe.length) continue;
      for (const r of safe) assert.equal(r.dealInBy.find((x) => x.seat === 1).p, 0);
      return;
    }
  }
  assert.fail('リーチを受ける局面が見つからない');
});
