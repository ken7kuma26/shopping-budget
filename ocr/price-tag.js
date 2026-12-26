// 読み取った文字の並びから、品名と金額の候補を選ぶ
const NOT_PRICE_AFTER = /^\s*(?:kg|g|mg|ml|l|cc|cm|mm|m|kcal|w|個|枚|本|袋|入|缶|食|箱|束|切|玉|人|%|パーセント|割|日|月|年|時|分|番|号|ポイント|pt|p\b|円引|円off|[:/\-])/i;
const UNIT_PRICE = /当た?り|あたり|単価|につき/;
const NOISE = /税込み?|税抜き?|税別|本体|価格|参考|総額|税率|お?買い?得品?|特価|広告(?:の品)?|セール|値引き?|割引|おすすめ|お薦め|オススメ|新商品|新発売|日替わり?|本日限り|期間限定|数量限定|当店|会員|レジにて|通常|消費税|JAN|円|¥/g;

const norm = s => s.normalize('NFKC').replace(/[￥\\]/g, '¥').replace(/\s+/g, ' ').trim();

function taxKind(text) {
  if (/税込|総額|[(（]込/.test(text)) return '税込';
  if (/税抜|税別|本体|外税/.test(text)) return '税抜';
  return '';
}

function near(a, b) {
  const h = Math.max(a.h, b.h);
  const dy = Math.abs(a.cy - b.cy), dx = Math.max(0, Math.abs(a.cx - b.cx) - (a.w + b.w) / 2);
  return dy < h * .75 && dx < h * 1.2 ? dx + dy : Infinity;
}

function findPrices(lines) {
  const found = [];
  for (const line of lines) {
    const text = line.text.replace(/(\d)\s*[,、]\s*(?=\d{3}(?!\d))/g, '$1');
    const re = /\d+(?:\.\d{1,2})?/g;
    for (let m; (m = re.exec(text));) {
      const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
      const value = Math.floor(Number(m[0]));
      const yen = /¥\s*$/.test(before) || /^\s*円(?!引|off)/i.test(after);
      if (value < 1 || value > 999999 || (m[0].length > 1 && m[0][0] === '0')) continue;
      if (!yen && (NOT_PRICE_AFTER.test(after) || /[-:/.]$/.test(before) || /[A-Za-z]$/.test(before))) continue;
      if (/^\s*円(引|off)/i.test(after)) continue;
      // 同じ行に価格が並ぶときは、直前の「税込」「本体」などを見る
      const labels = before.match(/税込|総額|税抜|税別|本体|外税/g);
      let kind = labels ? taxKind(labels.at(-1)) : taxKind(after.split(/\d/)[0]);
      let unit = UNIT_PRICE.test(before) || UNIT_PRICE.test(after);
      let hasYen = yen;
      if (!kind || !yen) {
        const other = lines.filter(o => o !== line && !/\d/.test(o.text))
          .map(o => [near(line, o), o]).filter(([d]) => d < Infinity).sort((a, b) => a[0] - b[0]);
        for (const [, o] of other) {
          kind ||= taxKind(o.text);
          hasYen ||= /円|¥/.test(o.text);
          unit ||= UNIT_PRICE.test(o.text);
        }
      }
      const bare = /^[¥\d,.円()\s]+$/.test(text);
      if (!hasYen && !kind && !bare) continue; // 文章の中の数字
      found.push({ value, kind, unit, yen: hasYen, h: line.h, line });
    }
  }
  return found;
}

export function readPriceTag(items) {
  const lines = items.map(it => ({ ...it, text: norm(it.text) }));
  const prices = findPrices(lines);
  const maxH = Math.max(1, ...prices.map(p => p.h));
  for (const p of prices) {
    p.score = p.h / maxH + (p.yen ? .3 : 0) - (p.unit ? 1.5 : 0) - (p.value < 10 ? .6 : 0);
  }
  prices.sort((a, b) => b.score - a.score);
  // 一番目立つ価格に消費税を足した額なら、小さく書かれていてもそれが税込価格
  const main = prices[0];
  if (main && main.kind !== '税込') {
    const withTax = p => p !== main && !p.unit && p.value > main.value
      && [1.08, 1.1].some(r => Math.abs(p.value - main.value * r) <= 1);
    const taxed = prices.find(p => withTax(p) && p.kind === '税込') || prices.find(withTax);
    if (taxed) {
      taxed.kind = '税込';
      main.kind = '税抜';
      prices.splice(prices.indexOf(taxed), 1);
      prices.unshift(taxed);
    }
  }
  // 「税込」と書いてあればそれを先頭に。大きな数字の読み落としにも強い
  const labeled = prices.findIndex(p => p.kind === '税込' && !p.unit && p.value >= 10);
  if (labeled > 0) prices.unshift(...prices.splice(labeled, 1));

  const uniq = [];
  for (const p of prices) if (!uniq.some(u => u.value === p.value)) uniq.push(p);

  const names = lines.map(line => {
    const text = line.text.replace(NOISE, ' ').replace(/\s+/g, ' ').replace(/^[\s()・:*\-]+|[\s(・:*\-]+$/g, '');
    const letters = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}A-Za-zー]/gu) || []).length;
    const isPrice = prices.some(p => p.line === line);
    if (letters < 2 || isPrice || UNIT_PRICE.test(line.text) || /期限|産地|製造|加工|保存|https?|www/.test(text)) return null;
    const above = main ? line.cy < main.line.cy : true;
    return { text, score: line.h * Math.sqrt(Math.min(letters, 12)) * line.score * (above ? 1.3 : 1) };
  }).filter(Boolean).sort((a, b) => b.score - a.score);

  return {
    prices: uniq.slice(0, 4).map(p => ({ value: p.value, label: p.unit ? '単価' : p.kind })),
    names: [...new Set(names.map(n => n.text))].slice(0, 3),
  };
}
