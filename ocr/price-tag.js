// 読み取った文字の並びから、品名と金額の候補を選ぶ
const NOT_PRICE_AFTER = /^\s*(?:kg|g|mg|ml|l|cc|cm|mm|m|kcal|w|個|枚|本|袋|入|缶|食|箱|束|切|玉|人|%|パーセント|割|日|月|年|時|分|番|号|ポイント|pt|p\b|円引|円off|[:/\-])/i;
const UNIT_PRICE = /当た?り|あたり|単価|につき/;
const NOISE = /見切り?品?|お?値下げ?(?:しました|品|後)?|表示価格(?:より|から)|レジで?|さらに|半額|\d+\s*(?:%|割|円)\s*(?:引き?|off|オフ)|税込み?|税抜き?|税別|本体|価格|参考|総額|税率|お?買い?得品?|特価|広告(?:の品)?|セール|値引き?|割引|おすすめ|お薦め|オススメ|新商品|新発売|日替わり?|本日限り|期間限定|数量限定|当店|会員|レジにて|通常|消費税|JAN|円|¥/g;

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

// 縦に並んだ文字も含めて、すぐそばにあるか
function touching(a, b) {
  const gapX = Math.abs(a.cx - b.cx) - (a.w + b.w) / 2, gapY = Math.abs(a.cy - b.cy) - (a.h + b.h) / 2;
  const h = Math.max(a.h, b.h);
  return gapX < h * .5 && gapY < h * .5;
}

// 「20%引」「2割引」「半額」「50円引」。数字と「引」が別々に読まれた場合もつなぐ
function findDiscount(lines) {
  const make = (type, value, used) => {
    if (type === 'rate' ? value < 1 || value > 95 : value < 1 || value > 99999) return null;
    return { type, value, label: type === 'rate' ? (value === 50 && used[0].text.includes('半額') ? '半額' : `${value}%引`) : `${value}円引`, used };
  };
  const OFF = '\\s*(?:値?引|off|オフ)';
  const read = (text, used) => {
    if (/ポイント|\d\s*(?:個|点|本|袋|パック)(?:で|以上|買)/.test(text)) return null;
    if (/半額/.test(text)) return make('rate', 50, used);
    let m = text.match(new RegExp(`(\\d{1,2})\\s*%${OFF}`, 'i'));
    if (m) return make('rate', Number(m[1]), used);
    m = text.match(/([1-9一二三四五六七八九])\s*割\s*(?:引|off|オフ)/i);
    if (m) return make('rate', (Number(m[1]) || '一二三四五六七八九'.indexOf(m[1]) + 1) * 10, used);
    m = text.match(new RegExp(`(\\d{1,5})\\s*円${OFF}`, 'i'));
    return m ? make('yen', Number(m[1]), used) : null;
  };
  const found = lines.map(l => read(l.text, [l])).filter(Boolean);
  if (!found.length) {
    // 「20」「%」「引」や「半」「額」のように分かれたもの
    const parts = lines.filter(l => /^(?:\d{1,4}|\d{1,4}\s*[%割円]|[%割円]|[%割円]?\s*(?:値?引き?|off|オフ)|半|額)$/i.test(l.text));
    const marks = parts.filter(l => /引|off|オフ|額/i.test(l.text));
    for (const mark of marks) {
      const group = [mark];
      for (let i = 0; i < group.length; i++) for (const l of parts) {
        if (!group.includes(l) && touching(group[i], l)) group.push(l);
      }
      const order = [/^\d|^半/, /^[%割円]$/, /./];
      const rank = l => order.findIndex(re => re.test(l.text));
      const sorted = group.slice().sort((a, b) => rank(a) - rank(b) || a.cx - b.cx);
      const d = read(sorted.map(l => l.text).join(''), sorted);
      if (d) found.push(d);
    }
  }
  return found.sort((a, b) => b.used[0].h - a.used[0].h)[0] || null;
}

export function applyDiscount(price, discount) {
  return Math.max(0, discount.type === 'rate' ? Math.floor(price * (100 - discount.value) / 100 + 1e-6) : price - discount.value);
}

function findPrices(allLines, skip) {
  const lines = allLines.filter(l => !skip.includes(l));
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
      if (!hasYen && !kind) {
        // 計量ラベルのように、見出しの下に数字だけがある場合
        const head = lines.filter(o => o !== line && !/^[\d¥,.\s]+$/.test(o.text) && o.cy < line.cy
          && line.cy - o.cy < (line.h + o.h) * 1.1 && Math.abs(line.cx - o.cx) < (line.w + o.w) / 2)
          .sort((a, b) => b.cy - a.cy)[0];
        if (head) {
          if (UNIT_PRICE.test(head.text)) unit = true;
          else if (/内容量|正味|重量|\(g\)|個数|入数/i.test(head.text)) continue;
          else if (/値段|価格|税込|税抜|本体|円|見切|値下/.test(head.text)) { hasYen = true; kind = taxKind(head.text); }
        }
      }
      const bare = /^[¥\d,.円()\s]+$/.test(text);
      if (!hasYen && !kind && !bare) continue; // 文章の中の数字
      found.push({ value, kind, unit, yen: hasYen, h: line.h, line });
    }
  }
  return found;
}

