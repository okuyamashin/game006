// 相手の捨て牌・鳴きから読めることを、言葉で説明する。使うのは公開情報（viewOf の結果）だけ。
// 各項目: { level, title, see: 見えること, think: 考えられること, use: 使い方, tiles: 根拠になる牌の id }
// 文中の [[k]] は牌の種類 k。画面では絵、読み上げでは読みに置き換える。
import { kindOf, isRed, isYaochu, isHonor, doraFromIndicator } from '../model/tiles.js';
import { readOpponents, unseenCounts } from './danger.js';

export const LEVELS = { sure: '確実', strong: '有力', hint: '気配' };
const RANK = { sure: 0, strong: 1, hint: 2 };
const SUITS = ['萬子', '筒子', '索子'];
const T = (k) => `[[${k}]]`;
const list = (ks, max = 9) => ks.slice(0, max).map(T).join('') + (ks.length > max ? 'など' : '');
const uniq = (a) => [...new Set(a)];
const suit = (k) => (k >= 27 ? 3 : (k / 9) | 0);
const middle = (k) => k < 27 && k % 9 >= 2 && k % 9 <= 6;

export function readTable(view) {
  const unseen = unseenCounts(view), foes = readOpponents(view, unseen);
  return {
    table: tableNotes(view, unseen),
    foes: foes.map((o) => ({ seat: o.seat, tenpai: o.tenpai, loss: o.loss, riichi: o.riichi, notes: foeNotes(view, o, unseen) })),
  };
}

