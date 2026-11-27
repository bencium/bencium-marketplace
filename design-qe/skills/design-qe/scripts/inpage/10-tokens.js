// Check 1 — token conformance. Reads the rendered (computed) colour, font
// size, font family, weight, spacing and corner radius of every visible
// element and flags each value that is not one of the design tokens.
// Findings are grouped by property and value, so one stray colour used on
// 200 elements is one finding with a count, not 200 lines.

const SIDES = ['Top', 'Right', 'Bottom', 'Left'];
const CORNERS = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'];
const SVG_SHAPES = new Set(['rect', 'circle', 'ellipse', 'line', 'path', 'polygon', 'polyline']);

function checkTokens(doc, win) {
  const rootPx = parseFloat(win.getComputedStyle(doc.documentElement).fontSize) || 16;
  const allowed = prepareAllowedValues(rootPx);
  const tally = createTally(allowed);
  const { elements, capped } = renderedElements(doc, win);

  elements.forEach((el) => {
    const style = win.getComputedStyle(el);
    const where = () => selectorFor(el);
    checkTextStyles(el, style, tally, where);
    checkSurfaceColours(el, style, tally, where);
    checkSpacing(el, style, tally, where, win);
    checkRadius(el, style, tally, where);
  });

  return {
    status: 'MEASURED',
    rootFontSizePx: rootPx,
    elementsScanned: elements.length,
    elementLimitReached: capped,
    perProperty: tally.perProperty,
    notMeasured: tally.notMeasured,
    findings: [...tally.groups.values()].sort((a, b) => b.count - a.count),
  };
}

function prepareAllowedValues(rootPx) {
  const lengths = (list) => list.map((t) => ({ ...t, px: lengthToPx(t.value, rootPx) })).filter((t) => t.px !== null);
  return {
    colors: TOKENS.colors.map((t) => ({ ...t, rgba: toRgba(t.value) })).filter((t) => t.rgba),
    fontSizes: lengths(TOKENS.fontSizes),
    spacing: lengths(TOKENS.spacing),
    radii: lengths(TOKENS.radii),
    fontFamilies: TOKENS.fontFamilies.map((t) => ({ ...t, family: firstFamily(t.value) })),
    fontWeights: TOKENS.fontWeights.map((t) => ({ ...t, weight: String(t.value) })),
  };
}

// The tally records every checked value; kinds with no tokens are reported as
// not measured instead of passing by default.
function createTally(allowed) {
  const tally = { groups: new Map(), perProperty: {}, notMeasured: [] };
  const kindOf = { colour: 'colors', 'font-size': 'fontSizes', 'font-family': 'fontFamilies', 'font-weight': 'fontWeights', spacing: 'spacing', radius: 'radii' };
  Object.entries(kindOf).forEach(([property, kind]) => {
    if (allowed[kind].length === 0) tally.notMeasured.push({ property, reason: `no ${kind} tokens in the token sources` });
  });
  tally.allowed = allowed;
  tally.kindOf = kindOf;
  return tally;
}

function record(tally, property, cssProperty, shownValue, verdict, where) {
  if (!tally.perProperty[property]) tally.perProperty[property] = { checked: 0, matching: 0 };
  tally.perProperty[property].checked++;
  if (verdict.status === 'on-token') { tally.perProperty[property].matching++; return; }

  const key = `${cssProperty}|${shownValue}`;
  if (!tally.groups.has(key)) {
    tally.groups.set(key, { property: cssProperty, value: shownValue, status: verdict.status, nearest: verdict.nearest, count: 0, samples: [] });
  }
  const group = tally.groups.get(key);
  group.count++;
  if (group.samples.length < CONFIG.samplesPerFinding) group.samples.push(where());
}

function isMeasured(tally, property) {
  return tally.allowed[tally.kindOf[property]].length > 0;
}

function checkColour(tally, cssProperty, value, where) {
  if (!isMeasured(tally, 'colour')) return;
  const rgba = toRgba(value);
  if (!rgba || rgba.a === 0) return;
  let best = null;
  tally.allowed.colors.forEach((token) => {
    const alphaGap = Math.abs(token.rgba.a - rgba.a);
    const distance = colourDistance(token.rgba, rgba) + alphaGap * 100;
    if (!best || distance < best.distance) best = { token, distance };
  });
  const verdict = classifyDistance(best.distance, CONFIG.colourTolerance, CONFIG.colourNearMiss, best.token, best.distance.toFixed(1) + ' colour-difference units');
  record(tally, 'colour', cssProperty, rgbaToString(rgba), verdict, where);
}

function checkLength(tally, property, cssProperty, px, tokens, where) {
  if (!isMeasured(tally, property)) return;
  let best = null;
  tokens.forEach((token) => {
    const distance = Math.abs(token.px - Math.abs(px));
    if (!best || distance < best.distance) best = { token, distance };
  });
  const verdict = classifyDistance(best.distance, CONFIG.lengthTolerancePx, CONFIG.lengthNearMissPx, best.token, best.distance.toFixed(1) + 'px away');
  record(tally, property, cssProperty, `${Math.round(px * 100) / 100}px`, verdict, where);
}

