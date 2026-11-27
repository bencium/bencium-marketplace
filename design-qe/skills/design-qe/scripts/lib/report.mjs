// Writes report.md for a run. Measured results and the opinion pass are kept
// in separate parts of the report. Any check without results says NOT
// MEASURED and why, so a gap can never read as a pass.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './run-folder.mjs';

export function writeReport(runDir) {
  const run = loadRun(runDir);
  const sections = [
    header(run),
    '## Part A — Measured results',
    tokenSection(run),
    layoutSection(run),
    visualSection(run),
    accessibilitySection(run),
    '## Part B — Opinion (not measured)',
    judgementSection(run),
    notCheckedSection(run),
  ];
  const path = join(runDir, 'report.md');
  writeFileSync(path, sections.join('\n\n') + '\n');
  return path;
}

function loadRun(runDir) {
  const config = readJson(join(runDir, 'config.json'));
  const widths = allWidths(runDir, config.widths);
  const byWidth = (prefix) => Object.fromEntries(widths.map((w) => [w, readJson(join(runDir, `${prefix}-${w}.json`), null)]));
  const judgementPath = join(runDir, 'judgement.md');
  return {
    config,
    tokens: readJson(join(runDir, 'tokens.json')),
    audits: byWidth('audit'),
    axe: byWidth('axe'),
    visual: readJson(join(runDir, 'visual.json'), null),
    judgement: existsSync(judgementPath) ? readFileSync(judgementPath, 'utf8').trim() : null,
  };
}

// Planned widths plus any width that has results, e.g. from the real-window
// fallback when the window could not be set to a planned width exactly.
function allWidths(runDir, planned) {
  const found = readdirSync(runDir)
    .map((file) => file.match(/^(?:audit|axe)-(\d+)\.json$/))
    .filter(Boolean)
    .map((match) => Number(match[1]));
  return [...new Set([...planned, ...found])].sort((a, b) => a - b);
}

function header({ config, tokens }) {
  return [
    `# Design QA report — ${config.page}`,
    '',
    `- Page: ${config.url}`,
    `- Run: ${config.runId}`,
    `- Browser: ${config.browser}`,
    `- Widths: ${config.widths.map((w) => `${w}px`).join(', ')}`,
    `- Design sources: ${[config.designMd, ...config.tokenFiles].filter(Boolean).join(', ')}`,
    `- ${tokens.log[0]}`,
  ].join('\n');
}

function notMeasured(reason) {
  return `**NOT measured** — ${reason}`;
}

function missingWidths(results, label) {
  return Object.entries(results).filter(([, r]) => !r).map(([w]) => `- ${w}px: ${notMeasured(`no ${label} results were saved for this width`)}`);
}

