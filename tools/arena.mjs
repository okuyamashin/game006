// AI同士の対戦で強さを測る: node tools/arena.mjs [半荘数] [強いAIの人数] [seed]
import { newGame, legalActions, applyAction, viewOf } from '../src/model/game.js';
import { createStrongPlayer, createSpeedPlayer } from '../src/ai/players.js';

const games = Number(process.argv[2] || 10), strong = Number(process.argv[3] ?? 2), seed0 = Number(process.argv[4] || 1);
const stat = {};
const S = (n) => (stat[n] ||= { games: 0, rank: 0, score: 0, rounds: 0, win: 0, winPts: 0, deal: 0, dealPts: 0, riichi: 0, call: 0, ms: 0, n: 0, max: 0, ranks: [0, 0, 0, 0] });
for (let g = 0; g < games; g++) {
  const players = [0, 1, 2, 3].map((i) => (i + g) % 4 < strong ? createStrongPlayer() : createSpeedPlayer());
  let s = newGame({ seed: seed0 * 100000 + g });
  while (s.phase !== 'gameEnd') {
    const [seat, acts] = Object.entries(legalActions(s))[0], p = Number(seat);
    let a = acts[0];
    if (a.type !== 'next') {
      const v = viewOf(s, p), t = performance.now();
      a = players[p].choose(v);
      const d = performance.now() - t, st = S(players[p].name);
      st.ms += d; st.n++; st.max = Math.max(st.max, d);
    } else {
      players.forEach((pl, i) => {
        const st = S(pl.name), r = s.result;
        st.rounds++;
        if (s.riichi[i]) st.riichi++;
        if (s.melds[i].some((m) => m.type !== 'ankan')) st.call++;
        for (const w of r.wins || []) { if (w.seat === i) { st.win++; st.winPts += w.points; } if (w.from === i) { st.deal++; st.dealPts += w.points; } }
      });
    }
    s = applyAction(s, p, a);
  }
  s.final.forEach((p, r) => { const st = S(players[p].name); st.games++; st.rank += r + 1; st.score += s.scores[p]; st.ranks[r]++; });
}
if (process.argv[5] === 'json') console.log(JSON.stringify(stat));
else for (const [n, x] of Object.entries(stat)) {
  const pc = (a) => (100 * a / x.rounds).toFixed(1) + '%';
  console.log(`${n}: 平均順位 ${(x.rank / x.games).toFixed(2)} 順位分布 ${x.ranks} 平均素点 ${Math.round(x.score / x.games)} | 和了 ${pc(x.win)} (${Math.round(x.winPts / x.win)}点) 放銃 ${pc(x.deal)} (${Math.round(x.dealPts / x.deal)}点) リーチ ${pc(x.riichi)} 副露 ${pc(x.call)} | ${(x.ms / x.n).toFixed(1)}ms/手 最大${Math.round(x.max)}ms 局数${x.rounds / (x.games / games)}`);
}