function foeNotes(view, o, unseen) {
  const { seat } = o, river = view.rivers[seat], melds = view.melds[seat].filter((m) => m.type !== 'ankan');
  const notes = [];
  const add = (level, title, see, think, use, tiles = []) => notes.push({ level, title, see, think, use, tiles });
  const doras = view.indicators.map((t) => doraFromIndicator(kindOf(t)));
  const own = uniq(river.map((r) => kindOf(r.tile)));
  const turn = river.length;
  const yakuhai = (k) => k >= 31 || k === 27 + view.roundWind || k === 27 + view.seatWinds[seat];
  const threat = o.riichi || o.tenpai >= 0.3;

  // --- リーチ ---
  const ri = river.findIndex((r) => r.riichi);
  if (o.riichi && ri >= 0) {
    const at = ri + 1, r = river[ri], k = kindOf(r.tile);
    add('sure', `${at}巡目のリーチ`, `${at}巡目に${T(k)}を切ってリーチしました。聴牌は確定です。`,
      at <= 6 ? '早いリーチです。捨て牌が少なく、待ちを絞る手がかりはあまりありません。' : at >= 12 ? '遅いリーチです。待ちが悪くても勝負してきた可能性や、他家を止めたい狙いも考えられます。' : '標準的な速さのリーチです。両面待ちが一番多い、と考えておくのが基本です。',
      '自分の手が遠いなら、まず現物から切ります。攻め返すのは、聴牌か、高くて良い形の1向聴が目安です。', [r.tile]);
    if (!r.tsumogiri && k < 27) {
      const near = [k - 2, k - 1, k + 1, k + 2].filter((x) => x >= 0 && suit(x) === suit(k) && !o.safe.has(x));
      if (near.length) add('hint', '宣言牌のまわり', `リーチの瞬間に手の中から${T(k)}が出ました。`, `最後まで持っていた牌なので、近くの形と関係していたかもしれません。たとえば隣の牌とくっついた形から、余った1枚を切った場合です。`, `${list(near)}は、少しだけ注意度を上げます。ただし、ただの安全牌だった場合もあります。`, [r.tile]);
    }
    const passed = view.passed[seat].filter((x) => !own.includes(x));
    if (passed.length) add('sure', 'リーチ後に通った牌', `リーチのあと、ほかの人が切った${list(passed)}にロンがかかりませんでした。`, 'リーチ後に見逃すと、その牌ではもうロンできません（フリテン）。だから今後も当たりません。', `${list(passed)}は、この人には完全に安全です。`);
  }

  // --- 現物と筋と壁 ---
  if (own.length && threat) {
    add('sure', '自分で切った牌では当たれない', `この人の捨て牌は${list(own)}です。`, '自分が切った牌を含む待ちでは、ロン和了できません。これがフリテンのルールです。', `あなたの手にこの中の牌があれば、この人には必ず通ります。`, river.map((r) => r.tile).slice(0, 18));
    const suji = [];
    for (let k = 0; k < 27; k++) {
      if (o.safe.has(k)) continue;
      const r = k % 9, sides = [...(r >= 3 ? [k - 3] : []), ...(r <= 5 ? [k + 3] : [])];
      if (sides.every((x) => o.safe.has(x))) suji.push(k);
    }
    if (suji.length) {
      const why = river.filter((r) => suji.some((k) => k % 9 !== kindOf(r.tile) % 9 && suit(k) === suit(kindOf(r.tile)) && Math.abs(k - kindOf(r.tile)) === 3)).map((r) => r.tile);
      add('strong', '筋で両面待ちが消える', `切られた牌から3つ離れた${list(suji)}が「筋」です。`, '両面待ちは、3つ離れた2種類で待つ形です。片方が当たらないなら、もう片方でもロンできません。一番多い両面待ちが消えるので、危険度が下がります。', `現物がないときの次の候補です。ただし嵌張・辺張・双碰・単騎の待ちには当たります。`, why);
    }
  }

  // --- 切る順番 ---
  const early = river.slice(0, 5);
  if (turn >= 4) {
    const mids = early.filter((r) => middle(kindOf(r.tile)));
    const honors = early.filter((r) => isHonor(kindOf(r.tile)));
    if (mids.length >= 3) {
      add('hint', '真ん中の牌を早く切っている', `最初の5巡で、使いやすい中ほどの牌${list(mids.map((r) => kindOf(r.tile)))}を切りました。`, '普通は字牌や端から切ります。逆なら、国士無双・チャンタ・染め手・七対子など、特別な手か、すでに形が決まった速い手かもしれません。', '字牌や1・9を「安全そう」と思い込まないほうが無難です。', mids.map((r) => r.tile));
    } else if (honors.length >= 3) {
      add('hint', '字牌からの普通の進行', `序盤に字牌${list(honors.map((r) => kindOf(r.tile)))}を切りました。`, '数牌を中心に、平和や断幺九のような素直な手を作っていると考えるのが自然です。', '中ほどの数牌が主な危険牌になります。', honors.map((r) => r.tile));
    }
    const first = early.find((r) => middle(kindOf(r.tile)) && !r.tsumogiri);
    if (first && threat && mids.length < 3) {
      const k = kindOf(first.tile), r = k % 9;
      const outside = (r <= 4 ? [k - 2, k - 1] : [k + 1, k + 2]).filter((x) => x >= 0 && suit(x) === suit(k) && !o.safe.has(x));
      if (outside.length) add('hint', '早切りの外側', `序盤のうちに手の中から${T(k)}を切りました。`, `もし外側の${list(outside)}を使う形があったなら、つながる${T(k)}を残しておくはずです。だから、その外側は持っていない可能性が上がります。`, `${list(outside)}は少し安全寄りです。筋や現物ほどは信用しません。`, [first.tile]);
    }
  }
  // 少ない色
  if (turn >= 6 && o.flush < 0) {
    const n = [0, 0, 0, 0];
    for (const r of river) n[suit(kindOf(r.tile))]++;
    const nums = n[0] + n[1] + n[2], s = [0, 1, 2].sort((a, b) => n[a] - n[b])[0], other = [0, 1, 2].filter((x) => x !== s);
    const blocked = melds.some((m) => m.kind < 27 && suit(m.kind) !== s);
    if (nums >= 5 && n[s] === 0 && !blocked) {
      add(n[3] <= 1 && turn >= 8 ? 'strong' : 'hint', `${SUITS[s]}が1枚も出ていない`, `${turn}枚切って、${SUITS[s]}が0枚です。`, `${SUITS[s]}を集めているか、たまたま${SUITS[s]}の形が良くて切る必要がないか、のどちらかです。${n[3] <= 1 ? '字牌も少ないので、混一色の気配があります。' : '字牌は切っているので、混一色とは限りません。'}`, `${SUITS[s]}は待ちになりやすい色です。${SUITS[other[0]]}や${SUITS[other[1]]}のほうを先に切ります。`);
    }
  }

  // --- 手出しとツモ切り ---
  if (turn >= 5) {
    let run = 0;
    for (let i = turn - 1; i >= 0 && river[i].tsumogiri && !river[i].riichi; i--) run++;
    if (run >= 3 && !o.riichi) {
      add('hint', `${run}巡続けてツモ切り`, `引いた牌をそのまま切ることが${run}回続いています。`, '手の中身は変わっていません。もう聴牌している、形が決まって特定の牌を待っている、または良い牌が来ていない、のどれかです。', turn >= 9 ? '中盤以降なので、黙って聴牌している可能性も頭に入れます。' : 'まだ序盤なので、強く警戒するほどではありません。', river.slice(-run).map((r) => r.tile));
    }
    const last = river.at(-1);
    if (!o.riichi && !last.tsumogiri && turn >= 5) {
      let before = 0;
      for (let i = turn - 2; i >= 0 && river[i].tsumogiri; i--) before++;
      const k = kindOf(last.tile);
      if (before >= 3) add('strong', 'ツモ切りの後の手出し', `${before}巡ツモ切りが続いたあと、手の中から${T(k)}を切りました。`, '有効な牌を引いて、手が1つ進んだ合図です。聴牌したか、待ちが良くなったかもしれません。', 'ここから警戒を一段上げます。', [last.tile]);
      else if (turn >= 8 && isHonor(k)) add('hint', '終盤まで持っていた字牌を手放した', `${turn}巡目に、手の中から${T(k)}を切りました。`, '字牌は安全牌として残されることが多い牌です。それが要らなくなったなら、手が聴牌かその一歩手前まで進んだのかもしれません。', '次の1、2巡に切られる牌とリーチに注目します。', [last.tile]);
    }
    // 対子落とし・ターツ落とし
    for (let i = turn - 2; i >= Math.max(0, turn - 5); i--) {
      const a = river[i], b = river[i + 1], x = kindOf(a.tile), y = kindOf(b.tile);
      if (a.tsumogiri || b.tsumogiri || a.riichi || b.riichi) continue;
      if (x === y) { add('hint', '同じ牌を2枚続けて切った', `${T(x)}を2枚、続けて手の中から切りました。`, '対子を崩しています。雀頭がほかにある、順子の手に決めた、または守りに入って安全牌を切っている、などが考えられます。', '対々和や七対子の可能性は下がります。直前に誰かが攻めているなら、オリのサインかもしれません。', [a.tile, b.tile]); break; }
      if (x < 27 && suit(x) === suit(y) && Math.abs(x - y) <= 2) { add('hint', '並んだ2枚を続けて切った', `${T(x)}と${T(y)}を続けて手の中から切りました。`, 'あと1枚で順子になる形を、わざわざ捨てています。もっと良い形がそろっているか、攻めるのをやめたか、どちらかです。', '余裕のある手なら残りの待ちは良い形です。別の色を警戒します。', [a.tile, b.tile]); break; }
    }
  }

  // --- ドラ ---
  const cutDora = river.filter((r) => doras.includes(kindOf(r.tile)) || isRed(r.tile));
  if (cutDora.length) add(cutDora.at(-1).tsumogiri ? 'hint' : 'strong', 'ドラを切った', `点数の高くなる${list(uniq(cutDora.map((r) => kindOf(r.tile))))}を手放しました。`, '高くなる牌を捨てても惜しくない状態です。形が決まった手、つまり聴牌か1向聴が近い、または速さを優先しています。', '打点は下がりますが、手の進みは早いと見ておきます。', cutDora.map((r) => r.tile));

  // --- 鳴き ---
  if (melds.length) {
    const all = melds.flatMap((m) => m.tiles), kinds = all.map(kindOf);
    const yk = melds.filter((m) => m.type !== 'chi' && yakuhai(m.kind));
    const ids = all;
    if (yk.length) add('sure', '役牌を鳴いた', `${list(yk.map((m) => m.kind))}を鳴いています。`, 'これだけで役が確定しました。残りはどんな形でも和了できるので、とにかく速い手です。', '待ちの形に制限がありません。1・9や字牌も当たりえます。', yk.flatMap((m) => m.tiles));
    if (o.flush >= 0) add('strong', `${SUITS[o.flush]}の染め手`, `鳴いた牌が${SUITS[o.flush]}と字牌だけで、${SUITS[o.flush]}をほとんど切っていません。`, '混一色や清一色の可能性が高い形です。鳴いても2翻から5翻あり、高くなりやすい手です。', `${SUITS[o.flush]}と、まだ見えていない字牌を切らないようにします。ほかの色は比較的安全です。`, ids);
    if (!yk.length) {
      if (melds.length >= 2 && melds.every((m) => m.type !== 'chi')) add('strong', '対々和の気配', `${melds.length}つともポンです。`, '全部を3枚組にする対々和が考えられます。待ちは双碰か単騎なので、筋は役に立ちません。', '場に1枚も出ていない牌を避け、2枚以上見えている牌を選びます。', ids);
      if (kinds.every((k) => !isYaochu(k)) && o.flush < 0) add('strong', '断幺九が本命', `鳴いた牌が2から8だけです。役牌はありません。`, '鳴いた手にも役が必要です。一番ありそうなのは断幺九です。', '断幺九なら、1・9・字牌では当たりません。3から7の中ほどを警戒します。', ids);
      else if (o.flush < 0 && !(melds.length >= 2 && melds.every((m) => m.type !== 'chi'))) add('hint', '役がまだ見えない鳴き', `${list(uniq(kinds))}を鳴きましたが、役が確定していません。`, '断幺九は消えています。役牌を手の中に持っている、三色同順・一気通貫・チャンタを狙っている、あるいは混一色へ向かう途中、などが候補です。', `まだ出ていない役牌（${list([27 + view.roundWind, 27 + view.seatWinds[seat], 31, 32, 33].filter((k, i, a) => a.indexOf(k) === i && unseen[k] >= 2)) || '残りわずか'}）を切るときは、鳴かれることも考えます。`, ids);
    }
    const chi = melds.filter((m) => m.type === 'chi').at(-1);
    if (chi) {
      const c = kindOf(chi.called), rest = chi.tiles.filter((t) => t !== chi.called).map(kindOf).sort((a, b) => a - b), at = turn && river.filter((r) => r.n < chi.at).length + 1;
      const shape = rest[1] - rest[0] === 2 ? '嵌張' : rest[0] % 9 === 0 || rest[1] % 9 === 8 ? '辺張' : '両面';
      add('hint', `${shape}からのチー`, `${list(rest)}に${T(c)}をチーしました。もとは${shape}の形です。`, shape === '両面' ? '両面は自分でも引きやすい形です。それでも鳴いたなら、早く聴牌したい、点数が十分ある、または親を流したいなどの理由がありそうです。' : `${shape}は自力で埋めにくい弱点です。そこが片づいたので、残りは良い形かもしれません。`, at <= 5 ? '早い鳴きなので、手は進んでいても聴牌まではまだ距離があることも多いです。' : '中盤以降の鳴きなので、聴牌か1向聴を想定します。', chi.tiles);
    }
    const lastMeld = melds.at(-1), cut = river.find((r) => r.n > lastMeld.at);
    if (cut && kindOf(cut.tile) < 27 && threat) {
      const k = kindOf(cut.tile), near = [k - 2, k - 1, k + 1, k + 2].filter((x) => x >= 0 && suit(x) === suit(k) && !o.safe.has(x));
      if (near.length) add('hint', '鳴いた直後に切った牌の近く', `鳴いて、すぐ${T(k)}を切りました。`, '鳴いたときに切る牌は、残した形の隣にあることがよくあります。', `${list(near)}に注意します。`, [cut.tile]);
    }
    let dora = 0;
    for (const t of all) dora += (isRed(t) ? 1 : 0) + doras.filter((d) => d === kindOf(t)).length;
    if (dora) add('sure', `鳴いた中にドラ${dora}枚`, `見えている面子だけでドラが${dora}枚あります。`, `役と合わせて、少なくとも${dora + 1}翻です。`, `放銃すると高めです。目安は約${(Math.round(o.loss / 100) * 100).toLocaleString()}点です。`, all.filter((t) => isRed(t) || doras.includes(kindOf(t))));
    if (melds.length >= 3) add('strong', `${melds.length}つ鳴いている`, `手の中に残っているのは${view.handSizes[seat]}枚です。`, 'あと少しで完成です。この巡目なら、聴牌していると考えるほうが安全です。', '手を進めるより、放銃しないことを優先する場面が増えます。', ids);
  }

  // --- 誰かのリーチへの反応 ---
  for (let d = 0; d < 4; d++) {
    if (d === seat || !view.riichi[d]) continue;
    const decl = view.rivers[d].find((r) => r.riichi);
    if (!decl?.n) continue;
    const after = river.filter((r) => r.n > decl.n);
    if (after.length < 2 || o.riichi) continue;
    const safeAt = (r) => view.rivers.some((q, p) => q.some((x) => kindOf(x.tile) === kindOf(r.tile) && (p === d ? x.n < r.n : x.n > decl.n && x.n < r.n)));
    const danger = after.filter((r) => !safeAt(r) && !isHonor(kindOf(r.tile)));
    if (!danger.length) add('strong', 'リーチに対してオリている', `リーチのあと、安全な牌ばかり${after.length}枚切っています。`, '和了を諦めて、守っている可能性が高いです。', 'この人への警戒は下げて、リーチした人に集中できます。', after.map((r) => r.tile));
    else if (danger.length >= 2) add('strong', 'リーチに対して押している', `リーチのあとも、通っていなかった${list(uniq(danger.map((r) => kindOf(r.tile))))}を切っています。`, '危険を承知で前に出ています。聴牌しているか、高い手が入っているはずです。', 'リーチした人と、この人の両方に安全な牌を探します。', danger.map((r) => r.tile));
    break;
  }

  if (!notes.length) add('hint', turn > 6 ? '目立つ特徴がない' : 'まだ手がかりが少ない', turn > 6 ? `${turn}枚切っていますが、切る順番や色に大きな偏りがありません。` : turn ? `まだ${turn}枚しか切られていません。` : 'まだ1枚も切っていません。', turn > 6 ? '素直に手を進めている途中と見るのが自然です。黙って聴牌している可能性だけは、巡目とともに少しずつ上がります。' : '序盤は要らない字牌や端の牌から出るので、普通の捨て牌からは多くを読めません。', '「いつもと違う切り方」が出るまでは、自分の手を進めることに集中して大丈夫です。', river.map((r) => r.tile));
  return notes.sort((a, b) => RANK[a.level] - RANK[b.level]);
}

