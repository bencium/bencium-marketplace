// Compares each capture in the run with its approved baseline, pixel by
// pixel, using the browser to decode the images (so JPEG and PNG both work
// without extra packages). Results and diff images are posted back to the
// design-qe server. Every capture ends in exactly one of:
//   PASS          changed pixels at or under the threshold
//   FAIL          changed pixels over the threshold
//   NO_BASELINE   nothing approved yet, so nothing was compared
//   NOT_MEASURED  the comparison could not be made; the reason says why

import pixelmatch from '/vendor/pixelmatch.js';

// pixelmatch's default (0.1) ignores pale tints such as white turning to
// cream, which is exactly the kind of change design QA must catch. Unchanged
// pages capture byte-identically, so the stricter setting adds no noise.
const PIXEL_COLOUR_THRESHOLD = 0.05;

const manifest = await (await fetch('/api/manifest')).json();
const results = [];
for (const capture of manifest.captures) {
  const result = await compareCapture(capture, manifest.baselines[capture.key], manifest.threshold);
  results.push(result);
  showRow(result);
}
await postJson('/api/visual', { comparedAt: new Date().toISOString(), threshold: manifest.threshold, results });
document.getElementById('status').textContent = summaryLine(results);
window.__dqeVisual = { done: true, summary: summaryLine(results), results };

async function compareCapture(capture, baseline, threshold) {
  const base = { key: capture.key, capture: capture.file, baseline: baseline ? baseline.file : null };
  if (capture.failed) return { ...base, status: 'NOT_MEASURED', reason: `capture failed: ${capture.failed}` };
  if (!baseline) return { ...base, status: 'NO_BASELINE', reason: 'no approved baseline yet; review the capture and approve it' };
  if (baseline.viewport.w !== capture.viewport.w || baseline.viewport.h !== capture.viewport.h) {
    return { ...base, status: 'NOT_MEASURED', reason: `browser window size differs (baseline ${baseline.viewport.w}x${baseline.viewport.h}, now ${capture.viewport.w}x${capture.viewport.h}); resize the window and capture again` };
  }

  const [current, approved] = await Promise.all([loadImage(`/files/captures/${capture.file}`), loadImage(`/files/baselines/${baseline.file}`)]);
  if (!current.ok || !approved.ok) return { ...base, status: 'NOT_MEASURED', reason: current.reason || approved.reason };

  const currentArea = cropArea(current.image, capture);
  const approvedArea = cropArea(approved.image, baseline);
  if (currentArea.w !== approvedArea.w || currentArea.h !== approvedArea.h) {
    return { ...base, status: 'NOT_MEASURED', reason: `compared area differs in size (baseline ${approvedArea.w}x${approvedArea.h}, now ${currentArea.w}x${currentArea.h})` };
  }

  const { w, h } = currentArea;
  const diff = new ImageData(w, h);
  const changed = pixelmatch(pixels(current.image, currentArea), pixels(approved.image, approvedArea), diff.data, w, h, { threshold: PIXEL_COLOUR_THRESHOLD });
  const changedFraction = changed / (w * h);
  const diffImage = await postDiffImage(capture.key, diff);
  return {
    ...base,
    status: changedFraction <= threshold ? 'PASS' : 'FAIL',
    changedPixels: changed,
    comparedPixels: w * h,
    changedPercent: Math.round(changedFraction * 10000) / 100,
    thresholdPercent: Math.round(threshold * 10000) / 100,
    diffImage,
  };
}

function loadImage(src) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve({ ok: true, image });
    image.onerror = () => resolve({ ok: false, reason: `could not read image ${src}` });
    image.src = src;
  });
}

// The screenshot may be scaled down from CSS pixels, so the crop rectangle
// recorded in CSS pixels is scaled by the image's own width ratio.
function cropArea(image, meta) {
  const scale = image.naturalWidth / meta.viewport.w;
  const x = Math.round(meta.crop.x * scale);
  const y = Math.round(meta.crop.y * scale);
  return {
    x,
    y,
    w: Math.min(Math.round(meta.crop.w * scale), image.naturalWidth - x),
    h: Math.min(Math.round(meta.crop.h * scale), image.naturalHeight - y),
  };
}

function pixels(image, area) {
  const canvas = new OffscreenCanvas(area.w, area.h);
  const context = canvas.getContext('2d');
  context.drawImage(image, area.x, area.y, area.w, area.h, 0, 0, area.w, area.h);
  return context.getImageData(0, 0, area.w, area.h).data;
}

async function postDiffImage(key, imageData) {
  const canvas = new OffscreenCanvas(imageData.width, imageData.height);
  canvas.getContext('2d').putImageData(imageData, 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const response = await fetch(`/api/diff?key=${encodeURIComponent(key)}`, { method: 'POST', body: blob });
  return response.ok ? `diffs/${key}.png` : null;
}

async function postJson(url, body) {
  await fetch(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body) });
}

function showRow(result) {
  const row = document.createElement('tr');
  const cell = (text, className) => {
    const td = document.createElement('td');
    td.textContent = text;
    if (className) td.className = className;
    row.appendChild(td);
    return td;
  };
  cell(result.key);
  cell(result.status, result.status);
  cell(result.changedPercent === undefined ? '—' : `${result.changedPercent}% (limit ${result.thresholdPercent}%)`);
  const details = cell(result.reason || '');
  if (result.diffImage) details.appendChild(imageStrip(result));
  document.getElementById('rows').appendChild(row);
}

function imageStrip(result) {
  const strip = document.createElement('div');
  strip.className = 'images';
  [['Approved', `/files/baselines/${result.baseline}`], ['Now', `/files/captures/${result.capture}`], ['Changed pixels', `/files/${result.diffImage}`]]
    .forEach(([label, src]) => {
      const figure = document.createElement('figure');
      const img = document.createElement('img');
      img.src = src;
      img.alt = `${label} — ${result.key}`;
      const caption = document.createElement('figcaption');
      caption.textContent = label;
      figure.append(img, caption);
      strip.appendChild(figure);
    });
  return strip;
}

function summaryLine(results) {
  const count = (status) => results.filter((r) => r.status === status).length;
  return `${results.length} screens: ${count('PASS')} pass, ${count('FAIL')} changed, ${count('NO_BASELINE')} without a baseline, ${count('NOT_MEASURED')} not measured.`;
}
