// 品名の漢字にフリガナを付ける。{漢字|かんじ} はフリガナ付き、それ以外はそのまま表示する。
// 固有名詞は教育漢字以外も漢字のまま残し、ふつうの言葉は教育漢字以外をひらがなにする
const WORDS = {
  // 会社・商品・地名
  明治: '{明治|めいじ}', 森永: '{森永|もりなが}', 森永製菓: '{森永製菓|もりながせいか}', 森永乳業: '{森永乳業|もりながにゅうぎょう}',
  江崎グリコ: '{江崎|えざき}グリコ', 亀田製菓: '{亀田製菓|かめだせいか}', 亀田: '{亀田|かめだ}', 湖池屋: '{湖池屋|こいけや}',
  不二家: '{不二家|ふじや}', 春日井: '{春日井|かすがい}', 三幸製菓: '{三幸製菓|さんこうせいか}', 岩塚製菓: '{岩塚製菓|いわつかせいか}',
  味覚糖: '{味覚糖|みかくとう}', 井村屋: '{井村屋|いむらや}', 赤城乳業: '{赤城乳業|あかぎにゅうぎょう}', 雪印: '{雪印|ゆきじるし}',
  伊藤園: '{伊藤園|いとうえん}', 綾鷹: '{綾鷹|あやたか}', 午後の紅茶: '{午後|ごご}の{紅茶|こうちゃ}', 雪見だいふく: '{雪見|ゆきみ}だいふく',
  柿の種: '{柿|かき}の{種|たね}', 亀田の柿の種: '{亀田|かめだ}の{柿|かき}の{種|たね}', 歌舞伎揚: '{歌舞伎揚|かぶきあげ}', 雪の宿: '{雪|ゆき}の{宿|やど}',
  三ツ矢サイダー: '{三|み}ツ{矢|や}サイダー', 水色: '{水色|みずいろ}',
  都こんぶ: '{都|みやこ}こんぶ', 男梅: '{男梅|おとこうめ}', うまい棒: 'うまい{棒|ぼう}', 龍角散: '{龍角散|りゅうかくさん}', 浅田飴: '{浅田飴|あさだあめ}',
  北海道: '{北海道|ほっかいどう}', 十勝: '{十勝|とかち}', 東京: '{東京|とうきょう}', 静岡: '{静岡|しずおか}', 宇治: '{宇治|うじ}', 京都: '{京都|きょうと}',
  大阪: '{大阪|おおさか}', 神戸: '{神戸|こうべ}', 紀州: '{紀州|きしゅう}', 瀬戸内: '{瀬戸内|せとうち}', 九州: '{九州|きゅうしゅう}', 沖縄: '{沖縄|おきなわ}',
  // ふつうの言葉
  煎餅: 'せんべい', 飴: 'あめ', 餅: 'もち', 苺: 'いちご', 葡萄: 'ぶどう', 蜜柑: 'みかん', 林檎: 'りんご', 桃: 'もも', 柿: 'かき', 栗: 'くり', 芋: 'いも',
  抹茶: 'まっちゃ', 醤油: 'しょうゆ', 海苔: 'のり', 昆布: 'こんぶ', 胡麻: 'ごま', 濃厚: 'のうこう', 果汁: 'かじゅう', 揚げ: 'あげ', 菓子: 'かし', 駄菓子: 'だがし',
  大袋: 'おおぶくろ', 小袋: 'こぶくろ', 袋: 'ふくろ', 粒: 'つぶ', 甘口: 'あまくち', 辛口: 'からくち', 一口: '{一口|ひとくち}',
  梅: '{梅|うめ}', 塩: '{塩|しお}', 塩味: '{塩味|しおあじ}', 味: '{味|あじ}', 風味: '{風味|ふうみ}', 黒糖: '{黒糖|こくとう}', 砂糖: '{砂糖|さとう}', 牛乳: '{牛乳|ぎゅうにゅう}',
  大豆: '{大豆|だいず}', 枝豆: '{枝豆|えだまめ}', 小豆: '{小豆|あずき}', 豆: '{豆|まめ}', 種: '{種|たね}', 小魚: '{小魚|こざかな}', 果物: '{果物|くだもの}', 野菜: '{野菜|やさい}',
  焼き: '{焼|や}き', 焼きそば: '{焼|や}きそば', 焼: '{焼|やき}', 水: '{水|みず}', 天然水: '{天然水|てんねんすい}', お茶: 'お{茶|ちゃ}', 麦茶: '{麦茶|むぎちゃ}', 緑茶: '{緑茶|りょくちゃ}', 紅茶: '{紅茶|こうちゃ}',
  炭酸: '{炭酸|たんさん}', 炭酸水: '{炭酸水|たんさんすい}', 国産: '{国産|こくさん}', 限定: '{限定|げんてい}', 期間限定: '{期間限定|きかんげんてい}', 季節限定: '{季節限定|きせつげんてい}',
  徳用: '{徳用|とくよう}', 個包装: '{個包装|こほうそう}', 詰め合わせ: 'つめ{合|あ}わせ', 詰合せ: 'つめ{合|あわ}せ', 入り: '{入|い}り', 入: '{入|いり}', 食べ切り: '{食|た}べ{切|き}り', 食べる: '{食|た}べる',
  飲む: '{飲|の}む', 飲み物: '{飲|の}み{物|もの}', 飲料: '{飲料|いんりょう}', 遠足: '{遠足|えんそく}', 弁当: '{弁当|べんとう}', 米: '{米|こめ}', 卵: '{卵|たまご}', 商品: '{商品|しょうひん}'
};
const LONGEST = Math.max(...Object.keys(WORDS).map(w => w.length));
const KANJI = /[\u3400-\u9fff\uf900-\ufaff々〆]/;
export const hasKanji = text => KANJI.test(text);

