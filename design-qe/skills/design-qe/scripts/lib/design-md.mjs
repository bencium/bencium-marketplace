// Reads design tokens out of a DESIGN.md file. Two shapes are supported:
//  1. YAML frontmatter as in the Google DESIGN.md spec (colors, typography,
//     rounded, spacing, components) — the normative layer when present.
//  2. Markdown tables and CSS declarations in the body, e.g.
//     | `--primary` | `oklch(0.5 0.1 180)` | accent |   or   `--gap: 16px;`

import { parseYamlLite } from './yaml-lite.mjs';
import {
  addToken, addUnclassified, classifyLoose, isColor, isLength, addSpacingShorthand,
} from './token-kinds.mjs';

export function readDesignMd(text, set, sourceName = 'DESIGN.md') {
  const { frontmatter, body } = splitFrontmatter(text);
  if (frontmatter) readFrontmatter(frontmatter, set, `${sourceName} frontmatter`);
  readBodyTables(body, set, `${sourceName} body`);
  readBodyCssDeclarations(body, set, `${sourceName} body`);
}

function splitFrontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  return match ? { frontmatter: match[1], body: match[2] } : { frontmatter: null, body: text };
}

function readFrontmatter(yamlText, set, source) {
  const { data, skipped } = parseYamlLite(yamlText);
  skipped.forEach(({ line, text }) => set.log.push(`${source}: could not read line ${line}: "${text}"`));

  Object.entries(data.colors || {}).forEach(([name, value]) => addToken(set, 'colors', `colors.${name}`, value, source));
  Object.entries(data.rounded || {}).forEach(([name, value]) => addToken(set, 'radii', `rounded.${name}`, value, source));
  Object.entries(data.spacing || {}).forEach(([name, value]) => addToken(set, 'spacing', `spacing.${name}`, value, source));
  Object.entries(data.typography || {}).forEach(([name, style]) => readTypeStyle(set, `typography.${name}`, style, source));
  Object.entries(data.components || {}).forEach(([name, props]) => readComponent(set, data, `components.${name}`, props, source));
}

function readTypeStyle(set, name, style, source) {
  if (style.fontSize) addToken(set, 'fontSizes', `${name}.fontSize`, style.fontSize, source);
  if (style.fontFamily) addToken(set, 'fontFamilies', `${name}.fontFamily`, style.fontFamily, source);
  // A text style without a weight is set in the normal weight (400).
  addToken(set, 'fontWeights', `${name}.fontWeight`, style.fontWeight || 400, style.fontWeight ? source : `${source} (no weight given, so normal 400)`);
}

// Component values count as allowed values too, after their {refs} resolve.
function readComponent(set, data, name, props, source) {
  Object.entries(props).forEach(([prop, rawValue]) => {
    const value = resolveRef(data, rawValue);
    const tokenName = `${name}.${prop}`;
    if (value === undefined) return addUnclassified(set, tokenName, rawValue, source, 'reference points at a token that does not exist');
    if (prop === 'backgroundColor' || prop === 'textColor') return addToken(set, 'colors', tokenName, value, source);
    if (prop === 'rounded') return addToken(set, 'radii', tokenName, value, source);
    if (prop === 'padding') return addSpacingShorthand(set, tokenName, value, source);
    if (prop === 'typography' && typeof value === 'object') return readTypeStyle(set, tokenName, value, source);
    return addUnclassified(set, tokenName, typeof value === 'object' ? JSON.stringify(value) : value, source, `component property "${prop}" is not checked against the page`);
  });
}

function resolveRef(data, value) {
  const ref = typeof value === 'string' && value.match(/^\{([^}]+)\}$/);
  if (!ref) return value;
  return ref[1].split('.').reduce((node, key) => (node == null ? undefined : node[key]), data);
}

// Table rows: names are the backticked cells that are not values; values are
// backticked cells (or bare cells) that look like a colour or a length.
// "a / b" in both name and value cells pairs up by position.
function readBodyTables(body, set, source) {
  let heading = '';
  body.split(/\r?\n/).forEach((line) => {
    const headingMatch = line.match(/^#{1,6}\s+(.*)$/);
    if (headingMatch) { heading = headingMatch[1]; return; }
    if (!/^\s*\|/.test(line) || /^\s*\|[\s:|-]+\|\s*$/.test(line)) return;

    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    const nameCell = cells.find((cell) => backticked(cell).some((part) => !looksLikeValue(part)));
    const valueCell = cells.find((cell) => cellValues(cell).length > 0);
    if (!nameCell || !valueCell) return;

    const names = backticked(nameCell).filter((part) => !looksLikeValue(part));
    const values = cellValues(valueCell);
    values.forEach((value, i) => {
      const name = names[i] || names[0];
      classifyLoose(set, name, value, `${source} table under "${heading}"`, heading);
    });
  });
}

function readBodyCssDeclarations(body, set, source) {
  const declaration = /(--[\w-]+)\s*:\s*([^;\n]+);/g;
  for (const match of body.matchAll(declaration)) {
    const value = match[2].trim();
    if (isColor(value) || isLength(value)) classifyLoose(set, match[1], value, `${source} CSS declaration`);
  }
}

function backticked(cell) {
  return [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
}

function cellValues(cell) {
  const parts = backticked(cell);
  const candidates = parts.length ? parts : cell.split('/').map((part) => part.trim());
  return candidates.filter(looksLikeValue);
}

function looksLikeValue(text) {
  return isColor(text) || isLength(text);
}
