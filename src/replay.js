// 牌譜の再生。天鳳の牌譜（tenhou.net/6 の JSON、mjlog の XML）を読み、同じ局面を model で組み立て直す。
//   parseRecord(text) → { title, names, rounds: [{ name, frames: [{ state, actions }], note }] }
// frames[i].actions は、その局面で次に実際に行われた手 { 席: action }。
import { roundFromWall, applyAction, legalActions, newGame, viewOf, roundName, WALL } from './model/game.js';
import { kindOf, isRed } from './model/tiles.js';

const RED = { 51: 16, 52: 52, 53: 88 };
const reason2 = { yao9: '九種九牌', reach4: '四家立直', ron3: '三家和', kan4: '四開槓', kaze4: '四風連打', nm: '流し満貫' };

export function parseRecord(input) {
  let text = String(input).trim();
  const hash = text.match(/#json=(.+)$/s);
  if (hash) text = decodeURIComponent(hash[1]);
  if (text.startsWith('<')) return build(parseMjlog(text));
  if (text.startsWith('{')) return build(parseJson(JSON.parse(text)));
  throw new Error('天鳳の牌譜（JSON か mjlog）として読めませんでした。');
}

function build({ title, names, rounds }) {
  if (!rounds.length) throw new Error('局の記録が見つかりませんでした。');
  const out = rounds.map(replayRound).filter(Boolean);
  if (!out.length) throw new Error('再生できる局がありませんでした。');
  return { title, names, rounds: out };
}

// ---- mjlog ----
function parseMjlog(xml) {
  const rounds = [];
  let names = ['東家', '南家', '西家', '北家'], cur = null, reach = -1;
  for (const [, tag, rest] of xml.matchAll(/<([A-Za-z]+\d*)([^>]*?)\/?>/g)) {
    const a = Object.fromEntries([...rest.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const nums = (x) => (x ? x.split(',').map(Number) : []);
    if (tag === 'GO' && Number(a.type) & 0x10) throw new Error('3人打ちの牌譜には対応していません。');
    if (tag === 'UN' && a.n0 && a.n1) names = [a.n0, a.n1, a.n2, a.n3].map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
    if (tag === 'INIT') {
      const seed = nums(a.seed);
      cur = { kyoku: seed[0], honba: seed[1], sticks: seed[2], scores: nums(a.ten).map((x) => x * 100), dora: [seed[5]], ura: [], hands: [0, 1, 2, 3].map((i) => nums(a['hai' + i])), events: [], delta: null };
      rounds.push(cur);
    }
    if (!cur) continue;
    const move = tag.match(/^([T-W]|[D-G])(\d+)$/);
    if (move) {
      const draw = 'TUVW'.indexOf(move[1]), id = Number(move[2]);
      if (draw >= 0) cur.events.push({ t: 'draw', seat: draw, tile: id });
      else {
        const seat = 'DEFG'.indexOf(move[1]);
        cur.events.push({ t: 'discard', seat, tile: id, riichi: reach === seat });
        reach = -1;
      }
    }
    if (tag === 'REACH' && a.step === '1') reach = Number(a.who);
    if (tag === 'DORA') cur.dora.push(Number(a.hai));
    if (tag === 'N') cur.events.push(decodeMeld(Number(a.who), Number(a.m)));
    if (tag === 'AGARI') {
      cur.events.push({ t: 'win', seat: Number(a.who), from: Number(a.fromWho) });
      if (a.doraHaiUra) cur.ura = nums(a.doraHaiUra);
      addDelta(cur, nums(a.sc).filter((_, i) => i % 2).map((x) => x * 100));
    }
    if (tag === 'RYUUKYOKU') {
      cur.events.push({ t: 'end', reason: reason2[a.type] || '荒牌流局' });
      addDelta(cur, nums(a.sc).filter((_, i) => i % 2).map((x) => x * 100));
    }
  }
  return { title: '天鳳の牌譜', names, rounds };
}
function addDelta(r, d) { if (d.length === 4) r.delta = (r.delta || [0, 0, 0, 0]).map((x, i) => x + d[i]); }

function decodeMeld(seat, m) {
  if (m & 4) {
    const p = m >> 10, base = ((((p / 3) | 0) / 7 | 0) * 9 + ((p / 3) | 0) % 7) * 4;
    return { t: 'call', seat, type: 'chi', all: [base + ((m >> 3) & 3), base + 4 + ((m >> 5) & 3), base + 8 + ((m >> 7) & 3)] };
  }
  if (m & 0x18) {
    const base = (((m >> 9) / 3) | 0) * 4, extra = base + ((m >> 5) & 3);
    if (m & 0x10) return { t: 'kakan', seat, tile: extra };
    return { t: 'call', seat, type: 'pon', all: [0, 1, 2, 3].map((i) => base + i).filter((x) => x !== extra) };
  }
  if (m & 0x20) throw new Error('3人打ちの牌譜には対応していません。');
  const base = (m >> 10) * 4;
  if (!(m & 3)) return { t: 'ankan', seat, kind: base / 4 };
  return { t: 'call', seat, type: 'minkan', all: [0, 1, 2, 3].map((i) => base + i) };
}

// ---- tenhou.net/6 JSON ----
function parseJson(j) {
  if (!Array.isArray(j.log)) throw new Error('牌譜の log がありません。');
  if ((j.name || []).filter(Boolean).length === 3) throw new Error('3人打ちの牌譜には対応していません。');
  return {
    title: [].concat(j.title || []).filter(Boolean).join(' ') || '天鳳の牌譜',
    names: [0, 1, 2, 3].map((i) => j.name?.[i] || ['東家', '南家', '西家', '北家'][i]),
    rounds: j.log.map(jsonRound),
  };
}

function jsonRound(r) {
  const used = new Set();
  // 牌番号（11-47, 51-53）に、まだ使っていない実物の牌を割り当てる
  const alloc = (num) => {
    if (RED[num] !== undefined && !used.has(RED[num])) { used.add(RED[num]); return RED[num]; }
    const n = RED[num] !== undefined ? (num - 50) * 10 + 5 : num;
    const base = (((n / 10) | 0) - 1) * 36 + ((n % 10) - 1) * 4;
    const id = [0, 1, 2, 3].map((i) => base + i).sort((a, b) => isRed(a) - isRed(b)).find((x) => !used.has(x));
    if (id === undefined || !(base >= 0)) throw new Error(`牌の枚数が合いません（${num}）。`);
    used.add(id);
    return id;
  };
  const numOf = (id) => { const k = kindOf(id); return isRed(id) ? 51 + ((k / 9) | 0) : (((k / 9) | 0) + 1) * 10 + (k % 9) + 1; };
  const [kyoku, honba, sticks] = r[0];
  const dora = r[2].map(alloc);
  const held = [0, 1, 2, 3].map((i) => r[4 + i * 3].map(alloc));
  const hands = held.map((h) => h.slice());
  const take = (i) => r[5 + i * 3], cut = (i) => r[6 + i * 3];
  const pt = [0, 0, 0, 0], pc = [0, 0, 0, 0], events = [];
  const give = (seat, num, avoid) => {
    const h = held[seat], same = h.filter((x) => numOf(x) === num);
    const id = same.find((x) => x !== avoid) ?? same[0];
    if (id === undefined) throw new Error(`手牌にない牌が出ています（${num}）。`);
    h.splice(h.indexOf(id), 1);
    return id;
  };
  const split = (s) => {
    const at = s.search(/[a-z]/), digits = s.replace(/[a-z]/, '').match(/\d\d/g).map(Number);
    return { letter: s[at], at, digits, main: digits[at / 2] };
  };

  let turn = kyoku % 4, lastDiscard = null;
  for (;;) {
    const t = take(turn)[pt[turn]++];
    if (t === undefined) break;
    let drawn = null;
    if (typeof t === 'number') {
      drawn = alloc(t);
      held[turn].push(drawn);
      events.push({ t: 'draw', seat: turn, tile: drawn });
    } else {
      const { letter, at, digits } = split(t);
      const mine = digits.filter((_, i) => i !== at / 2).map((n) => give(turn, n));
      events.push({ t: 'call', seat: turn, type: { c: 'chi', p: 'pon', m: 'minkan' }[letter], all: [...mine, lastDiscard.id] });
      if (letter === 'm') { if (cut(turn)[pc[turn]] === 0) pc[turn]++; continue; }
    }
    const d = cut(turn)[pc[turn]++];
    if (d === undefined) break;
    if (typeof d === 'string' && /[ak]/.test(d)) {
      const { letter, digits, main } = split(d);
      if (letter === 'a') { digits.forEach((n) => give(turn, n)); events.push({ t: 'ankan', seat: turn, kind: kindOf(alloc2kind(digits[0])) }); } else events.push({ t: 'kakan', seat: turn, tile: give(turn, main) });
      continue;
    }
    const riichi = typeof d === 'string' && d[0] === 'r', num = Number(String(d).replace('r', ''));
    let id;
    if (num === 60) { id = drawn; held[turn].splice(held[turn].indexOf(id), 1); } else id = give(turn, num, drawn);
    events.push({ t: 'discard', seat: turn, tile: id, riichi });
    lastDiscard = { id, num: numOf(id) };
    const from = turn;
    const caller = [1, 2, 3].map((x) => (from + x) % 4).filter((q) => {
      const s = take(q)[pt[q]];
      if (typeof s !== 'string') return false;
      const x = split(s), rel = x.at === 0 ? 3 : x.at === 2 ? 2 : 1;
      return (q + rel) % 4 === from && x.main === lastDiscard.num;
    }).sort((a, b) => /c/.test(take(a)[pt[a]]) - /c/.test(take(b)[pt[b]]))[0];
    turn = caller ?? (from + 1) % 4;
  }
  const res = r[16] || [], ura = [];
  let delta = null;
  if (res[0] === '和了') {
    for (let i = 1; i < res.length; i += 2) {
      delta = (delta || [0, 0, 0, 0]).map((x, k) => x + (res[i][k] || 0));
      events.push({ t: 'win', seat: res[i + 1][0], from: res[i + 1][1] });
    }
    for (const n of r[3] || []) ura.push(alloc(n));
  } else {
    events.push({ t: 'end', reason: res[0] === '流局' || !res[0] ? '荒牌流局' : res[0] });
    delta = res[1]?.length === 4 ? res[1] : null;
  }
  return { kyoku, honba, sticks, scores: r[1], dora, ura, hands, events, delta };
}
const alloc2kind = (num) => (num > 50 ? RED[num] : (((num / 10) | 0) - 1) * 36 + ((num % 10) - 1) * 4);

// ---- 共通: 記録どおりの山を積み、同じ手を model に打たせる ----
function replayRound(r) {
  const wall = new Array(136).fill(null);
  r.hands.forEach((h, p) => h.forEach((t, i) => { wall[p * 13 + i] = t; }));
  let live = WALL.draw, rin = WALL.rinshan, kan = false;
  for (const e of r.events) {
    if (e.t === 'draw') { wall[kan ? rin++ : live++] = e.tile; kan = false; }
    if (e.t === 'ankan' || e.t === 'kakan' || (e.t === 'call' && e.type === 'minkan')) kan = true;
  }
  r.dora.forEach((t, i) => { wall[WALL.dora + i * 2] = t; });
  r.ura.forEach((t, i) => { wall[WALL.ura + i * 2] = t; });
  const used = new Set(wall.filter((x) => x !== null));
  const rest = Array.from({ length: 136 }, (_, i) => i).filter((x) => !used.has(x));
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  for (let i = 0; i < 136; i++) if (wall[i] === null) wall[i] = rest.pop();

  let s = roundFromWall({ wall, kyoku: r.kyoku, honba: r.honba, sticks: r.sticks, scores: r.scores });
  const frames = [], ev = r.events;
  let i = 0, note = '';
  try {
    while (i < ev.length && s.phase !== 'roundEnd') {
      const e = ev[i];
      if (s.phase === 'call') {
        const replies = {};
        while (i < ev.length && (ev[i].t === 'win' || ev[i].t === 'call') && legalActions(s)[ev[i].seat]) {
          const x = ev[i++];
          replies[x.seat] = x.t === 'win' ? { type: 'ron' } : legalActions(s)[x.seat].find((a) => a.type === x.type && a.tiles.every((t) => x.all.includes(t)));
          if (!replies[x.seat]) throw new Error('鳴きを再現できません');
        }
        if (Object.keys(replies).length) frames.push({ state: s, actions: replies });
        for (const p of Object.keys(s.pending.options)) s = applyAction(s, Number(p), replies[p] || { type: 'pass' });
        continue;
      }
      if (e.t === 'draw') {
        if (s.turn !== e.seat || s.drawn !== e.tile) throw new Error('ツモの順番が合いません');
        i++;
        continue;
      }
      let a = null;
      if (e.t === 'discard') a = { type: 'discard', tile: e.tile, ...(e.riichi ? { riichi: true } : {}) };
      if (e.t === 'ankan') a = { type: 'ankan', kind: e.kind };
      if (e.t === 'kakan') a = { type: 'kakan', tile: e.tile };
      if (e.t === 'win') a = { type: 'tsumo' };
      if (e.t === 'end') { if (/九種/.test(e.reason)) a = { type: 'kyuushu' }; else break; }
      if (!a) throw new Error('記録の順番が合いません');
      frames.push({ state: s, actions: { [e.seat ?? s.turn]: a } });
      s = applyAction(s, e.seat ?? s.turn, a);
      i++;
    }
  } catch (err) {
    note = `この局は途中までの再生です（${err.message}）`;
  }
  if (s.phase !== 'roundEnd' && !note) { // 三家和など、こちらのルールにない終わり方
    const delta = r.delta || [0, 0, 0, 0];
    s = { ...s, phase: 'roundEnd', result: { type: 'draw', reason: ev.at(-1)?.reason || '流局', abort: true, tenpai: [], delta, before: s.scores }, scores: s.scores.map((x, k) => x + delta[k]) };
  } else if (s.phase === 'roundEnd' && r.delta && r.delta.some((d, k) => d !== s.result.delta[k])) {
    note = '点数の計算が牌譜と一致しないため、牌譜の点数を表示しています。';
    s = { ...s, scores: s.scores.map((x, k) => x - s.result.delta[k] + r.delta[k]), result: { ...s.result, delta: r.delta } };
  }
  frames.push({ state: s, actions: {} });
  return { name: `${roundName(s)} ${r.honba}本場`, frames, note };
}

// 打ち手どうしの対局を1局ぶん記録する（牌譜が手元にないとき用の見本）
export function recordRound(players, { seed } = {}) {
  let s = newGame(seed === undefined ? {} : { seed });
  const frames = [];
  while (s.phase !== 'roundEnd') {
    const legal = legalActions(s), actions = {};
    for (const p of Object.keys(legal).map(Number)) actions[p] = players[p].choose(viewOf(s, p));
    const calls = Object.fromEntries(Object.entries(actions).filter(([, a]) => a.type !== 'pass'));
    if (s.phase === 'discard' || Object.keys(calls).length) frames.push({ state: s, actions: s.phase === 'call' ? calls : actions });
    for (const p of Object.keys(actions)) s = applyAction(s, Number(p), actions[p]);
  }
  frames.push({ state: s, actions: {} });
  return { title: 'AI同士の対局（見本）', names: ['AI 1', 'AI 2', 'AI 3', 'AI 4'], rounds: [{ name: `${roundName(s)} 0本場`, frames, note: '' }] };
}
