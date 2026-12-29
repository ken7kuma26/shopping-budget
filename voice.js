// 声での入力。文字への変換はブラウザの音声認識に任せるため、音声はAppleやGoogleなどに送られることがある
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
export const voiceSupported = Boolean(Recognition);

const DIGITS = { 〇: 0, 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNITS = { 十: 10, 百: 100, 千: 1000 };
const COUNTS = { ひとつ: 1, ふたつ: 2, みっつ: 3, よっつ: 4, いつつ: 5, むっつ: 6, ななつ: 7, やっつ: 8, ここのつ: 9 };

function kanjiNumber(text) {
  let total = 0, man = 0, digit = 0;
  for (const ch of text) {
    if (ch in DIGITS) digit = digit * 10 + DIGITS[ch];
    else if (ch === '万') { man = (total + digit || 1) * 10000; total = digit = 0; }
    else { total += (digit || 1) * UNITS[ch]; digit = 0; }
  }
  return man + total + digit;
}

// 「ポテトチップス 128円を2つ」→ { name, price, qty }。聞き取れなかった項目は空か0
export function parseSpeech(text) {
  let s = text
    .replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/(\d)[,，](?=\d{3})/g, '$1')
    .replace(/[〇零一二三四五六七八九十百千万]+(?=\s*(円|えん))/g, m => kanjiNumber(m))
    .replace(/[、。,.!！]/g, ' ')
    .trim();
  let price = 0, qty = 0;
  const found = [...s.matchAll(/(\d+)\s*(?:円|えん)/g)].at(-1) || s.match(/(?:^|[^\d])(\d+)\s*$/);
  if (!found) return { name: s.replace(/\s+/g, ' '), price: 0, qty: 0 };
  price = Number(found[1]);
  const at = found.index + found[0].lastIndexOf(found[1]);
  let before = s.slice(0, at);
  let after = s.slice(found.index + found[0].length);
  const count = /(\d+|[一二三四五六七八九十]+)\s*(?:個|こ|コ|つ|本|袋|枚|箱|パック)|(ひとつ|ふたつ|みっつ|よっつ|いつつ|むっつ|ななつ|やっつ|ここのつ)/;
  const c = after.match(count);
  if (c) {
    qty = c[2] ? COUNTS[c[2]] : /\d/.test(c[1]) ? Number(c[1]) : kanjiNumber(c[1]);
    after = after.replace(c[0], ' ');
  }
  // 値段の後ろに残る「を」「です」などは品名ではない
  after = after.replace(/^\s*の\s*/, '').replace(/^(?:\s|を|が|で|です|ください|お願いします|買う|買います)+$/, '');
  before = before.replace(/(?:税込み?|税抜き?)\s*$/, '').replace(/\s*(?:が|は|を|で|の)\s*$/, '');
  return { name: (before.trim() || after.trim()).replace(/\s+/g, ' '), price, qty: qty >= 1 && qty <= 20 ? qty : 0 };
}

// 1回分の話を聞く。もう一度押したら聞くのをやめて、そこまでの内容を使う
let current = null, cancelled = false;
// 手入力などに切り替えたとき。聞き取った内容は使わず、入力欄を上書きしない
export function cancelVoice() {
  if (!current) return;
  cancelled = true;
  current.abort();
}
export function listen({ onStart, onInterim, onResult, onError, onEnd, onCancel }) {
  if (current) { current.stop(); return; }
  const rec = current = new Recognition();
  rec.lang = 'ja-JP';
  rec.interimResults = true;
  cancelled = false;
  let text = '', error = '';
  const timer = setTimeout(() => rec.stop(), 12000);
  rec.onresult = e => {
    text = [...e.results].map(r => r[0].transcript).join('');
    if (!cancelled) onInterim(text);
  };
  rec.onerror = e => { error = e.error; };
  rec.onend = () => {
    clearTimeout(timer);
    current = null;
    onEnd();
    if (cancelled) onCancel();
    else if (text.trim()) onResult(parseSpeech(text));
    else onError(error === 'not-allowed' || error === 'service-not-allowed' ? 'denied' : error === 'network' ? 'network' : 'silent');
  };
  try { rec.start(); onStart(); } catch (e) { clearTimeout(timer); current = null; onEnd(); onError('denied'); }
}
