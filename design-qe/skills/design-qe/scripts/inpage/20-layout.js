// Check 2 — breakpoint layout. At the current width, finds:
//  - sideways scrolling of the whole page, and the elements causing it
//  - content wider than the screen that a wrapper with hidden overflow cuts
//    off silently (the page does not scroll, so users never see the rest)
//  - text cut off by a box that hides overflow (including "..." truncation)
//  - text spilling out of its box without being cut off
//  - chart labels (SVG text) running past the edge of their chart
// Each finding names the cause when it is visible in the styles, e.g. a
// label that cannot wrap because of `white-space: nowrap`.

const CLIPPING = new Set(['hidden', 'clip']);

function checkLayout(doc, win) {
  const { elements, capped } = renderedElements(doc, win);
  const findings = { clippedText: [], spillingText: [], chartLabels: [] };

  elements.forEach((el) => {
    const style = win.getComputedStyle(el);
    const clipped = findClippedText(el, style, win);
    if (clipped) findings.clippedText.push(clipped);
    const spill = findSpillingText(el, style, doc);
    if (spill) findings.spillingText.push(spill);
    const label = findClippedChartLabel(el, win);
    if (label) findings.chartLabels.push(label);
  });

  return {
    status: 'MEASURED',
    viewportWidth: win.innerWidth,
    elementsScanned: elements.length,
    elementLimitReached: capped,
    horizontalScroll: findHorizontalScroll(doc, win, elements),
    cutAtScreenEdge: capList(findContentCutAtScreenEdge(doc, win, elements)),
    clippedText: capList(findings.clippedText),
    spillingText: capList(findings.spillingText),
    chartLabels: capList(findings.chartLabels),
  };
}

function findHorizontalScroll(doc, win, elements) {
  const pageWidth = doc.documentElement.clientWidth;
  const overflowPx = Math.max(doc.documentElement.scrollWidth, doc.body.scrollWidth) - pageWidth;
  if (overflowPx <= 1) return { present: false, overflowPx: 0, causes: [] };

  // Report only the outermost elements that stick out, ignoring anything
  // inside a box that already hides or scrolls its own overflow.
  const causes = elements
    .filter((el) => el.getBoundingClientRect().right > pageWidth + 1)
    .filter((el) => !el.parentElement || el.parentElement.getBoundingClientRect().right <= pageWidth + 1)
    .filter((el) => !insideOverflowContainer(el, win))
    .map((el) => ({
      selector: selectorFor(el),
      rightEdgePx: Math.round(el.getBoundingClientRect().right),
      widthPx: Math.round(el.getBoundingClientRect().width),
      ...describeWidthCause(el, win, doc),
    }))
    // Elements with a fixed width are usually the root cause; their
    // neighbours are often only stretched to match them.
    .sort((a, b) => Number(b.fixedWidth) - Number(a.fixedWidth));
  return { present: true, overflowPx: Math.round(overflowPx), pageWidthPx: pageWidth, causes: capList(causes) };
}

function findContentCutAtScreenEdge(doc, win, elements) {
  const pageWidth = doc.documentElement.clientWidth;
  const sticksOut = (el) => el.getBoundingClientRect().right > pageWidth + 1;
  return elements
    .filter((el) => sticksOut(el) && (!el.parentElement || !sticksOut(el.parentElement)) && isContent(el))
    .map((el) => ({ el, wrapper: nearestClippingAncestor(el, win) }))
    .filter(({ wrapper }) => wrapper && !sticksOut(wrapper))
    .map(({ el, wrapper }) => ({
      selector: selectorFor(el),
      hiddenBy: selectorFor(wrapper),
      widthPx: Math.round(el.getBoundingClientRect().width),
      cutOffPx: Math.round(el.getBoundingClientRect().right - pageWidth),
      ...describeWidthCause(el, win, doc),
    }));
}

// Empty decorative layers (background shapes, canvases) often overflow on
// purpose; only text and controls count as content being cut off. Chart
// labels inside SVG have their own check.
function isContent(el) {
  if (el.closest('svg')) return false;
  return Boolean(el.textContent.trim()) || el.matches('input, button, select, textarea, a, img, video');
}

function nearestClippingAncestor(el, win) {
  for (let node = el.parentElement; node && node.tagName !== 'HTML'; node = node.parentElement) {
    if (CLIPPING.has(win.getComputedStyle(node).overflowX)) return node;
  }
  return null;
}

function insideOverflowContainer(el, win) {
  for (let node = el.parentElement; node && node.tagName !== 'BODY'; node = node.parentElement) {
    if (win.getComputedStyle(node).overflowX !== 'visible') return true;
  }
  return false;
}

function describeWidthCause(el, win, doc) {
  const style = win.getComputedStyle(el);
  const declared = declaredFixedWidth(el, doc);
  if (declared) return { fixedWidth: true, cause: `fixed ${declared.property} ${declared.value} set by \`${declared.rule}\`` };
  if (style.whiteSpace === 'nowrap' || style.whiteSpace === 'pre') return { fixedWidth: false, cause: `text cannot wrap (white-space: ${style.whiteSpace})` };
  return { fixedWidth: false, cause: 'wider than the page, probably stretched by a wider neighbour or child' };
}