function tableNotes(view, unseen) {
  const notes = [], add = (level, title, see, think, use, tiles = []) => notes.push({ level, title, see, think, use, tiles });
  const doras = uniq(view.indicators.map((t) => doraFromIndicator(kindOf(t))));
  const total = unseen.reduce((a, b) => a + b, 0), mine = view.hand.map(kindOf);
  const left = Math.ceil(view.remaining / 4);
  add('sure', `残り${view.remaining}枚、あと約${left}巡`, `山にはツモれる牌が${view.remaining}枚あります。あなたが引けるのは、あと約${left}回です。`,
    left >= 12 ? '序盤です。まだどの形にも変えられます。' : left >= 6 ? '中盤です。リーチや聴牌が出始める時間帯です。' : '終盤です。鳴いている人や静かな人も、聴牌しているかもしれません。',
    left >= 12 ? '役と点数を大きめに見て、手を育てます。' : left >= 6 ? '自分が何向聴かを見て、攻めるか守るかを決め始めます。' : '2向聴以上なら、和了よりも放銃しないことを優先します。');
  for (const d of doras) {
    const n = unseen[d], have = mine.filter((k) => k === d).length;
    add(n >= 3 ? 'hint' : 'sure', `ドラ${T(d)}のありか`, `あなたの手に${have}枚、まだ見えていないのが${n}枚です。`, n >= 3 ? 'ほとんどが山か、誰かの手の中です。誰かが2枚以上持っているかもしれません。' : n === 0 ? 'すべて見えています。このドラで急に高くなる人はいません。' : '残りは少なめです。', n ? `${T(d)}を切ると、ポンやロンで高くつきやすいので注意します。` : '安心して打点を見積もれます。');
  }
  const wall = [];
  for (let k = 0; k < 27; k++) if (unseen[k] === 0) wall.push(k);
  if (wall.length) {
    const calm = uniq(wall.flatMap((k) => { const r = k % 9; return r === 0 || r === 8 ? [] : r <= 4 ? [k - 1, k - 2].filter((x) => x >= 0 && suit(x) === suit(k) && x < k) : [k + 1, k + 2].filter((x) => suit(x) === suit(k)); })).filter((k) => unseen[k]);
    add('strong', '4枚見えた牌（壁）', `${list(wall)}は、もう4枚とも見えています。`, 'この牌を使う順子は誰にも作れません。外側の牌を両面で待つこともできなくなります。', calm.length ? `${list(calm)}は、両面待ちに当たりにくくなりました。` : '自分の手でこの牌を待っていたら、別の形に変えます。', view.rivers.flat().filter((r) => wall.includes(kindOf(r.tile))).map((r) => r.tile));
  }
  const honors = [31, 32, 33, 27 + view.roundWind].filter((k) => unseen[k] >= 2 && !view.rivers.flat().some((r) => kindOf(r.tile) === k));
  if (honors.length && left <= 12) add('hint', 'まだ場に出ていない役牌', `${list(honors)}が、まだ1枚も切られていません。`, '中盤まで出ないなら、誰かが2枚持って鳴くのを待っているか、切りにくくて抱えている可能性があります。', '自分に必要がなければ、早いうちに切るか、最後まで持つかを決めます。');
  const order = [0, 1, 2, 3].sort((a, b) => view.scores[b] - view.scores[a]), rank = order.indexOf(view.seat) + 1, last = view.kyoku >= view.length - 1;
  const up = rank > 1 ? view.scores[order[rank - 2]] - view.scores[view.seat] : 0, down = rank < 4 ? view.scores[view.seat] - view.scores[order[rank]] : 0;
  add('sure', '点数の状況', `あなたは${rank}位です。${rank > 1 ? `1つ上とは${up.toLocaleString()}点差。` : ''}${rank < 4 ? `1つ下とは${down.toLocaleString()}点差。` : ''}`, last ? '最終局です。各自が「順位を上げるのに必要な点数」から逆算して打ってきます。負けている人の安い鳴きは少なく、勝っている人は安くても速く和了ろうとします。' : 'まだ局が残っているので、無理に大きな手を作らなくても大丈夫です。', last && up ? `直撃ならおよそ${Math.ceil(up / 2 / 100 + 0.01) * 100}点以上、それ以外なら${(up + 100).toLocaleString()}点前後の加点が目安です。` : '自分だけでなく、相手がなぜ急ぐのか、なぜ待つのかを点数から考えてみます。');
  return notes;
}

