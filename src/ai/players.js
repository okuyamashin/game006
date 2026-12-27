// 打ち手。choose(view) → action という形だけを守れば、どんなAIにも差し替えられる。
import { evaluate } from './evaluate.js';
import { kindOf, countKinds, isYaochu } from '../model/tiles.js';
import { shanten } from '../model/shanten.js';

// 評価がほぼ同じ手のあいだでは揺らぎを持たせる
function pick(rows, spread) {
  const near = rows.filter((r) => rows[0].ev - r.ev <= spread);
  return near[Math.floor(Math.random() * near.length)].action;
}

export function createStrongPlayer({ name = '強いAI', spread = 25 } = {}) {
  return {
    name,
    choose(view) {
      const l = view.legal;
      const win = l.find((a) => a.type === 'tsumo' || a.type === 'ron');
      if (win) return win;
      if (l.length === 1) return l[0];
      return pick(evaluate(view).rows, spread);
    },
  };
}

// 強さの比較用: 守備も打点も考えず、受け入れ枚数だけで打つ。聴牌したら即リーチ。
export function createSpeedPlayer({ name = '牌効率だけ' } = {}) {
  return {
    name,
    choose(view) {
      const l = view.legal;
      const win = l.find((a) => a.type === 'tsumo' || a.type === 'ron');
      if (win) return win;
      if (view.phase === 'call') return l.find((a) => a.type === 'pass');
      const c = countKinds(view.hand), n = view.melds[view.seat].length;
      let best = null, score = -Infinity;
      for (const a of l) {
        if (a.type !== 'discard') continue;
        const k = kindOf(a.tile);
        c[k]--;
        const s = shanten(c, n);
        let u = 0;
        for (let x = 0; x < 34; x++) { if (c[x] >= 4) continue; c[x]++; if (shanten(c, n) < s) u += 5 - c[x]; c[x]--; }
        c[k]++;
        const v = -s * 1000 + u + (a.riichi ? 500 : 0) + (isYaochu(k) ? 0.5 : 0);
        if (v > score) { score = v; best = a; }
      }
      return best;
    },
  };
}