export function parseRuby(markup) {
  return markup.split(/(\{[^{}|]+\|[^{}|]+\})/).filter(Boolean).map(part => {
    const m = part.match(/^\{(.+)\|(.+)\}$/);
    return m ? { text: m[1], ruby: m[2] } : { text: part };
  });
}

function counter(number, unit) {
  const last = number.slice(-1);
  if (unit === '本') return /[1680]/.test(last) ? 'ぽん' : last === '3' ? 'ぼん' : 'ほん';
  return { 個: 'こ', 枚: 'まい', 円: 'えん', 箱: last === '3' ? 'ぱこ' : 'はこ' }[unit];
}

// 読み方が分からない漢字は need: true を付けて返し、画面で読み方を聞く。readings は前に教わった読み方
export function furigana(name, readings = {}) {
  const parts = [];
  const plain = ch => {
    const last = parts.at(-1);
    if (last && !last.ruby && !last.need) last.text += ch; else parts.push({ text: ch });
  };
  let i = 0;
  while (i < name.length) {
    const rest = name.slice(i);
    // 漢字の並び全体の読み方を教わっていれば、それを使う
    const run = rest.match(/^[\u3400-\u9fff\uf900-\ufaff々〆]+/)?.[0];
    if (run && readings[run]) { parts.push({ text: run, ruby: readings[run] }); i += run.length; continue; }
    const digits = i && name.slice(0, i).match(/\d+$/)?.[0];
    const unit = digits && counter(digits, rest[0]);
    if (unit) { parts.push({ text: rest[0], ruby: unit }); i++; continue; }
    let hit = '';
    for (let n = Math.min(LONGEST, rest.length); n > 0 && !hit; n--) {
      const word = rest.slice(0, n);
      if (!Object.hasOwn(WORDS, word)) continue;
      // 「水」が「水色」の一部になるような、別の言葉の途中では使わない
      const cutsBefore = i > 0 && hasKanji(name[i - 1]) && parts.at(-1)?.need;
      const nextRun = rest.slice(n).match(/^[\u3400-\u9fff々]+/)?.[0];
      if (cutsBefore || (n === 1 && nextRun && !startsWithWord(nextRun))) continue;
      hit = word;
    }
    if (hit) { parts.push(...parseRuby(WORDS[hit])); i += hit.length; continue; }
    if (hasKanji(rest[0])) {
      const last = parts.at(-1);
      if (last?.need) last.text += rest[0]; else parts.push({ text: rest[0], need: true });
    } else plain(rest[0]);
    i++;
  }
  return parts;
}
function startsWithWord(text) {
  for (let n = Math.min(LONGEST, text.length); n > 0; n--) if (Object.hasOwn(WORDS, text.slice(0, n))) return true;
  return false;
}