// 何が手がかりになるかの一覧（局面によらない解説）
export const CATALOG = [
  ['現物', 'sure', '本人が切った牌、リーチ後に通った牌。その人には絶対に当たりません。'],
  ['残り枚数', 'sure', '自分の手・河・鳴き・ドラ表示で見えた枚数を4から引くと、残りがわかります。'],
  ['鳴きの中身', 'sure', '3枚が見えるので、役・ドラ・手の残り枚数がわかります。役牌を鳴けば役は確定です。'],
  ['点棒と親', 'sure', '勝っている人は速く安く、負けている人は高く。連荘したい親は攻めやすくなります。'],
  ['筋', 'strong', '4が切れていれば1と7は両面に当たりません。ほかの待ちには当たります。'],
  ['壁', 'strong', '4枚見えた牌の外側は、順子が作れないので危険が減ります。'],
  ['手出しとツモ切り', 'strong', '手出しは手が動いた印、ツモ切りは動いていない印です。暗い牌がツモ切りです。'],
  ['ドラの扱い', 'strong', 'ドラを切ったら、形が決まって速い手かもしれません。'],
  ['リーチへの反応', 'strong', '安全牌ばかりならオリ、危険牌を切れば勝負手です。'],
  ['切る順番', 'hint', '字牌、端、中ほどの順が普通です。順番が違うほど特別な手を疑います。'],
  ['偏った色', 'hint', '1色だけ出てこないなら、その色を集めているかもしれません。'],
  ['早切りの外側', 'hint', '早く5を切った人は、同じ色の外側を持っていないことが多くなります。'],
  ['鳴いた直後の牌', 'hint', '切った牌の近くに、残した形があることがあります。'],
];
