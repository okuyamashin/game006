// 「自分の手」「相手を読む」「牌譜」の欄を作る。計算は ai / replay に任せ、ここは表示だけ。
import { kindName, countKinds } from '../model/tiles.js';
import { waitsOf, shanten } from '../model/shanten.js';
import { yakuRoutes, winningHands, tileBudget } from '../ai/plans.js';
import { readTable, LEVELS, CATALOG } from '../ai/reading.js';
import { readOpponents, unseenCounts } from '../ai/danger.js';
import { tileSvg, kindSvg } from './tiles.js';
import { SEAT_LABEL, escapeText } from './table.js';

const num = (x) => Math.round(x).toLocaleString();
const pct = (x) => (x * 100 < 10 ? (x * 100).toFixed(1) : Math.round(x * 100)) + '%';
const label = (seat, me) => SEAT_LABEL[(seat - me + 4) % 4];
const withTiles = (text) => text.replace(/\[\[(\d+)\]\]/g, (_, k) => kindSvg(Number(k), 'tile inl'));

// ---- 自分の手 ----
export function handPanel(view, selected) {
  const fourteen = view.hand.length % 3 === 2;
  const cut = fourteen && selected !== null && view.hand.includes(selected) ? selected : null;
  const hand = cut === null ? view.hand : view.hand.filter((t) => t !== cut);
  const b = tileBudget(view), w = winningHands(view, hand), routes = yakuRoutes(view, hand);
  let out = `<p class="when">${cut !== null ? `${tileSvg(cut, 'tile inl')} を切った後の手` : fourteen ? '今の手（牌を選ぶと、切った後の形に変わります）' : '今の手'}</p>`;

  if (w.shanten < 0) out += '<h2>和了形です</h2>';
  else if (w.waits) out += waitsBlock(w, b, view);
  else out += `<h2>${w.shanten === 0 ? '切る牌しだいで聴牌' : `聴牌まであと${w.shanten}枚`}</h2>`;

  if (w.forms.length && !w.waits) {
    const top = w.forms.slice(0, 7);
    out += `<h3>${w.shanten === 0 ? '聴牌に取ったとき' : '次に進んで和了したとき'}の役と点数</h3><ul class="forms">${top.map((f) => `<li><span class="bar" style="width:${Math.max(3, 100 * f.share / top[0].share)}%"></span><b>${f.name}</b><span>${f.high ? (f.low === f.high ? num(f.low) : `${num(f.low)}〜${num(f.high)}`) + '点' : '和了できない'}</span><small>なりやすさ ${pct(f.share)}　当たり牌 ${f.waits.slice(0, 8).map((x) => kindSvg(x.kind, 'tile inl')).join('')}${f.waits.length > 8 ? 'ほか' : ''}</small></li>`).join('')}</ul><p class="note">点数はロン、裏ドラと一発なし。なりやすさは、必要な牌の残り枚数の比です。</p>`;
  }

  out += `<h3>役ごとの近さ</h3>${routes.length ? `<ul class="routes">${routes.slice(0, 9).map((r) => `<li><div><b>${r.name}</b><strong>${r.distance ? `あと${r.distance}枚` : '完成'}</strong><span>${r.openPoints ? `約${num(r.points)}点（鳴くと約${num(r.openPoints)}点）` : `約${num(r.points)}点`}</span></div><small>${r.note}。${r.callable ? '鳴ける' : '鳴くと消える'}</small>${needBlock(r)}</li>`).join('')}</ul>` : '<p>近い役がありません。守りも考える場面です。</p>'}<p class="note">「あと何枚」は、その役で和了するまでに必要な牌の数です。点数は手の中のドラを含めたロンの目安で、鳴いていなければリーチ込み。役が重なるともっと高くなります。</p>`;

  out += `<h3>残りの牌</h3><dl class="budget"><div><dt>山（ツモれる牌）</dt><dd>${b.wall}枚</dd></div><div><dt>あなたのツモ</dt><dd>あと約${b.draws}回</dd></div><div><dt>あなたから見えない牌</dt><dd>${b.total}枚</dd></div></dl>
  <p class="note">見えない牌 ${b.total}枚 ＝ 山 ${b.wall}枚 ＋ 他家の手 ${b.others}枚 ＋ 王牌 ${b.dead}枚。1枚が山にある割合は約${pct(b.inWall)}です。</p>
  <details><summary>牌ごとの残り枚数</summary><div class="map">${b.unseen.map((n, k) => `<div class="${n ? '' : 'gone'}">${kindSvg(k)}<small>${n}枚</small></div>`).join('')}</div></details>`;
  return out;
}

