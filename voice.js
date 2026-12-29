// 声での入力。文字への変換はブラウザの音声認識に任せるため、音声はAppleやGoogleなどに送られることがある
// 遠足モードは通常モードの画面に重ねて開くので、マイクは土台のページのものを使う
let host = window;
try { if (window.parent.closeEnsoku) host = window.parent; } catch (e) { /* ほかのサイトの中 */ }
const Recognition = host.SpeechRecognition || host.webkitSpeechRecognition;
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

const BEFORE = 5000; // 話し始めるのを待つ時間
const SILENCE = 2000; // 話し始めたあと、言葉が増えないままこの時間がたったら聞くのをやめる
const LONGEST = 30000; // まわりの話し声などで終わらないときの上限
let current = null;

// Androidでは、続きの結果に前の内容がもう一度入ることがある
function joinResults(results) {
  let text = '';
  for (const r of results) {
    const next = r[0].transcript.trim();
    const bare = t => t.replace(/\s/g, '');
    if (bare(next).startsWith(bare(text))) text = next;
    else if (!bare(text).endsWith(bare(next))) text += (/\d$/.test(text) && /^\d/.test(next) ? ' ' : '') + next;
  }
  return text;
}

// 聞くのをやめて、そこまでの内容を使う
export function finishVoice() { current?.stop(); }
// 聞くのをやめて、内容も使わない
export function cancelVoice() { current?.cancel(); }

// 1回分の話を聞く。止まるのは、言葉が増えないまま時間がたったとき、finishVoice、cancelVoice のどれか
export function listen({ onStart, onInterim, onStopping, onResult, onError, onEnd, onCancel }) {
  if (current) { current.stop(); return; }
  const rec = new Recognition();
  rec.lang = 'ja-JP';
  rec.interimResults = true;
  rec.continuous = true; // 品名と値段の間で少し止まっても、続けて聞く
  let text = '', error = '', cancelled = false, stopping = false, ended = false, silence, longest, fallback;
  const end = () => {
    if (ended) return;
    ended = true;
    for (const t of [silence, longest, fallback]) clearTimeout(t);
    if (current === session) current = null;
    onEnd();
    if (cancelled) onCancel?.();
    else if (text) onResult(parseSpeech(text));
    else onError(error === 'not-allowed' || error === 'service-not-allowed' ? 'denied' : error === 'network' ? 'network' : 'silent', error);
  };
  // 終わりの知らせが届かない端末でも、画面が止まったままにならないようにする
  const close = (how, wait) => { try { rec[how](); } catch (e) { /* 始まる前など */ } clearTimeout(fallback); fallback = setTimeout(() => { try { rec.abort(); } catch (e) { /* 終わっている */ } end(); }, wait); };
  const session = current = {
    stop() { if (stopping) return; stopping = true; clearTimeout(silence); onStopping?.(); close('stop', 3000); },
    cancel() { if (cancelled) return; cancelled = stopping = true; clearTimeout(silence); close('abort', 500); }
  };
  const wait = () => { if (stopping) return; clearTimeout(silence); silence = setTimeout(session.stop, text ? SILENCE : BEFORE); };
  // マイクの許可を待つ間は数えない
  rec.onstart = () => { wait(); longest = setTimeout(session.stop, LONGEST); };
  rec.onspeechstart = wait;
  rec.onresult = e => {
    if (ended || cancelled) return;
    const next = joinResults(e.results);
    if (next === text) return;
    text = next;
    wait();
    onInterim(text);
  };
  rec.onerror = e => { error = e.error; };
  rec.onend = end;
  onStart();
  try { rec.start(); } catch (e) { error = 'not-allowed'; end(); }
}
