// Small local server for one run. It only listens on 127.0.0.1 and only
// writes into the current run folder, using file names it validates.
//   GET  /compare                 the screenshot comparison page
//   GET  /receive                 receives results from public pages (postMessage)
//   GET  /api/run                 the address of the page under test
//   GET  /inject.js               the in-page checks for this run (local sites)
//   GET  /api/manifest            captures + approved baselines for the run
//   GET  /files/<area>/<name>     a capture, baseline or diff image
//   GET  /vendor/<file>           pixelmatch and axe-core for the browser
//   POST /api/results?file=<stem> audit/axe JSON posted by the page
//   POST /api/diff?key=<key>      a diff PNG from the comparison page
//   POST /api/visual              comparison results

import { createServer } from 'node:http';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SAFE_NAME, baselinesFolder, latestRunFolder, readJson, writeJson } from './run-folder.mjs';

const SCRIPTS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAX_BODY_BYTES = 30 * 1024 * 1024;
const CONTENT_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json' };

// The newest run is looked up on every request, so a fresh `init` does not
// need a server restart.
export function startServer({ dir, port }) {
  const server = createServer((req, res) => {
    route(req, res, { dir, runDir: latestRunFolder(dir) }).catch((error) => send(res, 500, { error: error.message }));
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`design-qe server for the newest run in ${dir}`);
    console.log(`Comparison page: http://localhost:${port}/compare`);
  });
  return server;
}

async function route(req, res, { dir, runDir }) {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'OPTIONS') return send(res, 204, '');

  if (req.method === 'GET') {
    if (url.pathname === '/compare') return sendFile(res, join(SCRIPTS_DIR, 'compare', 'compare.html'));
    if (url.pathname === '/compare.js') return sendFile(res, join(SCRIPTS_DIR, 'compare', 'compare.js'));
    if (url.pathname === '/receive') return sendFile(res, join(SCRIPTS_DIR, 'compare', 'receive.html'));
    if (url.pathname === '/api/run') return send(res, 200, { url: readJson(join(runDir, 'config.json'), {}).url });
    if (url.pathname === '/inject.js') return sendFile(res, join(runDir, 'inject.js'));
    if (url.pathname === '/api/manifest') return send(res, 200, manifestWithBaselines(dir, runDir));
    const vendor = url.pathname.match(/^\/vendor\/(pixelmatch\.js|axe\.min\.js)$/);
    if (vendor) return sendFile(res, join(SCRIPTS_DIR, 'vendor', vendor[1]));
    const file = url.pathname.match(/^\/files\/(captures|diffs|baselines)\/([^/]+)$/);
    if (file && SAFE_NAME.test(file[2])) {
      const folder = file[1] === 'baselines' ? baselinesFolder(dir) : join(runDir, file[1]);
      return sendFile(res, join(folder, file[2]));
    }
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    if (url.pathname === '/api/results') {
      const stem = url.searchParams.get('file') || '';
      if (!/^(audit|axe)-[\w-]+$/.test(stem)) return send(res, 400, { error: 'file must look like audit-<width> or axe-<width>' });
      const path = join(runDir, `${stem}.json`);
      writeJson(path, JSON.parse(body.toString('utf8')));
      return send(res, 200, { path });
    }
    if (url.pathname === '/api/diff') {
      const key = url.searchParams.get('key') || '';
      if (!SAFE_NAME.test(key)) return send(res, 400, { error: 'bad key' });
      const path = join(runDir, 'diffs', `${key}.png`);
      writeFileSync(path, body);
      return send(res, 200, { path });
    }
    if (url.pathname === '/api/visual') {
      const path = join(runDir, 'visual.json');
      writeJson(path, JSON.parse(body.toString('utf8')));
      return send(res, 200, { path });
    }
  }
  return send(res, 404, { error: 'not found' });
}

function manifestWithBaselines(dir, runDir) {
  const manifest = readJson(join(runDir, 'manifest.json'), { captures: [] });
  const config = readJson(join(runDir, 'config.json'), {});
  const baselines = {};
  manifest.captures.forEach(({ key }) => {
    const meta = join(baselinesFolder(dir), `${key}.json`);
    if (existsSync(meta)) baselines[key] = readJson(meta);
  });
  return { threshold: config.diffThreshold, captures: manifest.captures, baselines };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendFile(res, path) {
  if (!existsSync(path)) return send(res, 404, { error: 'not found' });
  const type = CONTENT_TYPES[path.slice(path.lastIndexOf('.'))] || 'application/octet-stream';
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
  res.end(readFileSync(path));
}

function send(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
