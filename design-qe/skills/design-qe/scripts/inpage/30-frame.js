// Width control. The page is reloaded inside a frame of the exact width being
// tested, laid over the real page on a grey backdrop. The page's media
// queries respond to the frame width the same way they respond to a phone
// screen, so 375px works even though browser windows cannot be made that
// narrow. Not emulated: touch input, device pixel ratio, mobile browser UI.
//
// If the site refuses to be framed, useWindow() tests the real window at
// whatever width it currently has.

const state = { target: null, overlay: null, receiver: null, receiverReady: null };

async function openFrame(width) {
  closeFrame();
  if (width > window.innerWidth - 20) {
    return { ok: false, reason: `the browser window is ${window.innerWidth}px wide; make it at least ${width + 40}px wide, wait a second, then try again` };
  }

  const overlay = document.createElement('div');
  overlay.id = 'dqe-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#808080;margin:0;padding:0;';
  const frame = document.createElement('iframe');
  frame.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:100%;border:0;background:#fff;`;
  overlay.appendChild(frame);
  document.documentElement.appendChild(overlay);
  state.overlay = overlay;

  const loaded = await loadFrame(frame, CONFIG.frameUrl || location.href);
  if (!loaded.ok) {
    closeFrame();
    return { ok: false, reason: loaded.reason, fallback: 'call __dqe.useWindow() after resizing the window; widths under 500px cannot be tested this way' };
  }

  const win = frame.contentWindow;
  hideDesktopScrollbar(win.document);
  await settle(win);
  state.target = { win, doc: win.document, mode: 'frame', width };
  return describeTarget();
}

function loadFrame(frame, url) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, reason: `frame did not finish loading within ${CONFIG.loadTimeoutMs}ms` }), CONFIG.loadTimeoutMs);
    frame.addEventListener('load', () => {
      clearTimeout(timer);
      try {
        const href = frame.contentWindow.location.href;
        if (!href || href === 'about:blank') throw new Error('blank frame');
        resolve({ ok: true });
      } catch {
        resolve({ ok: false, reason: 'the site blocks being shown in a frame (X-Frame-Options or CSP frame-ancestors)' });
      }
    }, { once: true });
    frame.src = url;
  });
}

// Desktop scrollbars take ~15px from the frame; phones use overlay
// scrollbars that take none. Hiding it gives the page the full width.
function hideDesktopScrollbar(doc) {
  const style = doc.createElement('style');
  style.textContent = 'html{scrollbar-width:none}html::-webkit-scrollbar{display:none}';
  doc.head.appendChild(style);
}

async function useWindow() {
  closeFrame();
  await settle(window);
  state.target = { win: window, doc: document, mode: 'window', width: window.innerWidth };
  return describeTarget();
}

async function settle(win) {
  if (win.document.fonts) await win.document.fonts.ready;
  hideMaskedElements(win.document);
  await sleep(CONFIG.settleMs);
  await nextFrames(win);
}

// Clocks, avatars and live counters change between runs; hiding them (while
// keeping their space) stops them failing the screenshot comparison.
function hideMaskedElements(doc) {
  CONFIG.maskSelectors.forEach((selector) => {
    doc.querySelectorAll(selector).forEach((el) => { el.style.visibility = 'hidden'; });
  });
}

function closeFrame() {
  if (state.overlay) state.overlay.remove();
  state.overlay = null;
  state.target = null;
}

// Everything the agent needs to take and register the screenshot.
function describeTarget() {
  const { win, mode, width } = state.target;
  const viewport = { w: window.innerWidth, h: window.innerHeight };
  const crop = mode === 'frame'
    ? { x: 0, y: 0, w: width, h: win.innerHeight }
    : { x: 0, y: 0, w: viewport.w, h: viewport.h };
  return {
    ok: true,
    mode,
    width: mode === 'frame' ? width : viewport.w,
    captureArgs: `--width ${mode === 'frame' ? width : viewport.w} --viewport ${viewport.w}x${viewport.h} --crop ${crop.x},${crop.y},${crop.w},${crop.h} --mode ${mode}`,
    pointerParking: mode === 'frame'
      ? 'move the pointer into the grey area at the bottom-right corner before the screenshot'
      : 'move the pointer to the bottom-right corner before the screenshot; it will appear in the image, so keep the spot the same every run',
  };
}

function currentTarget() {
  if (!state.target) throw new Error('No width selected yet. Call __dqe.openFrame(width) or __dqe.useWindow() first.');
  return state.target;
}
