// Joins the in-page check files into one script, with this run's settings and
// tokens baked in, so the agent pastes a single file into the browser once
// per page.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const INPAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'inpage');

export const AXE_VERSION = '4.14.1';
export const AXE_CDN_URL = `https://cdn.jsdelivr.net/npm/axe-core@${AXE_VERSION}/axe.min.js`;
// sha384 of vendor/axe.min.js; the CDN copy must match byte for byte.
export const AXE_INTEGRITY = 'sha384-xt1SFg49QaDwsyt0Xfs2XAyBtYPClXl3X2q5OOLeGAUmq9jZTYIMdztpF99WdhiH';

export function buildInjectScript(config, tokens) {
  const pageConfig = {
    runId: config.runId,
    widths: config.widths,
    frameUrl: config.frameUrl || null,
    serverUrl: config.serverUrl,
    axeCdnUrl: AXE_CDN_URL,
    axeIntegrity: AXE_INTEGRITY,
    includeText: config.includeText,
    maskSelectors: config.maskSelectors,
    maxElements: 5000,
    maxFindingsPerList: 25,
    samplesPerFinding: 3,
    colourTolerance: 1,
    colourNearMiss: 6,
    lengthTolerancePx: 0.5,
    lengthNearMissPx: 2,
    settleMs: 600,
    loadTimeoutMs: 15000,
  };
  const pageTokens = Object.fromEntries(
    ['colors', 'fontSizes', 'fontFamilies', 'fontWeights', 'spacing', 'radii'].map((kind) => [kind, tokens[kind]]),
  );
  const parts = readdirSync(INPAGE_DIR).filter((f) => f.endsWith('.js')).sort()
    .map((file) => withoutCommentLines(readFileSync(join(INPAGE_DIR, file), 'utf8')));

  return [
    '// design-qe in-page checks. Paste this whole file into the page, then use window.__dqe.',
    '(() => {',
    `const CONFIG = ${JSON.stringify(pageConfig)};`,
    `const TOKENS = ${JSON.stringify(pageTokens)};`,
    ...parts,
    'return window.__dqe.info();',
    '})();',
  ].join('\n');
}

// The bundle is pasted through the agent's browser tool on sites that block
// loading it, so whole-line comments and blank lines are dropped to keep it
// small. The commented source stays in scripts/inpage/.
function withoutCommentLines(source) {
  return source.split('\n').filter((line) => line.trim() && !line.trim().startsWith('//')).join('\n');
}
