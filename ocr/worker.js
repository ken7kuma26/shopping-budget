// 値札の写真から文字を読み取る。写真も結果も端末の外には送らない。
import * as ort from './ort.wasm.min.mjs';

const CACHE = 'price-tag-ocr-v1'; // 部品を差し替えたら番号を上げる
const FILES = {
  wasm: { name: 'ort.wasm.gz.bin', size: 3792479 },
  det: { name: 'det.onnx.gz.bin', size: 462666 },
  rec: { name: 'rec.onnx.gz.bin', size: 4508094 },
};
const TOTAL = Object.values(FILES).reduce((sum, f) => sum + f.size, 0);
const DET_SIDE = 960;
const REC_H = 48;

let ready = null;

async function openCache() {
  try { return await caches.open(CACHE); } catch { return null; }
}

async function loadFile(file, cache, onBytes) {
  const url = new URL(file.name, import.meta.url).href;
  let res = await cache?.match(url);
  const cached = !!res;
  if (!res) res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${file.name}: HTTP ${res.status}`);
  const packed = new Uint8Array(file.size);
  let pos = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (pos + value.length > file.size) { pos = -1; break; }
    packed.set(value, pos);
    pos += value.length;
    onBytes(value.length);
  }
  if (pos !== file.size) {
    await cache?.delete(url);
    throw new Error(`${file.name}: 容量が合いません`);
  }
  // 受信し終えたものだけを保存する。端末に空きがなければ保存せずに続ける
  if (!cached) await cache?.put(url, new Response(packed)).catch(() => {});
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// モデルの重みは容量を減らすため8bitで保存してある。元の32bitの並びに戻す
function expandModel(buf) {
  const view = new DataView(buf.buffer);
  const headLen = view.getUint32(0, true), restLen = view.getUint32(4, true);
  const { size, segs } = JSON.parse(new TextDecoder().decode(buf.subarray(8, 8 + headLen)));
  const rows = segs.reduce((n, s) => n + s[1], 0);
  const scales = new Float32Array(buf.buffer, 8 + headLen + restLen, rows);
  const weights = new Int8Array(buf.buffer, 8 + headLen + restLen + rows * 4);
  const out = new Uint8Array(size);
  let rest = 8 + headLen, end = 0, row = 0, w = 0;
  for (const [offset, r, c] of segs) {
    out.set(buf.subarray(rest, rest + offset - end), end);
    rest += offset - end;
    const values = new Float32Array(r * c);
    for (let i = 0, k = 0; i < r; i++) {
      const scale = scales[row++];
      for (let j = 0; j < c; j++) values[k++] = weights[w++] * scale;
    }
    out.set(new Uint8Array(values.buffer), offset);
    end = offset + r * c * 4;
  }
  out.set(buf.subarray(rest, rest + size - end), end);
  return out;
}

async function init() {
  const cache = await openCache();
  let received = 0;
  const onBytes = n => {
    received += n;
    postMessage({ type: 'progress', ratio: received / TOTAL });
  };
  const chars = await (await fetch(new URL('chars.json', import.meta.url))).json();
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = { mjs: new URL('ort-wasm-simd-threaded.mjs', import.meta.url).href };
  ort.env.wasm.wasmBinary = (await loadFile(FILES.wasm, cache, onBytes)).buffer;
  const det = await ort.InferenceSession.create(expandModel(await loadFile(FILES.det, cache, onBytes)));
  const rec = await ort.InferenceSession.create(expandModel(await loadFile(FILES.rec, cache, onBytes)));
  return { det, rec, labels: ['', ...chars, ' '] };
}

// 画像の中の(傾いた)四角形を w×h に切り出し、モデル用の並び(BGR)にする
function sample(img, rect, w, h, mean, std, padW = w) {
  const { data, width, height } = img;
  const out = new Float32Array(3 * h * padW);
  const plane = h * padW;
  const cos = Math.cos(rect.angle), sin = Math.sin(rect.angle);
  const sx = rect.w / w, sy = rect.h / h;
  const nx = Math.max(1, Math.min(6, Math.round(sx))), ny = Math.max(1, Math.min(6, Math.round(sy)));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const u = (x + (i + .5) / nx) * sx - rect.w / 2, v = (y + (j + .5) / ny) * sy - rect.h / 2;
      const px = Math.max(0, Math.min(width - 1, rect.cx + u * cos - v * sin - .5));
      const py = Math.max(0, Math.min(height - 1, rect.cy + u * sin + v * cos - .5));
      const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0;
      const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
      const a = (y0 * width + x0) * 4, c = (y0 * width + x1) * 4, d = (y1 * width + x0) * 4, e = (y1 * width + x1) * 4;
      const wa = (1 - fx) * (1 - fy), wc = fx * (1 - fy), wd = (1 - fx) * fy, we = fx * fy;
      r += data[a] * wa + data[c] * wc + data[d] * wd + data[e] * we;
      g += data[a + 1] * wa + data[c + 1] * wc + data[d + 1] * wd + data[e + 1] * we;
      b += data[a + 2] * wa + data[c + 2] * wc + data[d + 2] * wd + data[e + 2] * we;
    }
    const k = 255 * nx * ny, o = y * padW + x;
    out[o] = (b / k - mean[0]) / std[0];
    out[plane + o] = (g / k - mean[1]) / std[1];
    out[2 * plane + o] = (r / k - mean[2]) / std[2];
  }
  return out;
}

function hull(points) {
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = list => {
    const h = [];
    for (const p of list) {
      while (h.length > 1) {
        const a = h[h.length - 2], b = h[h.length - 1];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(points), ...half(points.slice().reverse())];
}

function minRect(points) {
  const h = hull(points);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    let t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    t -= Math.round(t / (Math.PI / 2)) * (Math.PI / 2); // -45°〜45°
    const c = Math.cos(t), s = Math.sin(t);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of h) {
      const u = x * c + y * s, v = -x * s + y * c;
      if (u < u0) u0 = u; if (u > u1) u1 = u;
      if (v < v0) v0 = v; if (v > v1) v1 = v;
    }
    const w = u1 - u0, hh = v1 - v0;
    if (!best || w * hh < best.w * best.h) {
      const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
      best = { cx: u * c - v * s, cy: u * s + v * c, w, h: hh, angle: t };
    }
  }
  return best;
}

function findBoxes(prob, w, h) {
  const seen = new Uint8Array(w * h), boxes = [], stack = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || prob[start] <= .2) continue;
    let sum = 0, count = 0;
    const rows = new Map();
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      sum += prob[p]; count++;
      const r = rows.get(y);
      if (!r) rows.set(y, [x, x]); else { if (x < r[0]) r[0] = x; if (x > r[1]) r[1] = x; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, n = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[n] || prob[n] <= .2) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    if (count < 12 || sum / count < .4) continue;
    const pts = [];
    for (const [y, [a, b]] of rows) pts.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]);
    const rect = minRect(pts);
    if (rect.w < 4 || rect.h < 4) continue;
    const grow = rect.w * rect.h * 1.4 / (2 * (rect.w + rect.h));
    rect.w += grow * 2;
    rect.h += grow * 2;
    boxes.push(rect);
  }
  return boxes;
}

// 大きな数字は1文字ずつ別の塊になりやすい。同じ行で高さが近く、すき間が狭いものをつなぐ
function mergeBoxes(boxes) {
  const corners = b => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => {
    const u = i * b.w / 2, v = j * b.h / 2, c = Math.cos(b.angle), s = Math.sin(b.angle);
    return [b.cx + u * c - v * s, b.cy + u * s + v * c];
  });
  const list = boxes.slice();
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], main = a.w >= b.w ? a : b;
    const big = Math.max(a.h, b.h), small = Math.min(a.h, b.h);
    if (small / big < .75) continue;
    if (Math.min(a.w / a.h, b.w / b.h) > 1.4) continue; // つなぐのは、どちらかが1文字ぶんのときだけ
    const c = Math.cos(main.angle), s = Math.sin(main.angle), dx = b.cx - a.cx, dy = b.cy - a.cy;
    const along = Math.abs(dx * c + dy * s), across = Math.abs(-dx * s + dy * c);
    if (across > small * .25 || along - (a.w + b.w) / 2 > small * .15) continue;
    const merged = minRect([...corners(a), ...corners(b)]);
    if (merged.h > big * 1.35) continue;
    list[i] = merged;
    list.splice(j, 1);
    i = -1;
    break;
  }
  return list;
}

async function run(session, data, h, w) {
  const input = new ort.Tensor('float32', data, [1, 3, h, w]);
  const result = await session.run({ [session.inputNames[0]]: input });
  return result[session.outputNames[0]];
}

function decode(out, labels) {
  const [, steps, classes] = out.dims, d = out.data;
  if (classes !== labels.length) throw new Error(`文字表の数が合いません: ${classes} / ${labels.length}`);
  let text = '', score = 0, n = 0, last = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0, p = -Infinity;
    for (let c = 0, o = t * classes; c < classes; c++) if (d[o + c] > p) { p = d[o + c]; best = c; }
    if (best && best !== last) { text += labels[best]; score += p; n++; }
    last = best;
  }
  return { text: text.trim(), score: n ? score / n : 0 };
}

async function recognize(img) {
  const { det, rec, labels } = await ready;
  const scale = Math.min(1, DET_SIDE / Math.max(img.width, img.height));
  const w = Math.max(32, Math.round(img.width * scale / 32) * 32);
  const h = Math.max(32, Math.round(img.height * scale / 32) * 32);
  const full = { cx: img.width / 2, cy: img.height / 2, w: img.width, h: img.height, angle: 0 };
  const map = await run(det, sample(img, full, w, h, [.485, .456, .406], [.229, .224, .225]), h, w);
  const kx = img.width / w, ky = img.height / h;
  const boxes = mergeBoxes(findBoxes(map.data, w, h))
    .map(b => ({ cx: b.cx * kx, cy: b.cy * ky, w: b.w * kx, h: b.h * ky, angle: b.angle }))
    .sort((a, b) => b.w * b.h - a.w * a.h)
    .slice(0, 40);

  const items = [];
  for (const box of boxes) {
    const rw = Math.max(8, Math.min(1600, Math.ceil(REC_H * box.w / box.h)));
    const padW = Math.max(320, rw);
    const out = await run(rec, sample(img, box, rw, REC_H, [.5, .5, .5], [.5, .5, .5], padW), REC_H, padW);
    const { text, score } = decode(out, labels);
    if (text && score >= .5) items.push({ ...box, text, score });
  }
  return items;
}

onmessage = async ({ data }) => {
  try {
    if (!ready) ready = init().catch(e => { ready = null; throw e; });
    await ready;
    if (data.type === 'load') postMessage({ type: 'ready' });
    else {
      const t = performance.now();
      const items = await recognize(data.image);
      postMessage({ type: 'result', id: data.id, items, ms: Math.round(performance.now() - t) });
    }
  } catch (e) {
    postMessage({ type: 'error', id: data.id, message: String(e?.message || e) });
  }
};