function tokenSection({ audits, tokens }) {
  const lines = ['### 1. Token conformance', 'Rendered values that are not one of the design tokens. "Near miss" means close to a token, probably meant to be that token.'];
  lines.push(...missingWidths(audits, 'token'));

  const measured = Object.entries(audits).filter(([, a]) => a && a.conformance);
  const merged = mergeFindingsAcrossWidths(measured);
  if (measured.length) {
    const skipped = measured[0][1].conformance.notMeasured;
    skipped.forEach(({ property, reason }) => lines.push(`- ${property}: ${notMeasured(reason)}`));
    const capped = measured.filter(([, a]) => a.conformance.elementLimitReached).map(([w]) => `${w}px`);
    if (capped.length) lines.push(`- Only the first 5,000 visible elements were checked at ${capped.join(', ')}.`);
    lines.push('', checkedCounts(measured));
  }
  if (measured.length && merged.length === 0) lines.push('', 'Every checked value matches a token.');
  if (merged.length) {
    lines.push('', '| Property | Rendered value | Verdict | Closest token | Uses | Widths | Example elements |', '|---|---|---|---|---|---|---|');
    merged.forEach((f) => lines.push(`| ${f.property} | \`${f.value}\` | ${f.status} | ${closest(f.nearest)} | ${f.count} | ${f.widths.join(', ')} | ${f.samples.map((s) => `\`${s}\``).join('<br>')} |`));
  }
  if (tokens.conflicts.length) {
    lines.push('', 'Token sources disagree:');
    tokens.conflicts.forEach((c) => lines.push(`- ${c.token}: ${c.values.map((v) => `\`${v.value}\` (${v.source})`).join(' vs ')}`));
  }
  if (tokens.unclassified.length) {
    lines.push('', `${tokens.unclassified.length} token entries could not be used as checks (see tokens.json, "unclassified").`);
  }
  return lines.join('\n');
}

function mergeFindingsAcrossWidths(measured) {
  const merged = new Map();
  measured.forEach(([width, audit]) => audit.conformance.findings.forEach((f) => {
    const key = `${f.property}|${f.value}`;
    if (!merged.has(key)) merged.set(key, { ...f, count: 0, widths: [], samples: [] });
    const entry = merged.get(key);
    entry.count = Math.max(entry.count, f.count);
    entry.widths.push(`${width}px`);
    f.samples.forEach((s) => { if (entry.samples.length < 3 && !entry.samples.includes(s)) entry.samples.push(s); });
  }));
  return [...merged.values()].sort((a, b) => (a.status === b.status ? b.count - a.count : a.status === 'off-token' ? -1 : 1));
}

function checkedCounts(measured) {
  const [, audit] = measured[measured.length - 1];
  const parts = Object.entries(audit.conformance.perProperty).map(([p, c]) => `${p} ${c.matching}/${c.checked} on token`);
  return `At ${audit.width}px: ${parts.join(', ')} (${audit.conformance.elementsScanned} elements checked).`;
}

function closest(nearest) {
  if (!nearest) return '—';
  const name = nearest.names.join(' / ');
  return nearest.value ? `${name} \`${nearest.value}\` (${nearest.gap})` : `${name} (${nearest.gap})`;
}

function layoutSection({ audits }) {
  const lines = ['### 2. Breakpoints', 'Sideways scrolling, text cut off or spilling out of its box, and chart labels past the chart edge, at each width.'];
  Object.entries(audits).forEach(([width, audit]) => {
    if (!audit) return lines.push(`- ${width}px: ${notMeasured('no layout results were saved for this width')}`);
    const { horizontalScroll: scroll, cutAtScreenEdge, clippedText, spillingText, chartLabels } = audit.layout;
    lines.push('', `**${width}px** (${audit.mode === 'frame' ? 'exact-width frame' : 'real window'}, page measured ${audit.layout.viewportWidth}px wide)`);
    lines.push(scroll.present ? `- Page scrolls sideways by ${scroll.overflowPx}px. Caused by: ${scroll.causes.shown.map((c) => `\`${c.selector}\` (${c.cause})`).join('; ')}` : '- No sideways scrolling.');
    if (cutAtScreenEdge) {
      lines.push(...listFindings('Content cut off at the screen edge (a wrapper hides the overflow, so the page cannot scroll to it)', cutAtScreenEdge, (f) => `\`${f.selector}\` is ${f.widthPx}px wide, ${f.cutOffPx}px cut off by \`${f.hiddenBy}\` — ${f.cause}`));
    }
    lines.push(...listFindings('Text cut off', clippedText, (f) => `\`${f.selector}\` ${f.kind}, ${f.hiddenPx.horizontal}px hidden across, ${f.hiddenPx.vertical}px down — ${f.cause}${quote(f.text)}`));
    lines.push(...listFindings('Text spilling out of its box', spillingText, (f) => `\`${f.selector}\` spills ${f.spillPx.right}px right, ${f.spillPx.bottom}px down — ${f.cause}${quote(f.text)}`));
    lines.push(...listFindings('Chart labels cut off', chartLabels, (f) => `\`${f.selector}\` in \`${f.chart}\`, cut off by ${Object.entries(f.cutOffPx).map(([side, px]) => `${px}px on the ${side}`).join(', ')}${quote(f.text)}`));
  });
  return lines.join('\n');
}

function listFindings(title, list, describe) {
  if (list.total === 0) return [`- ${title}: none.`];
  const more = list.total > list.shown.length ? ` (showing ${list.shown.length} of ${list.total})` : '';
  return [`- ${title}: ${list.total}${more}`, ...list.shown.map((f) => `  - ${describe(f)}`)];
}

function quote(text) {
  return text ? ` — "${text}"` : '';
}