function classifyDistance(distance, tolerance, nearMiss, token, gapText) {
  if (distance <= tolerance) return { status: 'on-token' };
  const nearest = { names: token.names.slice(0, 3), value: token.value, gap: gapText };
  return { status: distance <= nearMiss ? 'near-miss' : 'off-token', nearest };
}

function checkTextStyles(el, style, tally, where) {
  const isSvgText = el.namespaceURI === 'http://www.w3.org/2000/svg' && el.tagName.toLowerCase() === 'text';
  if (!hasOwnText(el) && !isSvgText) return;

  checkColour(tally, isSvgText ? 'fill (text)' : 'color', isSvgText ? style.fill : style.color, where);
  checkLength(tally, 'font-size', 'font-size', parseFloat(style.fontSize), tally.allowed.fontSizes, where);

  if (isMeasured(tally, 'font-family')) {
    const family = firstFamily(style.fontFamily);
    const onToken = tally.allowed.fontFamilies.some((t) => t.family === family);
    const verdict = onToken ? { status: 'on-token' } : { status: 'off-token', nearest: { names: tally.allowed.fontFamilies.map((t) => t.family).slice(0, 3), value: '', gap: 'family not in tokens' } };
    record(tally, 'font-family', 'font-family', family, verdict, where);
  }
  if (isMeasured(tally, 'font-weight')) {
    const onToken = tally.allowed.fontWeights.some((t) => t.weight === style.fontWeight);
    const verdict = onToken ? { status: 'on-token' } : { status: 'off-token', nearest: { names: tally.allowed.fontWeights.map((t) => t.weight), value: '', gap: 'weight not in tokens' } };
    record(tally, 'font-weight', 'font-weight', style.fontWeight, verdict, where);
  }
}

function checkSurfaceColours(el, style, tally, where) {
  checkColour(tally, 'background-color', style.backgroundColor, where);
  SIDES.forEach((side) => {
    if (parseFloat(style[`border${side}Width`]) > 0 && style[`border${side}Style`] !== 'none') {
      checkColour(tally, 'border-color', style[`border${side}Color`], where);
    }
  });
  if (SVG_SHAPES.has(el.tagName.toLowerCase())) {
    if (style.fill !== 'none') checkColour(tally, 'fill', style.fill, where);
    if (style.stroke !== 'none') checkColour(tally, 'stroke', style.stroke, where);
  }
}

function checkSpacing(el, style, tally, where, win) {
  const autoCentred = isAutoCentred(el, style, win);
  SIDES.forEach((side) => {
    const padding = parseFloat(style[`padding${side}`]);
    if (padding) checkLength(tally, 'spacing', 'padding', padding, tally.allowed.spacing, where);
    const isHorizontal = side === 'Left' || side === 'Right';
    const margin = parseFloat(style[`margin${side}`]);
    if (margin && !(isHorizontal && autoCentred)) checkLength(tally, 'spacing', 'margin', margin, tally.allowed.spacing, where);
  });
  if (/flex|grid/.test(style.display)) {
    ['rowGap', 'columnGap'].forEach((gapProp) => {
      const gap = parseFloat(style[gapProp]);
      if (gap) checkLength(tally, 'spacing', 'gap', gap, tally.allowed.spacing, where);
    });
  }
}

// `margin: 0 auto` computes to equal pixel margins; those are layout, not
// spacing choices, so they are skipped.
function isAutoCentred(el, style, win) {
  const left = parseFloat(style.marginLeft);
  const right = parseFloat(style.marginRight);
  const parent = el.parentElement;
  if (!parent || left <= 0 || Math.abs(left - right) > 1) return false;
  const parentStyle = win.getComputedStyle(parent);
  const parentContent = parent.clientWidth - parseFloat(parentStyle.paddingLeft) - parseFloat(parentStyle.paddingRight);
  return Math.abs(parentContent - el.getBoundingClientRect().width - left - right) < 1.5;
}

// Pill and circle shapes use "as round as possible" radii, which are geometry
// rather than a token choice.
function checkRadius(el, style, tally, where) {
  const rect = el.getBoundingClientRect();
  const fullyRound = Math.min(rect.width, rect.height) / 2 - 0.5;
  const seen = new Set();
  CORNERS.forEach((corner) => {
    const raw = style[`border${corner}Radius`];
    if (!raw || raw.includes('%')) return;
    const px = parseFloat(raw);
    if (!px || px >= fullyRound || seen.has(px)) return;
    seen.add(px);
    checkLength(tally, 'radius', 'border-radius', px, tally.allowed.radii, where);
  });
}

function firstFamily(stack) {
  return String(stack).split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase();
}
