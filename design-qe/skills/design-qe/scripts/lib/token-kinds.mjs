// Shared rules for deciding what kind of design token a raw value is.
// Colours and lengths stay as the raw CSS strings written in the source; the
// browser converts them later, so OKLCH, hex, rgb() and rem all work the same.

const COLOR_PATTERN = /^(#[0-9a-f]{3,8}|(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(.+\))$/i;
const LENGTH_PATTERN = /^-?\d*\.?\d+(px|rem|em)$/i;

const CONTEXT_RULES = [
  { kind: 'radii', pattern: /radius|rounded|corner/i },
  { kind: 'fontSizes', pattern: /font-?size|type|text|heading|display|body|caption|label|title/i },
  { kind: 'spacing', pattern: /spac|gap|gutter|margin|padding|inset|stack|space/i },
];

export const TOKEN_KINDS = ['colors', 'fontSizes', 'fontFamilies', 'fontWeights', 'spacing', 'radii'];

export function isColor(value) {
  return typeof value === 'string' && COLOR_PATTERN.test(value.trim());
}

export function isLength(value) {
  return typeof value === 'string' && LENGTH_PATTERN.test(value.trim());
}

// A bare length ("16px") says nothing about its job, so the token name or the
// heading it sits under decides whether it is a font size, spacing or radius.
export function kindForLength(context) {
  const rule = CONTEXT_RULES.find(({ pattern }) => pattern.test(context));
  return rule ? rule.kind : null;
}

// Shorthand such as "8px 16px" holds several allowed spacing values. Each part
// gets its own name so a shorthand is not mistaken for two clashing values.
export function addSpacingShorthand(set, name, value, source) {
  const parts = String(value).trim().split(/\s+/).filter(isLength);
  parts.forEach((part, i) => addToken(set, 'spacing', parts.length > 1 ? `${name}[${i + 1}]` : name, part, source));
}

export function emptyTokenSet() {
  const set = { unclassified: [], log: [] };
  TOKEN_KINDS.forEach((kind) => { set[kind] = []; });
  return set;
}

export function addToken(set, kind, name, value, source) {
  set[kind].push({ name, value: String(value).trim(), source });
}

export function addUnclassified(set, name, value, source, reason) {
  set.unclassified.push({ name, value: String(value), source, reason });
}

// Classify one name/value pair from any source that does not declare a type.
export function classifyLoose(set, name, value, source, context = '') {
  if (isColor(value)) return addToken(set, 'colors', name, value, source);
  if (isLength(value)) {
    const kind = kindForLength(`${name} ${context}`);
    if (kind) return addToken(set, kind, name, value, source);
    return addUnclassified(set, name, value, source, 'length with no colour, type, spacing or radius hint in its name or heading');
  }
  return addUnclassified(set, name, value, source, 'not a colour or a px/rem/em length');
}