function needBlock(r) {
  const row = (head, tiles, more = '') => `<div class="need"><em>${head}</em>${tiles}${more}</div>`;
  const tile = (t) => `<span>${kindSvg(t.kind)}${t.rem}</span>`;
  if (r.key.length) return row('この役に欠かせない牌（数字は残り枚数）', r.key.map((t) => `<span>${kindSvg(t.kind)}${t.rem}${t.need > 1 ? `（${t.need}枚必要）` : ''}</span>`).join(''));
  if (!r.tiles.length) return '';
  return row(`${r.fixed ? '役の形はできています。' : ''}次に欲しい牌 残り${r.remaining}枚`, r.tiles.slice(0, 12).map(tile).join(''), r.tiles.length > 12 ? '<span>ほか</span>' : '');
}

function waitsBlock(w, b, view) {
  const total = w.waits.reduce((a, x) => a + x.rem, 0), riichi = view.riichi[view.seat];
  return `<h2>聴牌　当たり牌 残り${total}枚</h2>${w.furiten ? '<p class="warn">フリテンです。自分で捨てた牌、または見逃した牌が待ちに含まれるため、ロンできません。ツモなら和了できます。</p>' : ''}
  <ul class="waits">${w.waits.map((x) => {
    const e = x.ron || x.tsumo;
    const yaku = e ? e.yaku.map((y) => `${y.name}${e.yakuman ? '' : y.han}`).join('・') : '役なし（ロンできない）';
    return `<li>${kindSvg(x.kind)}<div><b>${x.ron ? `ロン ${num(x.ron.points)}点` : 'ロン不可'}</b> <b>${x.tsumo ? `ツモ ${num(x.tsumo.points)}点` : 'ツモ不可'}</b><small>${yaku}${riichi || !x.ron ? '' : x.dama ? `　リーチしないと ${num(x.dama.points)}点` : '　リーチしないと役なし'}</small></div><strong>残り${x.rem}枚</strong></li>`;
  }).join('')}</ul><p class="note">見えていない${total}枚のうち、山にあるのは平均 約${(total * b.inWall).toFixed(1)}枚。残りは他家の手か王牌の中です。点数は裏ドラと一発なし${view.riichi[view.seat] || view.melds[view.seat].some((m) => m.type !== 'ankan') ? '' : '、リーチした場合'}。</p>`;
}

// ---- 相手を読む ----
export function readingItems(view, me) {
  const r = readTable(view);
  const groups = [...r.foes.map((f) => ({ id: String(f.seat), name: label(f.seat, me), foe: f, notes: f.notes })), { id: 'table', name: '場全体', notes: r.table }];
  return groups;
}

