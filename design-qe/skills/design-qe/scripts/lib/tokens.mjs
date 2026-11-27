// Builds one token set from every source the user points at, and records
// where each token came from. Same name with different values across sources
// is reported as a conflict rather than silently resolved.

import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { readDesignMd } from './design-md.mjs';
import { readTokenFile } from './token-files.mjs';
import { TOKEN_KINDS, emptyTokenSet } from './token-kinds.mjs';

export function buildTokenSet({ designMd, tokenFiles = [] }) {
  const set = emptyTokenSet();

  if (designMd) {
    readDesignMd(readFileSync(designMd, 'utf8'), set, basename(designMd));
  }
  tokenFiles.forEach((file) => {
    try {
      readTokenFile(readFileSync(file, 'utf8'), basename(file), set);
    } catch (error) {
      set.log.push(`${basename(file)}: could not be read (${error.message})`);
    }
  });

  set.conflicts = findConflicts(set);
  TOKEN_KINDS.forEach((kind) => { set[kind] = dedupeByValue(set[kind]); });
  set.log.unshift(summarise(set));
  return set;
}

function findConflicts(set) {
  const byName = new Map();
  TOKEN_KINDS.forEach((kind) => set[kind].forEach((token) => {
    const key = `${kind}:${token.name.replace(/^--/, '')}`;
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(token);
  }));
  return [...byName.entries()]
    .filter(([, tokens]) => new Set(tokens.map((t) => t.value.toLowerCase())).size > 1)
    .map(([key, tokens]) => ({ token: key, values: tokens.map(({ value, source }) => ({ value, source })) }));
}

// Several names can share one value; keep one entry and list every name.
function dedupeByValue(tokens) {
  const byValue = new Map();
  tokens.forEach((token) => {
    const key = token.value.toLowerCase();
    if (!byValue.has(key)) byValue.set(key, { value: token.value, names: [], sources: [] });
    const entry = byValue.get(key);
    if (!entry.names.includes(token.name)) entry.names.push(token.name);
    if (!entry.sources.includes(token.source)) entry.sources.push(token.source);
  });
  return [...byValue.values()];
}

function summarise(set) {
  const counts = TOKEN_KINDS.map((kind) => `${set[kind].length} ${kind}`).join(', ');
  return `Allowed values: ${counts}. Not usable as checks: ${set.unclassified.length}. Conflicts: ${set.conflicts.length}.`;
}