// Finds a width or min-width in px/rem/em declared on the element itself,
// inline or in a same-origin stylesheet. Stylesheets from other origins
// cannot be read by the page and are skipped.
function declaredFixedWidth(el, doc) {
  const fixed = (value) => /^\d*\.?\d+(px|rem|em)$/.test(value || '');
  for (const property of ['width', 'min-width']) {
    const inline = el.style.getPropertyValue(property);
    if (fixed(inline)) return { property, value: inline, rule: 'inline style' };
  }
  for (const sheet of doc.styleSheets) {
    let rules;
    try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of styleRules(rules)) {
      if (!safeMatches(el, rule.selectorText)) continue;
      for (const property of ['width', 'min-width']) {
        const value = rule.style.getPropertyValue(property);
        if (fixed(value)) return { property, value, rule: rule.selectorText };
      }
    }
  }
  return null;
}

// Style rules, including those inside @media, @supports and @layer blocks
// (only blocks whose condition currently applies).
function* styleRules(rules) {
  for (const rule of rules) {
    if (rule.selectorText && rule.style) yield rule;
    else if (rule.cssRules && (!rule.media || matchMediaInFrame(rule))) yield* styleRules(rule.cssRules);
  }
}

function matchMediaInFrame(rule) {
  const view = rule.parentStyleSheet && rule.parentStyleSheet.ownerNode && rule.parentStyleSheet.ownerNode.ownerDocument.defaultView;
  return view ? view.matchMedia(rule.media.mediaText).matches : true;
}

function safeMatches(el, selector) {
  try { return el.matches(selector); } catch { return false; }
}

function findClippedText(el, style, win) {
  if (!holdsTextDirectly(el, win)) return null;
  const clipsX = CLIPPING.has(style.overflowX);
  const clipsY = CLIPPING.has(style.overflowY);
  const hiddenX = clipsX ? el.scrollWidth - el.clientWidth : 0;
  // Fonts often overhang their line box by a pixel or two; ignore that.
  const hiddenY = clipsY ? el.scrollHeight - el.clientHeight : 0;
  if (hiddenX <= 1 && hiddenY <= 2) return null;

  const truncated = style.textOverflow === 'ellipsis' && hiddenX > 1;
  return {
    selector: selectorFor(el),
    kind: truncated ? 'truncated with "..."' : 'cut off',
    hiddenPx: { horizontal: Math.max(0, Math.round(hiddenX)), vertical: Math.max(0, Math.round(hiddenY)) },
    cause: /nowrap|pre/.test(style.whiteSpace) ? `label cannot wrap (white-space: ${style.whiteSpace})` : 'box is smaller than its text',
    text: textSample(el),
  };
}

// A label box holds its text itself or through inline children only. Layout
// wrappers whose overflow hides whole blocks are covered by the screen-edge
// check instead, so they are not reported here as "text cut off".
function holdsTextDirectly(el, win) {
  if (!el.textContent.trim()) return false;
  return hasOwnText(el) || [...el.children].every((child) => win.getComputedStyle(child).display.startsWith('inline'));
}

function findSpillingText(el, style, doc) {
  if (!hasOwnText(el) || style.display.startsWith('inline') || style.display === 'contents') return null;
  if (CLIPPING.has(style.overflowX) || CLIPPING.has(style.overflowY)) return null;

  const box = el.getBoundingClientRect();
  const range = doc.createRange();
  range.selectNodeContents(el);
  const text = range.getBoundingClientRect();
  const spillRight = text.right - box.right;
  const spillBottom = text.bottom - box.bottom;
  if (text.width === 0 || (spillRight <= 2 && spillBottom <= 2)) return null;

  return {
    selector: selectorFor(el),
    spillPx: { right: Math.max(0, Math.round(spillRight)), bottom: Math.max(0, Math.round(spillBottom)) },
    cause: /nowrap|pre/.test(style.whiteSpace)
      ? `label cannot wrap (white-space: ${style.whiteSpace})`
      : spillBottom > 2 ? `fixed height (${style.height}) is shorter than the text` : 'a word is longer than the box is wide',
    text: textSample(el),
  };
}

// SVG clips anything drawn outside its own box, so a label past the edge is
// cut off on screen even though the text is in the page.
function findClippedChartLabel(el, win) {
  if (el.namespaceURI !== 'http://www.w3.org/2000/svg' || el.tagName.toLowerCase() !== 'text') return null;
  const svg = el.ownerSVGElement;
  if (!svg || win.getComputedStyle(svg).overflow === 'visible') return null;
  const label = el.getBoundingClientRect();
  const chart = svg.getBoundingClientRect();
  const past = {
    left: Math.round(chart.left - label.left),
    right: Math.round(label.right - chart.right),
    top: Math.round(chart.top - label.top),
    bottom: Math.round(label.bottom - chart.bottom),
  };
  const worst = Object.entries(past).filter(([, px]) => px > 1);
  if (worst.length === 0) return null;
  return {
    selector: selectorFor(el),
    chart: selectorFor(svg),
    cutOffPx: Object.fromEntries(worst),
    cause: 'label runs past the chart edge; wrap it onto two lines, rotate it, or give the chart more room',
    text: textSample(el),
  };
}

function capList(list) {
  return { total: list.length, shown: list.slice(0, CONFIG.maxFindingsPerList) };
}