function visualSection({ visual, config }) {
  const lines = ['### 3. Screenshot baselines', `Pixel comparison with the last approved screenshot. A screen fails when more than ${config.diffThreshold * 100}% of its pixels changed.`];
  if (!visual) return [...lines, `- ${notMeasured('the comparison page was not run for this run')}`].join('\n');
  lines.push('', '| Screen | Result | Pixels changed | Diff image / reason |', '|---|---|---|---|');
  visual.results.forEach((r) => {
    const status = r.status === 'NOT_MEASURED' ? '**NOT measured**' : r.status === 'NO_BASELINE' ? 'No baseline yet' : r.status;
    const change = r.changedPercent === undefined ? '—' : `${r.changedPercent}%`;
    lines.push(`| ${r.key} | ${status} | ${change} | ${r.diffImage || r.reason} |`);
  });
  const captured = new Set(visual.results.map((r) => r.key));
  config.widths.filter((w) => !captured.has(`${config.page}-${w}`))
    .forEach((w) => lines.push(`| ${config.page}-${w} | **NOT measured** | — | no screenshot was registered for this width |`));
  return lines.join('\n');
}

function accessibilitySection({ axe }) {
  const lines = ['### 4. Accessibility', 'axe-core checks, plus the measured colour contrast of every text element axe could measure.'];
  Object.entries(axe).forEach(([width, result]) => {
    if (!result) return lines.push(`- ${width}px: ${notMeasured('no accessibility results were saved for this width')}`);
    if (result.status !== 'MEASURED') return lines.push(`- ${width}px: ${notMeasured(result.reason)}`);
    const { contrast } = result;
    const version = /^\d+\.\d+\.\d+$/.test(result.axeVersion || '') ? ` ${result.axeVersion}` : '';
    lines.push('', `**${width}px** (axe-core${version})`);
    lines.push(result.violations.length ? '- Rule failures:' : '- No rule failures.');
    result.violations.forEach((v) => lines.push(`  - ${v.id} (${v.impact}, ${v.count}×): ${v.help} — e.g. ${v.samples.map((s) => `\`${s}\``).join(', ')}`));
    lines.push(`- Contrast: ${contrast.textElementsMeasured} text elements measured, ${contrast.failing.total} below the required ratio.`);
    contrast.failing.shown.forEach((c) => lines.push(`  - \`${c.selector}\` ${c.ratio}:1 (needs ${c.required}) — ${c.text} on ${c.background}`));
    if (contrast.notMeasured.total) {
      lines.push(`- Contrast **NOT measured** for ${plural(contrast.notMeasured.total, 'element')}:`);
      contrast.notMeasured.shown.forEach((c) => lines.push(`  - \`${c.selector}\` — ${plainContrastReason(c.reason)}`));
    }
    if (result.needsHumanReview.length) lines.push(`- Needs a person to check: ${result.needsHumanReview.map((r) => `${r.id} (${r.count})`).join(', ')}`);
  });
  return lines.join('\n');
}

// axe reports why it could not measure contrast as short internal codes.
const CONTRAST_REASONS = {
  bgImage: 'text sits on a background image',
  bgGradient: 'text sits on a gradient',
  imgNode: 'text sits on or inside an image or graphic',
  bgOverlap: 'another element overlaps the text',
  elmPartiallyObscured: 'the element is partly covered or scrolled out of view',
  elmPartiallyObscuring: 'the element partly covers other content',
  outsideViewport: 'the text is outside the visible area',
  pseudoContent: 'the background comes from a ::before or ::after element',
  fgAlpha: 'the text colour is partly transparent',
  nonBmp: 'the text is made of icon or symbol characters',
  shortTextContent: 'the text is too short to judge (one or two characters)',
  equalRatio: 'text and background are the same colour',
};

function plainContrastReason(code) {
  return CONTRAST_REASONS[code] || code;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function judgementSection({ judgement }) {
  const lines = ['### 5. Judgement pass against DESIGN.md', 'An AI reviewer looked at the screenshots and compared them with what DESIGN.md asks for. This is opinion, not measurement; treat each point as a prompt for a person to look.'];
  lines.push('', judgement || notMeasured('the judgement pass was not run (no judgement.md in the run folder)'));
  return lines.join('\n');
}

function notCheckedSection({ config }) {
  return [
    '## What this run does not check',
    '- Hover, focus, open menus and other interactive states, unless they were set up before a capture.',
    '- Anything below the first screen at each width, unless extra scroll positions were captured.',
    '- Line height, letter spacing, shadows, border widths and motion.',
    '- Which component a token belongs to: a value counts as on-token if it matches any token of its kind.',
    '- Touch input and device pixel ratio (frame mode changes width only).',
    config.includeText ? '- Page text was included in findings for this run.' : '- Page text is left out of findings to keep personal data out of the report.',
  ].join('\n');
}