export function readPanel(view, me, pos, { speech, speaking, answer }) {
  const groups = readingItems(view, me);
  const g = groups.find((x) => x.id === pos.group) || groups[0], i = Math.min(pos.index, g.notes.length - 1), n = g.notes[i];
  let out = `<div class="chips">${groups.map((x) => `<button data-read="${x.id}" aria-pressed="${x === g}">${x.name}${x.foe?.riichi ? '<b>リーチ</b>' : ''}</button>`).join('')}</div>`;
  if (g.foe) out += `<p class="when">聴牌の見込み ${g.foe.riichi ? '確定' : pct(g.foe.tenpai)}　放銃したら約${num(Math.round(g.foe.loss / 100) * 100)}点</p>`;
  out += `<article class="lesson ${n.level}"><header><span>${LEVELS[n.level]}</span><small>${i + 1} / ${g.notes.length}</small></header><h2>${withTiles(n.title)}</h2>
  <h4>見えること</h4><p>${withTiles(n.see)}</p><h4>考えられること</h4><p>${withTiles(n.think)}</p><h4>使い方</h4><p>${withTiles(n.use)}</p>
  <div class="row"><button data-step="-1" ${i === 0 && g === groups[0] ? 'disabled' : ''}>前へ</button>${speech ? `<button data-do="speak">${speaking ? '止める' : '声で聞く'}</button>` : ''}<button class="main" data-step="1" ${i === g.notes.length - 1 && g === groups.at(-1) ? 'disabled' : ''}>次へ</button></div></article>`;
  if (n.tiles.length) out += '<p class="note">卓の上で、根拠になった牌を橙色の枠で示しています。</p>';
  if (g.foe) out += answer ? answerBlock(answer, Number(g.id), me) : '<button data-do="answer">答え合わせ：この人の手牌を見る</button>';
  out += dangerMap(view) + `<details><summary>麻雀で手がかりになる情報の一覧</summary><ul class="catalog">${CATALOG.map(([t, l, d]) => `<li><b>${t}</b><span class="tag ${l}">${LEVELS[l]}</span><p>${d}</p></li>`).join('')}</ul><p class="note">確実＝ルール上まちがいない。有力＝当てにしてよいが例外がある。気配＝外れることも多いが、重なると強くなる。</p></details>`;
  return out;
}

function answerBlock(state, seat, me) {
  const hand = state.hands[seat].slice().sort((a, b) => a - b), c = countKinds(hand), n = state.melds[seat].length;
  let text;
  if (hand.length % 3 === 1) {
    const s = shanten(c, n);
    text = s === 0 ? `聴牌しています。待ちは ${waitsOf(c, n).map((k) => kindSvg(k, 'tile inl')).join('')}` : `まだ聴牌していません（${s}向聴）。`;
  } else text = `${shanten(c, n) <= 0 ? '聴牌に取れる手です。' : `まだ${shanten(c, n)}向聴です。`}`;
  return `<section class="answer"><h3>${label(seat, me)}の実際の手</h3><div class="show">${hand.map((t) => tileSvg(t)).join('')}</div><p>${text}</p></section>`;
}

function dangerMap(view) {
  const foes = readOpponents(view, unseenCounts(view));
  const total = Array.from({ length: 34 }, (_, k) => 1 - foes.reduce((a, o) => a * (1 - o.tenpai * o.rates[k]), 1));
  return `<details><summary>牌ごとの危険度（3人合わせた放銃率）</summary><div class="map">${total.map((p, k) => `<div style="--d:${Math.min(1, p / 0.15)}" title="${kindName(k)}">${kindSvg(k)}<small>${p < 0.0005 ? '安全' : pct(p)}</small></div>`).join('')}</div></details>`;
}

