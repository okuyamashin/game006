// 画面の組み立てと操作。局面の判断は model / ai / session に任せる。
import { Session } from '../session.js';
import { kindOf, kindName, tileName, isRed, countKinds } from '../model/tiles.js';
import { limitName } from '../model/score.js';
import { ranking, roundName, isFuriten } from '../model/game.js';
import { shanten } from '../model/shanten.js';
import { tileSymbols, tileSvg, kindSvg } from './tiles.js';
import { renderTable, SEAT_LABEL, indicatorsOf } from './table.js';

const KEY = 'game006-mahjong';
const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 保存できない環境でも遊べる */ } },
};

const session = new Session({ length: 4 });
const prefs = { always: false, open: false, reshuffle: false, fast: false, nocall: false, ...store.get(KEY + '-prefs') };
const ui = { selected: null, revealed: null, tab: 'think', overlay: true, timer: 0, confirmNew: false };

const pct = (x) => (x * 100 < 10 ? (x * 100).toFixed(1) : Math.round(x * 100)) + '%';
const num = (x) => Math.round(x).toLocaleString();
const shantenText = (s) => (s < 0 ? '和了' : s === 0 ? '聴牌' : `${s}向聴`);
const turnOf = (state) => state.rivers[session.human].length + 1;
const rel = (seat) => SEAT_LABEL[(seat - session.human + 4) % 4];

function actionText(a, state) {
  switch (a.type) {
    case 'discard': return (a.riichi ? 'リーチ ' : '打 ') + tileName(a.tile);
    case 'tsumo': return 'ツモ和了';
    case 'ron': return 'ロン和了';
    case 'pass': return `${tileName(state.pending.tile)} を見送り`;
    case 'pon': return `${kindName(kindOf(state.pending.tile))} をポン`;
    case 'chi': return `${tileName(state.pending.tile)} をチー（${a.tiles.map(tileName).join('')}）`;
    case 'minkan': return `${kindName(kindOf(state.pending.tile))} を大明槓`;
    case 'ankan': return `${kindName(a.kind)} を暗槓`;
    case 'kakan': return `${kindName(kindOf(a.tile))} を加槓`;
    case 'kyuushu': return '九種九牌で流局';
    default: return '';
  }
}

// ---- 進行 ----
const skips = (s) => prefs.nocall && s.phase === 'call' && !session.legal().some((a) => a.type === 'ron');

function run() {
  clearTimeout(ui.timer);
  render();
  const s = session.state;
  if (s.phase === 'gameEnd') return save();
  if (session.waiting()) {
    const l = session.legal();
    if (skips(s)) { // 「鳴かない」設定中はロン以外を自動で見送る
      ui.timer = setTimeout(() => { session.act({ type: 'pass' }, { record: false }); run(); }, 20);
      return;
    }
    if (s.phase !== 'roundEnd' && l.length === 1) { // リーチ後のツモ切りなど
      ui.timer = setTimeout(() => act(l[0]), prefs.fast ? 150 : 550);
    }
    return save();
  }
  const quick = s.phase === 'call';
  ui.timer = setTimeout(() => { session.stepOthers(); run(); }, quick ? 20 : prefs.fast ? 90 : 420);
}

function act(action) {
  ui.selected = null; ui.revealed = null; ui.overlay = true; ui.confirmNew = false;
  session.act(action);
  run();
}
const save = () => store.set(KEY, session);
function jumped(ok) {
  if (!ok) return;
  ui.selected = null; ui.revealed = null; ui.overlay = true;
  run();
}

