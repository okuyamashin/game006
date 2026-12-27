// 向聴数。「あと何枚あれば完成形になるか」を色ごとに求めて合成する厳密計算。
// 向聴数 = 必要枚数 - 1（和了形は -1、聴牌は 0）。
// 色ごとの表は初めて出た形だけ計算し、番号で引けるように溜めておく
const suitIndex = new Int32Array(5 ** 9);
const suitTables = [null];
const honorCache = new Map();
const INF = 99;

// 戻り値 r[p*5+k] = この色で k 面子 + p 雀頭を作るのに足りない枚数
function suitTable(c, o) {
  let key = 0;
  for (let i = 0; i < 9; i++) key = key * 5 + c[o + i];
  const hit = suitIndex[key];
  if (hit) return suitTables[hit];
  // 状態: a=2つ前から始まる順子数, b=1つ前から始まる順子数, k=面子数, p=雀頭
  // 同じ順子3組は刻子3組と同じなので 0-2 で足りる
  let cur = new Uint8Array(90).fill(INF);
  cur[0] = 0;
  for (let i = 0; i < 9; i++) {
    const nxt = new Uint8Array(90).fill(INF);
    const have = c[o + i];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) for (let p = 0; p < 2; p++) for (let k = 0; k < 5; k++) {
      const v = cur[(a * 3 + b) * 10 + p * 5 + k];
      if (v >= INF) continue;
      const maxRun = i <= 6 ? 2 : 0;
      for (let r = 0; r <= maxRun && k + r <= 4; r++) for (let t = 0; t < 2 && k + r + t <= 4; t++) for (let q = 0; q + p < 2; q++) {
        const use = a + b + r + 3 * t + 2 * q;
        if (use > 4) continue;
        const cost = v + (use > have ? use - have : 0);
        const j = (b * 3 + r) * 10 + (p + q) * 5 + k + r + t;
        if (cost < nxt[j]) nxt[j] = cost;
      }
    }
    cur = nxt;
  }
  const r = cur.slice(0, 10);
  suitIndex[key] = suitTables.push(r) - 1;
  return r;
}

function honorTable(c) {
  let key = 0;
  for (let i = 27; i < 34; i++) key = key * 5 + c[i];
  const hit = honorCache.get(key);
  if (hit) return hit;
  let cur = new Uint8Array(10).fill(INF);
  cur[0] = 0;
  for (let i = 27; i < 34; i++) {
    const nxt = cur.slice();
    for (let p = 0; p < 2; p++) for (let k = 0; k < 5; k++) {
      const v = cur[p * 5 + k];
      if (v >= INF) continue;
      if (k < 4) nxt[p * 5 + k + 1] = Math.min(nxt[p * 5 + k + 1], v + Math.max(0, 3 - c[i]));
      if (!p) nxt[5 + k] = Math.min(nxt[5 + k], v + Math.max(0, 2 - c[i]));
    }
    cur = nxt;
  }
  honorCache.set(key, cur);
  return cur;
}

const bufX = new Uint8Array(10), bufY = new Uint8Array(10);
function merge(x, y, K, r) {
  r.fill(INF);
  for (let i = 0; i <= K; i++) {
    const xi = x[i], xp = x[5 + i];
    for (let j = 0; i + j <= K; j++) {
      const n = xi + y[j], m1 = xp + y[j], m2 = xi + y[5 + j];
      if (n < r[i + j]) r[i + j] = n;
      const m = m1 < m2 ? m1 : m2;
      if (m < r[5 + i + j]) r[5 + i + j] = m;
    }
  }
}

export function shantenStandard(c, meldCount = 0) {
  const K = 4 - meldCount;
  merge(suitTable(c, 0), suitTable(c, 9), K, bufX);
  merge(suitTable(c, 18), honorTable(c), K, bufY);
  let best = INF;
  for (let i = 0; i <= K; i++) {
    const a = bufX[5 + i] + bufY[K - i], b = bufX[i] + bufY[5 + K - i];
    if (a < best) best = a;
    if (b < best) best = b;
  }
  return best - 1;
}

export function shantenChiitoi(c) {
  let pairs = 0, kinds = 0;
  for (let i = 0; i < 34; i++) {
    if (c[i]) kinds++;
    if (c[i] >= 2) pairs++;
  }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

export function shantenKokushi(c) {
  let kinds = 0, pair = 0;
  for (let i = 0; i < 34; i++) {
    if (i < 27 && i % 9 !== 0 && i % 9 !== 8) continue;
    if (c[i]) kinds++;
    if (c[i] >= 2) pair = 1;
  }
  return 13 - kinds - pair;
}

export function shanten(c, meldCount = 0) {
  const s = shantenStandard(c, meldCount);
  return meldCount ? s : Math.min(s, shantenChiitoi(c), shantenKokushi(c));
}

// 引くと向聴数が進む牌の種類（手牌が 3n+1 枚のとき）
export function improvingKinds(c, meldCount, base = shanten(c, meldCount)) {
  const out = [];
  for (let k = 0; k < 34; k++) {
    if (c[k] >= 4) continue;
    c[k]++;
    if (shanten(c, meldCount) < base) out.push(k);
    c[k]--;
  }
  return out;
}

export function waitsOf(c, meldCount) {
  return shanten(c, meldCount) === 0 ? improvingKinds(c, meldCount, 0) : [];
}