// 読み上げ用の文。牌と専門用語を読みに直す
const READ = [['聴牌', 'テンパイ'], ['和了', 'あがり'], ['向聴', 'シャンテン'], ['放銃', 'ほうじゅう'], ['現物', 'げんぶつ'], ['両面', 'リャンメン'], ['嵌張', 'カンチャン'], ['辺張', 'ペンチャン'], ['双碰', 'シャンポン'], ['単騎', 'たんき'], ['対子', 'トイツ'], ['雀頭', 'じゃんとう'], ['面子', 'メンツ'], ['順子', 'シュンツ'], ['刻子', 'コーツ'], ['断幺九', 'タンヤオ'], ['平和', 'ピンフ'], ['対々和', 'トイトイ'], ['混一色', 'ホンイツ'], ['清一色', 'チンイツ'], ['七対子', 'チートイツ'], ['国士無双', 'こくしむそう'], ['三色同順', 'さんしょく'], ['一気通貫', 'いっつう'], ['役牌', 'やくはい'], ['染め手', 'そめて'], ['巡目', 'じゅんめ'], ['字牌', 'じはい'], ['数牌', 'シューパイ'], ['手出し', 'てだし'], ['筋', 'すじ'], ['翻', 'ハン'], ['萬子', 'マンズ'], ['筒子', 'ピンズ'], ['索子', 'ソーズ'], ['連荘', 'れんちゃん'], ['捨て牌', 'すてはい'], ['牌', 'はい']];
const HONOR = ['トン', 'ナン', 'シャー', 'ペー', 'ハク', 'ハツ', 'チュン'];
export function spoken(n) {
  let t = `${n.title}。${n.see}${n.think}${n.use}`.replace(/\[\[(\d+)\]\]/g, (_, k) => (k >= 27 ? HONOR[k - 27] : `${(k % 9) + 1}${['マン', 'ピン', 'ソー'][(k / 9) | 0]}`) + '、').replace(/、(?=[がをにはでともの。、）])/g, '');
  for (const [a, b] of READ) t = t.replaceAll(a, b);
  return t;
}

// ---- 牌譜 ----
export function recordPanel(rp, error, describe) {
  if (!rp) {
    return `<h2>牌譜を一手ずつ追う</h2><p>牌譜を貼り付けると、その対局を卓の上で再生します。次の一手を予想してから進めたり、途中の局面から自分で打ったりできます。</p>
    <label for="record-text">牌譜の内容</label><textarea id="record-text" rows="5" placeholder='{"title":…,"log":[…]} または <mjloggm …>'></textarea>${error ? `<p class="warn">${escapeText(error)}</p>` : ''}
    <div class="row left"><button class="main" data-do="load">この牌譜を開く</button><label class="file">ファイルから開く<input type="file" id="record-file" accept=".json,.mjlog,.xml,.txt,.gz"></label></div>
    <h3>牌譜が手元にないとき</h3><p>AI同士の1局をその場で作って追えます。プロの対局ではありません。</p><button data-do="sample">AI同士の対局を見る</button>
    <h3>使える形式</h3><p class="note">tenhou.net/6 と同じ書式の JSON と、mjlog 形式（.gz も可）が読めます。4人打ちのみです。読み込んだ内容は、このページの外へ送りません。</p><p class="note">自分で書き起こしたものなど、使ってよい牌譜を開いてください。天鳳で公開されている牌譜は、天鳳での対戦を必要としないサービスへの応用が認められていないため、使う前に天鳳への確認が必要です。</p>`;
  }
  const rd = rp.record.rounds[rp.round];
  return `<h2>${escapeText(rp.record.title)}</h2>
  <div class="row left"><label for="rp-round">局</label><select id="rp-round">${rp.record.rounds.map((r, i) => `<option value="${i}" ${i === rp.round ? 'selected' : ''}>${escapeText(r.name)}</option>`).join('')}</select>
  <label for="rp-seat">視点</label><select id="rp-seat">${rp.record.names.map((x, i) => `<option value="${i}" ${i === rp.seat ? 'selected' : ''}>${escapeText(x)}</option>`).join('')}</select></div>
  <label class="check"><input type="checkbox" data-pref="guess" id="opt-guess" ${rp.guess ? 'checked' : ''}>自分の視点の一手は、進めるまで隠す</label>
  ${rd.note ? `<p class="warn">${escapeText(rd.note)}</p>` : ''}
  <div class="row left"><button class="main" data-do="takeover" ${rd.frames[rp.index].state.phase === 'roundEnd' ? 'disabled' : ''}>この局面から自分で打つ</button><button data-do="close">牌譜を閉じる</button></div>
  <h3>ここまでの手</h3><ol class="log">${rd.frames.slice(0, rp.index).map((f, i) => ({ f, i })).slice(-14).reverse().map(({ f, i }) => `<li><button data-frame="${i}"><b>${describe(f)}</b></button></li>`).join('') || '<li class="sep">開始</li>'}</ol>`;
}
