// Public surface, exposed as window.__dqe. Every call returns plain JSON the
// agent can save. On local dev sites results are also posted to the
// design-qe server, which writes them into the run folder.

async function audit() {
  const { win, doc, width, mode } = currentTarget();
  const result = {
    width,
    mode,
    url: win.location.href,
    measuredAt: new Date().toISOString(),
    conformance: checkTokens(doc, win),
    layout: checkLayout(doc, win),
  };
  return withSaveStatus(result, `audit-${width}`);
}

async function accessibility() {
  const result = await runAxe();
  return withSaveStatus(result, `axe-${state.target ? state.target.width : 'unknown'}`);
}

// When the server saved the full result, only a short summary comes back, so
// large pages do not flood the agent's context. Otherwise the full result
// comes back for the agent to write to disk itself.
async function withSaveStatus(result, fileStem) {
  const saved = await postToServer(fileStem, result);
  if (saved.ok) return { savedTo: saved.path, summary: summarise(result) };
  return { savedTo: null, saveNote: `not saved by the page (${saved.reason}); write this JSON to the run folder as ${fileStem}.json`, ...result };
}

function summarise(result) {
  if (result.conformance) {
    return {
      width: result.width,
      offSystemValues: result.conformance.findings.length,
      topOffSystem: result.conformance.findings.slice(0, 5).map((f) => `${f.property} ${f.value} x${f.count} (${f.status})`),
      kindsNotMeasured: result.conformance.notMeasured.map((n) => n.property),
      sidewaysScrollPx: result.layout.horizontalScroll.overflowPx,
      cutAtScreenEdge: result.layout.cutAtScreenEdge.total,
      clippedText: result.layout.clippedText.total,
      spillingText: result.layout.spillingText.total,
      clippedChartLabels: result.layout.chartLabels.total,
    };
  }
  if (result.status !== 'MEASURED') return result;
  return {
    width: result.width,
    violations: result.violations.map((v) => `${v.id} x${v.count} (${v.impact})`),
    contrastFailing: result.contrast.failing.total,
    contrastNotMeasured: result.contrast.notMeasured.total,
    textElementsMeasured: result.contrast.textElementsMeasured,
  };
}

async function postToServer(fileStem, body) {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) {
    return state.receiver ? sendViaReceiver(fileStem, body) : { ok: false, reason: 'public page and no receiver connected (call __dqe.connect() and click its button once)' };
  }
  try {
    const response = await fetch(`${CONFIG.serverUrl}/api/results?file=${encodeURIComponent(fileStem)}`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify(body),
    });
    if (!response.ok) return { ok: false, reason: `server answered ${response.status}` };
    return { ok: true, path: (await response.json()).path };
  } catch (error) {
    return { ok: false, reason: `design-qe server not reachable at ${CONFIG.serverUrl}` };
  }
}

// A public page cannot send results to this machine without a browser
// permission prompt, and browsers only open a new tab after a real click.
// connect() shows a button; the agent clicks it once per run, which opens the
// local receiver tab. Results then travel tab to tab with postMessage.
function connect() {
  const button = document.createElement('button');
  button.textContent = 'Connect design-qe';
  button.style.cssText = 'position:fixed;left:16px;top:16px;z-index:2147483647;padding:12px 20px;font:600 16px system-ui,sans-serif;background:#111;color:#fff;border:0;border-radius:6px;';
  button.onclick = () => {
    state.receiverReady = waitForMessage((data) => data.type === 'dqe-receiver-ready', 10000);
    state.receiver = window.open(`${CONFIG.serverUrl}/receive`, 'dqe-receiver');
    button.remove();
  };
  document.body.appendChild(button);
  const box = button.getBoundingClientRect();
  return { clickAtCssPx: [Math.round(box.left + box.width / 2), Math.round(box.top + box.height / 2)], note: 'take a screenshot, click the "Connect design-qe" button once, then continue' };
}

async function sendViaReceiver(fileStem, body) {
  if (!(await state.receiverReady)) return { ok: false, reason: 'receiver tab did not open or did not answer' };
  const reply = waitForMessage((data) => data.file === fileStem, 10000);
  state.receiver.postMessage({ type: 'dqe-result', file: fileStem, body: JSON.stringify(body) }, CONFIG.serverUrl);
  const answer = await reply;
  return answer && answer.type === 'dqe-saved' ? { ok: true, path: answer.path } : { ok: false, reason: answer ? answer.reason : 'receiver did not confirm' };
}

function waitForMessage(matches, timeoutMs) {
  return new Promise((resolve) => {
    const listener = (event) => {
      if (event.origin !== new URL(CONFIG.serverUrl).origin || !event.data || !matches(event.data)) return;
      window.removeEventListener('message', listener);
      resolve(event.data);
    };
    window.addEventListener('message', listener);
    setTimeout(() => { window.removeEventListener('message', listener); resolve(null); }, timeoutMs);
  });
}

window.__dqe = {
  info: () => ({ run: CONFIG.runId, widths: CONFIG.widths, designValueCounts: Object.fromEntries(Object.entries(TOKENS).map(([k, v]) => [k, v.length])) }),
  openFrame,
  useWindow,
  audit,
  accessibility,
  connect,
  close: closeFrame,
};
