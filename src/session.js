// 対局の進行・履歴・やり直し。画面には依存しない。
// 自分の判断1回ごとに「判断前の局面」と「選んだ手」を記録するので、どこへでも戻れる。
import { newGame, legalActions, applyAction, viewOf, reshuffleWall, sameAction } from './model/game.js';
import { evaluate } from './ai/evaluate.js';
import { createStrongPlayer } from './ai/players.js';

const MAX_LINES = 20;

export class Session {
  constructor({ length = 4, human = 0, seed, players } = {}) {
    this.players = players || [0, 1, 2, 3].map(() => createStrongPlayer());
    this.cache = new WeakMap();
    this.start(length, seed);
    this.human = human;
  }

  start(length, seed) {
    this.human = 0;
    this.state = newGame({ length, ...(seed === undefined ? {} : { seed }) });
    this.decisions = []; // 今の進行での自分の判断
    this.lines = []; // やり直す前の進行
    this.nextId = 1;
  }

  legal() {
    if (this.state.phase === 'roundEnd') return [{ type: 'next' }];
    return legalActions(this.state)[this.human] || [];
  }

  // 他家の応答が済み、自分の番なら true
  waiting() {
    if (this.state.phase === 'roundEnd') return true;
    const seats = Object.keys(legalActions(this.state)).map(Number);
    return seats.length === 0 || (seats.length === 1 && seats[0] === this.human);
  }

  // 他家を1手だけ進める。進めたら { seat, action }、自分の番なら null
  stepOthers() {
    if (this.state.phase === 'roundEnd') return null;
    const seat = Object.keys(legalActions(this.state)).map(Number).find((p) => p !== this.human);
    if (seat === undefined) return null;
    const action = this.players[seat].choose(viewOf(this.state, seat));
    this.state = applyAction(this.state, seat, action);
    return { seat, action };
  }

  // 今の局面の分析（自分から見える情報だけを使う）
  analyze(state = this.state, seat = this.human) {
    if (!['discard', 'call'].includes(state.phase) || !legalActions(state)[seat]) return null;
    if (!this.cache.has(state)) this.cache.set(state, {});
    const bySeat = this.cache.get(state);
    return (bySeat[seat] ||= evaluate(viewOf(state, seat)));
  }

  act(action, { record = true } = {}) {
    const before = this.state, choices = this.legal();
    const after = applyAction(before, action.type === 'next' ? 0 : this.human, action);
    if (record && action.type !== 'next' && choices.length > 1) {
      this.decisions.push({ state: before, action, review: this.review(before, action) });
    }
    this.state = after;
  }

  review(state, action) {
    const { rows } = this.analyze(state);
    const same = (r) => sameAction(r.action, action)
      || (action.type === 'discard' && r.action.type === 'discard' && !!r.action.riichi === !!action.riichi
        && r.kind === action.tile >> 2 && isRedTile(r.tile) === isRedTile(action.tile));
    const chosen = rows.find(same) || rows.at(-1), best = rows[0];
    const missedWin = best.ev > 1e5 && chosen !== best;
    const loss = missedWin ? null : Math.max(0, Math.round(best.ev - chosen.ev));
    return { best: best.action, loss, missedWin, rank: rows.indexOf(chosen) + 1, of: rows.length };
  }

  canUndo() { return this.decisions.length > 0; }
  undo(options) { return this.goTo(this.decisions.length - 1, options); }

  // index 番目の判断の直前へ戻る。それまでの進行は lines に残す。
  goTo(index, { reshuffle = false } = {}) {
    const d = this.decisions[index];
    if (!d) return false;
    this.keep(index);
    this.decisions = this.decisions.slice(0, index);
    this.state = reshuffle ? reshuffleWall(d.state) : d.state;
    return true;
  }

  keep(from) {
    const last = this.decisions.at(-1);
    if (!last || this.lines.some((l) => l.state === this.state)) return;
    // 同じ進行の途中までなら残す必要はない
    if (this.lines.some((l) => l.decisions.includes(last) && l.decisions.length > this.decisions.length && this.state === l.decisions[this.decisions.length]?.state)) return;
    this.lines.push({ id: this.nextId++, from: Math.max(0, from), decisions: this.decisions, state: this.state });
    if (this.lines.length > MAX_LINES) this.lines.shift();
  }

  switchTo(id) {
    const line = this.lines.find((l) => l.id === id);
    if (!line) return false;
    this.lines = this.lines.filter((l) => l !== line);
    let i = 0;
    while (i < line.decisions.length && line.decisions[i] === this.decisions[i]) i++;
    this.keep(i);
    this.decisions = line.decisions;
    this.state = line.state;
    return true;
  }

  // 牌譜などの途中の局面を引き継いで、seat の席から自分で打つ
  takeOver(state, seat) {
    Object.assign(this, { state, human: seat, decisions: [], lines: [] });
  }

  // 保存は今の局の判断だけに絞る
  toJSON() {
    const s = this.state;
    return { v: 1, human: this.human, state: s, decisions: this.decisions.filter((d) => d.state.kyoku === s.kyoku && d.state.honba === s.honba) };
  }

  restore(data) {
    if (data?.v !== 1) return false;
    this.state = data.state;
    this.human = data.human ?? 0;
    this.decisions = data.decisions;
    this.lines = [];
    return true;
  }
}

const isRedTile = (t) => t === 16 || t === 52 || t === 88;