// 写真の傾きを戻し、上下左右の位置関係を正しく比べられるようにする
function straighten(items) {
  const wide = items.filter(it => it.w > it.h * 2).sort((a, b) => a.angle - b.angle);
  const total = wide.reduce((n, it) => n + it.w, 0);
  let sum = 0;
  const angle = wide.find(it => (sum += it.w) >= total / 2)?.angle || 0;
  const c = Math.cos(angle), s = Math.sin(angle);
  return items.map(it => ({ ...it, cx: it.cx * c + it.cy * s, cy: -it.cx * s + it.cy * c }));
}

export function readPriceTag(items) {
  const lines = straighten(items).map(it => ({ ...it, text: norm(it.text) }));
  let discount = findDiscount(lines);
  const prices = findPrices(lines, discount ? discount.used : []);
  // 1桁だけの数字は、シールで隠れた価格の切れ端であることが多い
  for (let i = prices.length - 1; i >= 0; i--) if (prices[i].value < 10 && discount) prices.splice(i, 1);
  // 価格とシールが重なり「39850円引」のように読んだときは、ありえる額だけを末尾から切り出す
  const top = Math.max(0, ...prices.filter(p => !p.unit).map(p => p.value));
  if (discount?.type === 'yen' && top && discount.value >= top) {
    const digits = String(discount.value);
    const value = [...digits].map((_, i) => Number(digits.slice(i))).find(n => n % 10 === 0 && n > 0 && n <= top * .6);
    discount = value ? { ...discount, value, label: `${value}円引` } : null;
  }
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

  // 「値下げ」「見切り品」と書かれたシールの価格。元の価格より安いときだけ採用する
  const cut = [];
  const printedAfter = prices.find(p => /(?:割引|値引き?|値下げ?)後/.test(p.line.text));
  for (const l of lines.filter(l => /値下|見切|処分/.test(l.text))) {
    const p = prices.filter(p => !p.unit && (p.line === l || touching(l, p.line)))
      .sort((a, b) => Math.hypot(a.line.cx - l.cx, a.line.cy - l.cy) - Math.hypot(b.line.cx - l.cx, b.line.cy - l.cy))[0];
    if (p) cut.push(p);
  }
  const after = cut.find(p => prices.some(o => o !== p && !o.unit && o.value > p.value)) || (prices.length === 1 ? cut[0] : null);
  let result = prices;
  if (printedAfter) {
    result = [{ ...printedAfter, kind: printedAfter.kind || '税込', label: discount ? discount.label : '値下げ' }, ...prices.filter(p => p !== printedAfter)];
  } else if (after && !discount) {
    // シールの中にも税抜・税込が並ぶことがある
    const taxed = prices.find(p => p !== after && p.kind === '税込' && [1.08, 1.1].some(r => Math.abs(p.value - after.value * r) <= 1));
    const first = taxed || after;
    result = [{ ...first, label: '値下げ' }, ...prices.filter(p => p !== first)];
  } else if (discount && prices[0] && !prices[0].unit) {
    const base = prices[0], value = applyDiscount(base.value, discount);
    // 割引後の金額も印字されていれば、端数の扱いが正確なそちらを使う
    const printed = prices.find(p => p !== base && !p.unit && p.kind !== '税抜' && Math.abs(p.value - value) <= 1);
    result = [{ ...base, value: printed ? printed.value : value, label: discount.label }, ...prices];
  }

  const uniq = [];
  for (const p of result) if (!uniq.some(u => u.value === p.value)) uniq.push(p);

  const names = lines.map(line => {
    const text = line.text.replace(NOISE, ' ').replace(/\s+/g, ' ').replace(/^[\s()・:*\-]+|[\s(・:*\-]+$/g, '');
    const letters = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}A-Za-zー]/gu) || []).length;
    const isPrice = prices.some(p => p.line === line);
    if (letters < 2 || isPrice || discount?.used.includes(line) || UNIT_PRICE.test(line.text) || /期限|内容量|お?値段|産地|製造|加工|保存|https?|www/.test(text)) return null;
    const above = main ? line.cy < main.line.cy : true;
    return { text, score: line.h * Math.sqrt(Math.min(letters, 12)) * line.score * (above ? 1.3 : 1) };
  }).filter(Boolean).sort((a, b) => b.score - a.score);

  return {
    prices: uniq.slice(0, 4).map(p => ({ value: p.value, label: p.label || (p.unit ? '単価' : p.kind), tax: p.kind })),
    discount: discount && { type: discount.type, value: discount.value, label: discount.label },
    names: [...new Set(names.map(n => n.text))].slice(0, 3),
  };
}
