// Reads design tokens from files other than DESIGN.md:
//  - W3C design token JSON ("$value"/"$type"), which Figma variable exports use
//  - Tokens Studio JSON ("value"/"type")
//  - a flat { "name": "value" } map, e.g. saved output of the Figma MCP
//    get_variable_defs tool
//  - CSS files with custom properties (--name: value;)

import {
  addToken, addUnclassified, classifyLoose, isColor, isLength, addSpacingShorthand,
} from './token-kinds.mjs';

export function readTokenFile(text, fileName, set) {
  if (/\.css$/i.test(fileName)) return readCssFile(text, set, fileName);
  const json = JSON.parse(text);
  const leaves = collectLeaves(json);
  if (leaves.length === 0) return set.log.push(`${fileName}: no tokens found`);
  leaves.forEach((leaf) => readLeaf(set, json, leaf, fileName));
  set.log.push(`${fileName}: read ${leaves.length} token entries`);
}

// A leaf is a token object ($value or value) or a plain string in a flat map.
function collectLeaves(node, path = [], inheritedType = null, out = []) {
  if (typeof node === 'string' || typeof node === 'number') {
    out.push({ path, value: node, type: inheritedType });
    return out;
  }
  if (!node || typeof node !== 'object') return out;

  const groupType = node.$type || inheritedType;
  if ('$value' in node) {
    out.push({ path, value: node.$value, type: node.$type || inheritedType });
    return out;
  }
  if ('value' in node && ('type' in node || typeof node.value !== 'object')) {
    out.push({ path, value: node.value, type: node.type || inheritedType });
    return out;
  }
  Object.entries(node)
    .filter(([key]) => !key.startsWith('$'))
    .forEach(([key, child]) => collectLeaves(child, [...path, key], groupType, out));
  return out;
}

function readLeaf(set, root, leaf, source) {
  const name = leaf.path.join('.');
  const value = resolveAlias(root, leaf.value);
  const type = String(leaf.type || '').toLowerCase();

  if (value === undefined) return addUnclassified(set, name, leaf.value, source, 'alias points at a token that does not exist');
  if (type === 'typography' && typeof value === 'object') return readTypography(set, root, name, value, source);
  if (type === 'color') return addToken(set, 'colors', name, value, source);
  if (type === 'fontfamily' || type === 'fontfamilies') return addToken(set, 'fontFamilies', name, [].concat(value).join(', '), source);
  if (type === 'fontweight' || type === 'fontweights') return addToken(set, 'fontWeights', name, value, source);
  if (type === 'fontsize' || type === 'fontsizes') return addToken(set, 'fontSizes', name, withUnit(value), source);
  if (type === 'borderradius') return addToken(set, 'radii', name, withUnit(value), source);
  if (type === 'spacing') return addSpacingShorthand(set, name, withUnit(value), source);
  if (type === 'dimension') return classifyLoose(set, name, withUnit(value), source);
  if (typeof value === 'object') return addUnclassified(set, name, JSON.stringify(value), source, `token type "${type || 'none'}" is not checked against the page`);
  // Untyped bare numbers (line heights, opacities, weights) are not lengths,
  // so they are not given a px unit here.
  return classifyLoose(set, name, String(value), source);
}

function readTypography(set, root, name, value, source) {
  const fontSize = resolveAlias(root, value.fontSize);
  const fontFamily = resolveAlias(root, value.fontFamily);
  const fontWeight = resolveAlias(root, value.fontWeight);
  if (fontSize) addToken(set, 'fontSizes', `${name}.fontSize`, withUnit(fontSize), source);
  if (fontFamily) addToken(set, 'fontFamilies', `${name}.fontFamily`, [].concat(fontFamily).join(', '), source);
  // A text style without a weight is set in the normal weight (400).
  addToken(set, 'fontWeights', `${name}.fontWeight`, fontWeight || 400, fontWeight ? source : `${source} (no weight given, so normal 400)`);
}

// W3C dimension values may be { value: 16, unit: "px" }; Tokens Studio often
// writes bare numbers such as "24". Both mean px.
function withUnit(value) {
  if (value && typeof value === 'object' && 'value' in value) return `${value.value}${value.unit || 'px'}`;
  if (typeof value === 'number' || /^-?\d*\.?\d+$/.test(String(value).trim())) return `${String(value).trim()}px`;
  return value;
}

function resolveAlias(root, value, depth = 0) {
  const alias = typeof value === 'string' && value.match(/^\{([^}]+)\}$/);
  if (!alias || depth > 10) return value;
  const target = alias[1].split('.').reduce((node, key) => (node == null ? undefined : node[key]), root);
  if (target === undefined) return undefined;
  const next = typeof target === 'object' && target !== null ? (target.$value ?? target.value ?? target) : target;
  return resolveAlias(root, next, depth + 1);
}

// Only `:root` and Tailwind `@theme` blocks are read. Dark-theme blocks
// (.dark, [data-theme], prefers-color-scheme) hold a different theme's values;
// mixing them in would allow dark colours on light pages.
function readCssFile(text, set, source) {
  let count = 0;
  const lightOnly = text.replace(/@media[^{]*prefers-color-scheme\s*:\s*dark[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const blocks = [...lightOnly.matchAll(/(?:^|[}\s]):root\s*\{([^}]*)\}|@theme(?:\s+\w+)?\s*\{([^}]*)\}/g)]
    .map((match) => match[1] || match[2]);
  for (const match of blocks.join('\n').matchAll(/(--[\w-]+)\s*:\s*([^;}]+)[;}]?/g)) {
    const value = match[2].trim();
    if (!isColor(value) && !isLength(value)) continue;
    classifyLoose(set, match[1], value, source);
    count++;
  }
  set.log.push(`${source}: read ${count} custom properties with colour or length values from :root / @theme`);
}
