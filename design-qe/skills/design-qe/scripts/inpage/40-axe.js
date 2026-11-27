// Check 4 — accessibility with axe-core, plus the measured colour contrast of
// every text element axe could measure. axe is loaded into the page from the
// local design-qe server (for local dev sites) or from the jsDelivr CDN with
// an integrity hash (for public sites). If the page's security policy blocks
// both, the check is reported as NOT_MEASURED with the reason.

async function runAxe() {
  const { win, doc } = currentTarget();
  const load = await ensureAxe(win, doc);
  if (!load.ok) return { status: 'NOT_MEASURED', reason: load.reason };

  const results = await win.axe.run(doc, { resultTypes: ['violations', 'incomplete'] });
  const contrast = await measureContrast(win, doc);
  return {
    status: 'MEASURED',
    axeVersion: win.axe.version,
    loadedFrom: load.source,
    width: state.target.width,
    violations: results.violations.map(summariseRule),
    needsHumanReview: results.incomplete
      .filter((rule) => rule.id !== 'color-contrast')
      .map((rule) => ({ id: rule.id, help: rule.help, count: rule.nodes.length })),
    contrast,
  };
}

// resultTypes trims passing nodes, so contrast runs separately with full
// detail: it needs the measured ratio of passing text too.
async function measureContrast(win, doc) {
  const results = await win.axe.run(doc, { runOnly: ['color-contrast'] });
  const entries = (list, verdict) => list.flatMap((rule) => rule.nodes.map((node) => contrastEntry(node, verdict)));
  const all = [
    ...entries(results.violations, 'fails'),
    ...entries(results.passes, 'passes'),
    ...entries(results.incomplete, 'NOT measured'),
  ];
  const measured = all.filter((e) => e.verdict !== 'NOT measured').sort((a, b) => a.ratio - b.ratio);
  const failing = measured.filter((e) => e.verdict === 'fails');
  const notMeasured = all.filter((e) => e.verdict === 'NOT measured');
  return {
    textElementsMeasured: measured.length,
    failing: { total: failing.length, shown: failing.slice(0, CONFIG.maxFindingsPerList) },
    lowestPassing: measured.filter((e) => e.verdict === 'passes').slice(0, 5),
    notMeasured: { total: notMeasured.length, shown: notMeasured.slice(0, CONFIG.maxFindingsPerList) },
  };
}

function contrastEntry(node, verdict) {
  const check = [...node.any, ...node.all, ...node.none].find((c) => c.data && (c.data.contrastRatio !== undefined || c.data.messageKey)) || {};
  const data = check.data || {};
  return {
    selector: [].concat(node.target).join(' '),
    verdict,
    ratio: data.contrastRatio ? Math.round(data.contrastRatio * 100) / 100 : null,
    required: data.expectedContrastRatio || null,
    text: data.fgColor,
    background: data.bgColor,
    fontSize: data.fontSize,
    reason: verdict === 'NOT measured' ? (data.messageKey || check.message || 'axe could not work out the background') : undefined,
  };
}

function summariseRule(rule) {
  return {
    id: rule.id,
    impact: rule.impact,
    help: rule.help,
    helpUrl: rule.helpUrl,
    count: rule.nodes.length,
    samples: rule.nodes.slice(0, CONFIG.samplesPerFinding).map((node) => [].concat(node.target).join(' ')),
  };
}

async function ensureAxe(win, doc) {
  if (win.axe) return { ok: true, source: 'already on page' };
  const failures = [];
  for (const source of axeSources(win)) {
    const loaded = await loadScript(doc, source);
    if (loaded.ok && win.axe) return { ok: true, source: source.url };
    failures.push(`${source.url}: ${loaded.reason || 'loaded but axe did not start'}`);
  }
  return { ok: false, reason: `axe-core could not be loaded into the page. Tried ${failures.join('; ')}` };
}

// A public page asking the user's own machine for files can trigger a
// browser permission prompt, so public pages use the CDN only.
function axeSources(win) {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(win.location.hostname);
  const fromServer = { url: `${CONFIG.serverUrl}/vendor/axe.min.js` };
  const fromCdn = { url: CONFIG.axeCdnUrl, integrity: CONFIG.axeIntegrity };
  return local ? [fromServer, fromCdn] : [fromCdn];
}

function loadScript(doc, { url, integrity }) {
  return new Promise((resolve) => {
    const script = doc.createElement('script');
    script.src = url;
    if (integrity) { script.integrity = integrity; script.crossOrigin = 'anonymous'; }
    const timer = setTimeout(() => resolve({ ok: false, reason: 'timed out' }), CONFIG.loadTimeoutMs);
    script.onload = () => { clearTimeout(timer); resolve({ ok: true }); };
    script.onerror = () => { clearTimeout(timer); resolve({ ok: false, reason: 'blocked or failed (often the page security policy)' }); };
    doc.head.appendChild(script);
  });
}
