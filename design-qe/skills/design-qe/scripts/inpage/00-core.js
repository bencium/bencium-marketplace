// Shared helpers for the in-page checks. Runs in the page under test, inside
// the bundle wrapper that defines CONFIG and TOKENS.

const colourCanvas = document.createElement('canvas');
colourCanvas.width = 1;
colourCanvas.height = 1;
const colourContext = colourCanvas.getContext('2d', { willReadFrequently: true });

// Any CSS colour string -> { r, g, b, a } in sRGB, using the browser's own
// parser so OKLCH, hsl() and named colours all work. Returns null if invalid.
function toRgba(cssColour) {
  if (!cssColour || cssColour === 'none') return null;
  const direct = String(cssColour).match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (direct) {
    const alpha = direct[4] === undefined ? 1 : direct[4].endsWith('%') ? parseFloat(direct[4]) / 100 : parseFloat(direct[4]);
    return { r: +direct[1], g: +direct[2], b: +direct[3], a: alpha };
  }
  const sentinel = '#010203';
  colourContext.fillStyle = sentinel;
  colourContext.fillStyle = cssColour;
  if (colourContext.fillStyle === sentinel && cssColour.toLowerCase() !== sentinel) return null;
  colourContext.clearRect(0, 0, 1, 1);
  colourContext.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = colourContext.getImageData(0, 0, 1, 1).data;
  return { r, g, b, a: Math.round((a / 255) * 100) / 100 };
}

// Perceptual distance in OKLab, scaled so 1 is about the smallest step a
// person can see and 0.5 or less is rounding noise.
function colourDistance(c1, c2) {
  const [l1, a1, b1] = toOklab(c1);
  const [l2, a2, b2] = toOklab(c2);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) * 100;
}

function toOklab({ r, g, b }) {
  const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function rgbaToString({ r, g, b, a }) {
  const hex = '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  return a < 1 ? `${hex} at ${Math.round(a * 100)}% opacity` : hex;
}

// Token lengths may be rem/em; the page's root font size decides their px.
function lengthToPx(value, rootPx) {
  const match = String(value).trim().match(/^(-?\d*\.?\d+)(px|rem|em)$/i);
  if (!match) return null;
  const n = parseFloat(match[1]);
  return match[2].toLowerCase() === 'px' ? n : n * rootPx;
}

function selectorFor(el) {
  const parts = [];
  let node = el;
  while (node && node.nodeType === 1 && node.tagName !== 'BODY' && node.tagName !== 'HTML' && parts.length < 4) {
    if (node.id && /^[A-Za-z][\w-]*$/.test(node.id)) { parts.unshift('#' + node.id); break; }
    let part = node.tagName.toLowerCase();
    const classes = [...node.classList].filter((c) => /^[A-Za-z_-][\w-]*$/.test(c)).slice(0, 2);
    if (classes.length) part += '.' + classes.join('.');
    const parent = node.parentElement;
    if (parent) {
      const sameTag = [...parent.children].filter((c) => c.tagName === node.tagName);
      if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(node) + 1})`;
    }
    parts.unshift(part);
    node = parent;
  }
  return parts.join(' > ') || el.tagName.toLowerCase();
}

function hasOwnText(el) {
  return [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
}

// Page text can hold patient or customer data, so it is only included in
// findings when the run was started with --include-text.
function textSample(el) {
  if (!CONFIG.includeText) return undefined;
  return el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40);
}

const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'LINK', 'META', 'HEAD', 'TITLE']);

// Every element the user can actually see, capped so huge pages stay fast.
// The cap is reported, never hidden.
function renderedElements(doc, win) {
  const found = [];
  let capped = false;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT, {
    acceptNode(el) {
      if (SKIPPED_TAGS.has(el.tagName) || el.id === 'dqe-overlay') return NodeFilter.FILTER_REJECT;
      const style = win.getComputedStyle(el);
      if (style.display === 'none') return NodeFilter.FILTER_REJECT;
      if (style.visibility !== 'visible' || el.getClientRects().length === 0) return NodeFilter.FILTER_SKIP;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  while (walker.nextNode()) {
    if (found.length >= CONFIG.maxElements) { capped = true; break; }
    found.push(walker.currentNode);
  }
  return { elements: found, capped };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextFrames(win) {
  return new Promise((resolve) => win.requestAnimationFrame(() => win.requestAnimationFrame(resolve)));
}
