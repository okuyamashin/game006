// 牌の表現。id: 0-135（実物の1枚）、kind: 0-33（種類）。
// kind 0-8 萬子 / 9-17 筒子 / 18-26 索子 / 27-30 東南西北 / 31-33 白發中
export const RED_IDS = [16, 52, 88];
export const HONOR_NAMES = ['東', '南', '西', '北', '白', '發', '中'];
export const kindOf = (id) => id >> 2;
export const isRed = (id) => id === 16 || id === 52 || id === 88;
export const isHonor = (k) => k >= 27;
export const isYaochu = (k) => k >= 27 || k % 9 === 0 || k % 9 === 8;
export const suitOf = (k) => (k / 9) | 0;
export const rankOf = (k) => (k % 9) + 1;

export function kindName(k) {
  return k >= 27 ? HONOR_NAMES[k - 27] : rankOf(k) + 'mps'[suitOf(k)];
}
export const tileName = (id) => (isRed(id) ? '赤' : '') + kindName(kindOf(id));

// ドラ表示牌 → ドラ
export function doraFromIndicator(k) {
  if (k < 27) return k % 9 === 8 ? k - 8 : k + 1;
  if (k < 31) return k === 30 ? 27 : k + 1;
  return k === 33 ? 31 : k + 1;
}

export function countKinds(ids) {
  const c = new Array(34).fill(0);
  for (const id of ids) c[id >> 2]++;
  return c;
}

// "123m456p11z" 形式 → kind の配列（テスト・検証用）
export function parseKinds(text) {
  const out = [];
  let digits = '';
  for (const ch of text.replace(/\s/g, '')) {
    if (ch >= '0' && ch <= '9') digits += ch;
    else {
      const base = { m: 0, p: 9, s: 18, z: 27 }[ch];
      for (const d of digits) out.push(base + Number(d) - 1);
      digits = '';
    }
  }
  return out;
}