// ---- 描画 ----
function render() {
  const s = session.state, me = session.human;
  const myTurn = session.waiting() && ['discard', 'call'].includes(s.phase) && session.legal().length > 1 && !skips(s);
  const showing = myTurn && (prefs.always || ui.revealed === s);
  const analysis = showing ? session.analyze() : null;
  if (!s.hands[me].includes(ui.selected)) ui.selected = null;
  const mark = ui.selected === null ? null : kindOf(ui.selected);

  $('table').innerHTML = renderTable(s, { human: me, open: prefs.open || s.phase === 'gameEnd', mark });
  $('dora').innerHTML = '<span>ドラ表示</span>' + indicatorsOf(s).map((t) => tileSvg(t)).join('');
  renderHand(s, myTurn, analysis);
  renderActions(s, myTurn);
  renderOverlay(s);
  $('undo').disabled = !session.canUndo();
  for (const b of document.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', b.dataset.tab === ui.tab);
  $('panel').innerHTML = ui.tab === 'think' ? thinkPanel(s, myTurn, analysis) : ui.tab === 'danger' ? dangerPanel(myTurn, analysis) : historyPanel();
  for (const k of ['open', 'fast', 'nocall']) $('opt-' + k).checked = prefs[k];
  $('new').textContent = ui.confirmNew ? '本当に始める' : '新しい対局';
}

function rowFor(analysis, tile, riichi) {
  return analysis?.rows.find((r) => r.action.type === 'discard' && !!r.riichi === !!riichi && r.kind === kindOf(tile) && isRed(r.tile) === isRed(tile));
}

function renderHand(s, myTurn, analysis) {
  const me = session.human, legal = myTurn && s.phase === 'discard' ? session.legal() : [];
  const can = new Set(legal.filter((a) => a.type === 'discard').map((a) => a.tile));
  const best = analysis?.rows[0];
  const hand = s.hands[me].slice().sort((a, b) => a - b);
  if (s.turn === me && s.drawn !== null) { hand.splice(hand.indexOf(s.drawn), 1); hand.push(s.drawn); }
  $('hand').innerHTML = hand.map((t) => {
    const r = rowFor(analysis, t) , top = best?.action.type === 'discard' && best.kind === kindOf(t) && isRed(best.tile) === isRed(t);
    const cls = [t === s.drawn && s.turn === me ? 'drawn' : '', t === ui.selected ? 'sel' : '', top ? 'top' : ''].join(' ');
    const danger = r && r.dealIn > 0.03 ? `<i style="--d:${Math.min(1, r.dealIn / 0.15)}"></i>` : '';
    return `<button class="${cls}" data-tile="${t}" ${can.has(t) ? '' : 'disabled'} aria-label="${tileName(t)}" aria-pressed="${t === ui.selected}">${tileSvg(t)}${danger}</button>`;
  }).join('');
}

function renderActions(s, myTurn) {
  const out = [];
  const legal = session.waiting() ? session.legal() : [];
  let hint = '';
  if (s.phase === 'gameEnd' || s.phase === 'roundEnd') {
    if (!ui.overlay) out.push('<button class="main" data-do="result">結果に戻る</button>');
  } else if (myTurn) {
    legal.forEach((a, i) => {
      if (a.type === 'discard') return;
      const label = { tsumo: 'ツモ', ron: 'ロン', pon: 'ポン', chi: 'チー', minkan: 'カン', ankan: 'カン', kakan: 'カン', pass: '見送る', kyuushu: '九種九牌' }[a.type];
      const tiles = a.tiles ? a.tiles.map((t) => tileSvg(t)).join('') : a.type === 'ankan' ? kindSvg(a.kind) : a.type === 'kakan' ? tileSvg(a.tile) : '';
      out.push(`<button class="${a.type === 'tsumo' || a.type === 'ron' ? 'win' : ''}" data-act="${i}">${label}${tiles}</button>`);
    });
    if (s.phase === 'call') hint = `${rel(s.pending.seat)}の ${tileName(s.pending.tile)} にどう応じる？`;
    else if (ui.selected === null) hint = '切る牌を選んでください';
    else {
      const plain = legal.findIndex((a) => a.type === 'discard' && a.tile === ui.selected && !a.riichi);
      const ri = legal.findIndex((a) => a.type === 'discard' && a.tile === ui.selected && a.riichi);
      if (plain >= 0) out.push(`<button class="main" data-act="${plain}">${tileName(ui.selected)} を切る</button>`);
      if (ri >= 0) out.push(`<button class="win" data-act="${ri}">切ってリーチ</button>`);
    }
  } else hint = s.riichi[session.human] ? 'リーチ中' : `${rel(s.turn)}が考えています`;
  $('actions').innerHTML = (hint ? `<span>${hint}</span>` : '') + out.join('');
  const c = countKinds(s.hands[session.human]);
  const size = s.hands[session.human].length % 3;
  const sh = size ? shanten(c, s.melds[session.human].length) : 0;
  $('status').textContent = ['discard', 'call'].includes(s.phase) ? shantenText(sh) + (size === 1 && sh === 0 && isFuriten(s, session.human) ? '（フリテン）' : '') : '';
}

function thinkPanel(s, myTurn, analysis) {
  const always = `<label class="check"><input type="checkbox" id="opt-always" data-pref="always" ${prefs.always ? 'checked' : ''}>毎回すぐに分析を出す</label>`;
  if (!myTurn) return `<p class="lead">あなたの番になると、ここで候補を比べられます。</p>${always}`;
  if (!analysis) return `<p class="lead">まず自分で一手を決めてから、答え合わせができます。</p><button class="main" data-do="reveal">この局面を分析する</button>${always}`;
  const { rows } = analysis, best = rows[0];
  const sel = ui.selected !== null ? rowFor(analysis, ui.selected) : null;
  const focus = sel || rows.find((r) => r.shanten !== undefined) || best;
  const base = best.ev > 1e5 ? rows.find((r) => r.ev < 1e5)?.ev ?? 0 : best.ev;
  const low = Math.min(...rows.map((r) => r.ev)), span = Math.max(1, base - low);
  const body = rows.map((r) => {
    const a = r.action, win = r.ev > 1e5;
    const name = a.type === 'discard' ? (a.riichi ? '<b>リーチ</b>' : '') + tileSvg(a.tile)
      : a.type === 'pon' || a.type === 'chi' ? `<b>${a.type === 'pon' ? 'ポン' : 'チー'}</b>${a.tiles.map((t) => tileSvg(t)).join('')}`
        : `<b>${{ pass: '見送り', tsumo: 'ツモ', ron: 'ロン', kyuushu: '九種', ankan: '暗槓', kakan: '加槓', minkan: '大明槓' }[a.type]}</b>`;
    const w = win ? 100 : Math.max(2, 100 * (r.ev - low) / span);
    const pickable = a.type === 'discard' ? `data-pick="${a.tile}"` : '';
    return `<tr ${pickable} class="${r === focus ? 'focus' : ''}"><th scope="row">${name}</th><td>${r.shanten === undefined ? '' : shantenText(r.shanten)}</td><td>${r.ukeireCount ?? ''}</td><td>${r.win === undefined ? '' : pct(r.win)}</td><td>${r.value ? num(r.value) : ''}</td><td>${r.dealIn === undefined ? '' : pct(r.dealIn)}</td><td class="ev"><i style="width:${w}%"></i><span>${win ? '和了' : r === rows[0] || r.ev === base ? num(r.ev) : '−' + num(base - r.ev)}</span></td></tr>`;
  }).join('');
  return `<div class="scroll"><table><thead><tr><th>候補</th><th>形</th><th>受入</th><th>和了</th><th>打点</th><th>放銃</th><th>評価</th></tr></thead><tbody>${body}</tbody></table></div>${detail(focus)}${always}
  <p class="note">評価は「和了で得る点」から「放銃で失う点」を引いた見込みで、2位以下は1位との差です。他家の手牌と山は見ずに計算しています。モデルによる推定値で、正解を保証するものではありません。</p>`;
}

function detail(r) {
  if (!r || r.shanten === undefined) return '';
  const a = r.action, out = [];
  if (a.type === 'discard') out.push(`<h3>${actionText(a)}</h3>`);
  if (a.type === 'pon' || a.type === 'chi') out.push(`<h3>${a.type === 'pon' ? 'ポン' : 'チー'}して 打 ${tileName(r.then)}</h3>`);
  if (r.stance) out.push(`<p><b class="${r.stance === '押し' ? 'push' : 'fold'}">${r.stance}</b> ${r.stance === '押し' ? '和了に向かう価値が上回ります。' : '和了を目指すより、放銃を避けるほうが得です。'}${r.shanten === 0 && r.furiten ? 'フリテンのためロンできません。' : ''}</p>`);
  if (r.waits) out.push(`<div class="kinds"><em>待ち</em>${r.waits.map((w) => `<span>${kindSvg(w.kind)}残り${w.rem}枚<br>${w.ron ? 'ロン' + num(w.ron) : w.tsumo ? 'ツモのみ' + num(w.tsumo) : '役なし'}</span>`).join('')}</div>`);
  else if (r.ukeire?.length) out.push(`<div class="kinds"><em>進む牌 ${r.ukeire.filter((u) => u.rem).length}種${r.ukeireCount}枚</em>${r.ukeire.filter((u) => u.rem).map((u) => `<span>${kindSvg(u.kind)}${u.rem}</span>`).join('')}</div>`);
  if (r.dealInBy) out.push(`<ul class="risk">${r.dealInBy.map((x) => `<li>${rel(x.seat)}<b>${pct(x.p)}</b><small>${x.reason}</small></li>`).join('')}</ul>`);
  return `<section class="detail">${out.join('')}</section>`;
}

function dangerPanel(myTurn, analysis) {
  if (!myTurn) return '<p class="lead">あなたの番になると、相手の読みを表示します。</p>';
  if (!analysis) return '<p class="lead">相手が聴牌していそうか、どの牌が危ないかを見積もります。</p><button class="main" data-do="reveal">この局面を分析する</button>';
  const total = Array.from({ length: 34 }, (_, k) => 1 - analysis.opponents.reduce((a, o) => a * (1 - o.tenpai * o.rates[k]), 1));
  return `<ul class="foes">${analysis.opponents.map((o) => `<li><b>${rel(o.seat)}${o.dealer ? '（親）' : ''}</b><span>聴牌 <strong>${o.riichi ? 'リーチ' : pct(o.tenpai)}</strong></span><span>放銃時 <strong>約${num(Math.round(o.loss / 100) * 100)}点</strong></span>${o.flush >= 0 ? `<span>${['萬子', '筒子', '索子'][o.flush]}の染め手気配</span>` : ''}</li>`).join('')}</ul>
  <h3>3人合わせた放銃率</h3><div class="map">${total.map((p, k) => `<div style="--d:${Math.min(1, p / 0.15)}" title="${kindName(k)}">${kindSvg(k)}<small>${p < 0.0005 ? '安全' : pct(p)}</small></div>`).join('')}</div>`;
}

function historyPanel() {
  const ds = session.decisions;
  let out = `<label class="check"><input type="checkbox" id="opt-reshuffle" data-pref="reshuffle" ${prefs.reshuffle ? 'checked' : ''}>戻るとき、まだ見えていない山を混ぜ直す</label>`;
  if (session.lines.length) {
    out += `<h3>やり直す前の進行</h3><ul class="lines">${session.lines.map((l) => {
      const d = l.decisions[Math.min(l.from, l.decisions.length - 1)];
      return `<li><button data-line="${l.id}"><b>${roundName(d.state)} ${turnOf(d.state)}巡目 ${actionText(d.action, d.state)}</b><small>${outcome(l.state)}</small></button></li>`;
    }).reverse().join('')}</ul>`;
  }
  if (!ds.length) return out + '<p class="lead">打った手がここに並び、選ぶとその直前からやり直せます。</p>';
  const losses = ds.filter((d) => d.review.loss !== null);
  const agree = ds.filter((d) => d.review.loss !== null && d.review.loss <= 50).length;
  out += `<h3>打った手 ${ds.length}回・推奨とほぼ同じ ${Math.round(100 * agree / Math.max(1, ds.length))}%・差の平均 ${num(losses.reduce((a, d) => a + d.review.loss, 0) / Math.max(1, losses.length))}点</h3><ol class="log">`;
  let round = '';
  for (let i = ds.length - 1; i >= 0; i--) {
    const d = ds[i], r = d.review, name = `${roundName(d.state)} ${d.state.honba}本場`;
    if (name !== round) { out += `<li class="sep">${name}</li>`; round = name; }
    const grade = r.missedWin ? 'bad' : r.loss <= 50 ? 'good' : r.loss <= 400 ? 'so' : 'bad';
    const verdict = r.missedWin ? '和了を見逃し' : r.loss <= 50 ? 'ほぼ最善' : `−${num(r.loss)}点　推奨 ${actionText(r.best, d.state)}`;
    out += `<li><button data-go="${i}"><span>${turnOf(d.state)}巡目</span><b>${actionText(d.action, d.state)}</b><small class="${grade}">${verdict}</small></button></li>`;
  }
  return out + '</ol>';
}

function outcome(s) {
  if (s.result && (s.phase === 'roundEnd' || s.phase === 'gameEnd')) {
    const d = s.result.delta[session.human];
    const what = s.result.type === 'draw' ? s.result.reason : s.result.wins.map((w) => rel(w.seat) + (w.from === null ? 'ツモ' : 'ロン')).join('・');
    return `${roundName(s)} ${what}（${d >= 0 ? '+' : '−'}${num(Math.abs(d))}）`;
  }
  return `${roundName(s)} ${turnOf(s)}巡目まで`;
}

function renderOverlay(s) {
  const el = $('overlay');
  const on = ui.overlay && (s.phase === 'roundEnd' || s.phase === 'gameEnd');
  el.hidden = !on;
  if (!on) { el.innerHTML = ''; return; }
  const me = session.human;
  if (s.phase === 'gameEnd') {
    el.innerHTML = `<div><h2>対局終了</h2><ol class="final">${s.final.map((p) => `<li class="${p === me ? 'me' : ''}"><b>${rel(p)}</b><span>${num(s.scores[p])}</span></li>`).join('')}</ol><div class="row"><button data-do="review">振り返る</button><button class="main" data-do="new">新しい対局</button></div></div>`;
    return;
  }
  const r = s.result;
  let body = '';
  if (r.type === 'win') {
    for (const w of r.wins) {
      const hand = s.hands[w.seat].slice();
      if (w.from === null) hand.splice(hand.indexOf(w.tile), 1);
      const limit = limitName(w.han, w.fu, w.yakuman);
      body += `<h2>${rel(w.seat)}の${w.from === null ? 'ツモ' : 'ロン'}和了</h2>${w.from === null ? '' : `<p>${rel(w.from)}が放銃</p>`}
      <div class="show">${hand.map((t) => tileSvg(t)).join('')}<i></i>${tileSvg(w.tile)}${s.melds[w.seat].map((m) => '<i></i>' + m.tiles.map((t) => tileSvg(t)).join('')).join('')}</div>
      <p class="yaku">${w.yaku.map((y) => `<span>${y.name}${w.yakuman ? '' : ` ${y.han}`}</span>`).join('')}</p>
      <p class="pts">${w.yakuman ? '' : `${w.han}翻${w.fu}符 `}${limit} <strong>${num(w.points)}点</strong></p>`;
    }
    if (r.ura.length) body += `<p class="ura">裏ドラ表示 ${r.ura.map((t) => tileSvg(t)).join('')}</p>`;
  } else body = `<h2>${r.reason}</h2>${r.abort ? '' : `<p>聴牌: ${r.tenpai.map(rel).join('・') || 'なし'}</p>`}`;
  body += `<ul class="delta">${ranking(s).map((p) => `<li class="${p === me ? 'me' : ''}"><b>${rel(p)}</b><span>${num(s.scores[p])}</span><em class="${r.delta[p] < 0 ? 'neg' : ''}">${r.delta[p] ? (r.delta[p] > 0 ? '+' : '−') + num(Math.abs(r.delta[p])) : ''}</em></li>`).join('')}</ul>`;
  el.innerHTML = `<div>${body}<div class="row"><button data-do="review">この局を振り返る</button><button class="main" data-do="next">次へ</button></div></div>`;
}

// ---- 操作 ----
function pickTile(t) {
  if (!session.waiting() || session.state.phase !== 'discard') return;
  const i = session.legal().find((a) => a.type === 'discard' && a.tile === t && !a.riichi);
  if (!i) return;
  if (ui.selected === t) return act(i); // 同じ牌をもう一度押すと打牌
  ui.selected = t;
  render();
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-tile],[data-act],[data-do],[data-tab],[data-go],[data-line],[data-pick]');
  if (!el || el.disabled) return;
  const d = el.dataset;
  if (d.tile) return pickTile(Number(d.tile));
  if (d.act) { const a = session.waiting() && session.legal()[Number(d.act)]; if (a) act(a); return; }
  if (d.tab) { ui.tab = d.tab; return render(); }
  if (d.pick) { ui.selected = Number(d.pick); return render(); }
  if (d.go) return jumped(session.goTo(Number(d.go), prefs));
  if (d.line) return jumped(session.switchTo(Number(d.line)));
  switch (d.do) {
    case 'undo': return jumped(session.undo(prefs));
    case 'reveal': ui.revealed = session.state; return render();
    case 'review': ui.overlay = false; ui.tab = 'log'; render(); return $('panel').scrollIntoView({ block: 'nearest' });
    case 'result': ui.overlay = true; return render();
    case 'next': return act({ type: 'next' });
    case 'new':
      if (!ui.confirmNew && session.state.phase !== 'gameEnd') { ui.confirmNew = true; return render(); }
      ui.confirmNew = false;
      session.start(Number($('length').value));
      return jumped(true);
  }
});
document.addEventListener('change', (e) => {
  const k = e.target.dataset?.pref;
  if (!k) return;
  prefs[k] = e.target.checked;
  store.set(KEY + '-prefs', prefs);
  if (k === 'nocall' || k === 'fast') run(); else render();
});
document.addEventListener('keydown', (e) => {
  if (e.target.closest('input,select,textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    const tiles = [...document.querySelectorAll('#hand button:not(:disabled)')].map((b) => Number(b.dataset.tile));
    if (!tiles.length) return;
    const i = tiles.indexOf(ui.selected), step = e.key === 'ArrowLeft' ? -1 : 1;
    ui.selected = tiles[i < 0 ? tiles.length - 1 : (i + step + tiles.length) % tiles.length];
    e.preventDefault();
    render();
  } else if (e.key === 'Enter' && ui.selected !== null && !e.target.closest('button')) pickTile(ui.selected);
  else if (e.key === 'z') jumped(session.undo(prefs));
});

document.body.insertAdjacentHTML('afterbegin', tileSymbols());
const saved = store.get(KEY);
if (saved) { try { session.restore(saved); $('length').value = String(session.state.length); } catch { session.start(4); } }
run();
