#!/usr/bin/env node
// design-qe command line. The agent drives the browser; this script prepares
// the run, receives files, and writes the report.
//
//   init     read tokens, create the run folder and the in-page script
//   serve    start the local server (comparison page, result saving)
//   capture  register a screenshot (or a failed capture) for one width
//   approve  promote captures to approved baselines
//   report   write report.md from everything in the run folder

import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildTokenSet } from './lib/tokens.mjs';
import { buildInjectScript } from './lib/bundle.mjs';
import { startServer } from './lib/server.mjs';
import { writeReport } from './lib/report.mjs';
import { discoverDesignSources, discoverDevServer, isReachable, pageNameFor } from './lib/discover.mjs';
import {
  SAFE_NAME, baselinesFolder, createRunFolder, latestRunFolder, readJson, writeJson,
} from './lib/run-folder.mjs';

const OPTIONS = {
  dir: { type: 'string', default: '.design-qe' },
  run: { type: 'string' },
  url: { type: 'string' },
  path: { type: 'string', default: '/' },
  page: { type: 'string' },
  design: { type: 'string' },
  tokens: { type: 'string' },
  widths: { type: 'string', default: '375,768,1280' },
  threshold: { type: 'string', default: '0.001' },
  mask: { type: 'string', default: '' },
  'include-text': { type: 'boolean', default: false },
  browser: { type: 'string', default: 'not recorded' },
  port: { type: 'string', default: '8787' },
  width: { type: 'string' },
  file: { type: 'string' },
  viewport: { type: 'string' },
  crop: { type: 'string' },
  mode: { type: 'string', default: 'frame' },
  failed: { type: 'string' },
  key: { type: 'string' },
  all: { type: 'boolean', default: false },
};

const COMMANDS = { init, serve, capture, approve, report };

const { positionals, values: args } = parseArgs({ options: OPTIONS, allowPositionals: true });
const command = COMMANDS[positionals[0]];
if (!command) {
  console.error(`Usage: node dqe.mjs <${Object.keys(COMMANDS).join('|')}> [options]. See SKILL.md.`);
  process.exit(1);
}
command();

// With no arguments, init finds DESIGN.md, token files and the dev server
// itself; command-line options override what it finds.
async function init() {
  const sources = chooseDesignSources();
  const url = await chooseUrl();
  const page = args.page || pageNameFor(url);
  if (!SAFE_NAME.test(page)) fail('--page may only use letters, numbers, dot, dash and underscore');

  const tokens = buildTokenSet(sources);
  const runDir = createRunFolder(args.dir, page);
  const config = {
    runId: basename(runDir),
    page,
    url,
    widths: args.widths.split(',').map(Number),
    designMd: sources.designMd,
    tokenFiles: sources.tokenFiles,
    serverUrl: `http://localhost:${args.port}`,
    diffThreshold: Number(args.threshold),
    maskSelectors: args.mask ? args.mask.split(',').map((s) => s.trim()) : [],
    includeText: args['include-text'],
    browser: args.browser,
    createdAt: new Date().toISOString(),
  };
  writeJson(join(runDir, 'config.json'), config);
  writeJson(join(runDir, 'tokens.json'), tokens);
  writeJson(join(runDir, 'manifest.json'), { captures: [] });
  const script = buildInjectScript(config, tokens);
  writeFileSync(join(runDir, 'inject.js'), script);

  console.log(`Page: ${url}`);
  console.log(`Design sources: ${[sources.designMd, ...sources.tokenFiles].filter(Boolean).map((f) => relative(process.cwd(), f)).join(', ')}`);
  console.log(`Run folder: ${runDir}`);
  tokens.log.forEach((line) => console.log(`  ${line}`));
  console.log(`In-page script: ${join(runDir, 'inject.js')} (${Math.round(script.length / 1024)} KB)`);
  console.log('Next: start the server with "node dqe.mjs serve" and follow SKILL.md step 3.');
}

function chooseDesignSources() {
  if (args.design || args.tokens) {
    return {
      designMd: args.design ? resolve(args.design) : null,
      tokenFiles: args.tokens ? args.tokens.split(',').map((f) => resolve(f.trim())) : [],
    };
  }
  const found = discoverDesignSources(process.cwd());
  if (!found.designMd && found.tokenFiles.length === 0) {
    fail('No DESIGN.md, token JSON or CSS variables found in this project. Pass --design <file> or --tokens <file,...>.');
  }
  return found;
}

async function chooseUrl() {
  if (args.url) return args.url;
  const server = discoverDevServer(process.cwd());
  if (!server) fail('Could not tell which address the dev server uses. Pass --url <page address>.');
  const url = new URL(args.path, server.origin).href;
  if (!(await isReachable(url))) {
    fail(`Nothing answers at ${url}. Start the dev server ("${server.devScript}") and run init again, or pass --url.`);
  }
  return url;
}

function serve() {
  latestRunFolder(args.dir);
  startServer({ dir: resolve(args.dir), port: Number(args.port) });
}

function capture() {
  const runDir = chosenRun();
  const config = readJson(join(runDir, 'config.json'));
  if (!args.width) fail('capture needs --width');
  const key = `${config.page}-${args.width}`;
  const manifest = readJson(join(runDir, 'manifest.json'), { captures: [] });
  const entry = args.failed
    ? { key, failed: args.failed }
    : registerScreenshot(runDir, key);
  manifest.captures = [...manifest.captures.filter((c) => c.key !== key), entry];
  writeJson(join(runDir, 'manifest.json'), manifest);
  console.log(args.failed ? `Recorded failed capture for ${key}: ${args.failed}` : `Captured ${key} -> captures/${entry.file}`);
}

function registerScreenshot(runDir, key) {
  if (!args.file || !existsSync(args.file)) fail(`screenshot file not found: ${args.file}. If the capture failed, rerun with --failed "<reason>".`);
  if (!args.viewport || !args.crop) fail('capture needs --viewport WxH and --crop x,y,w,h (both come from __dqe.openFrame)');
  const [w, h] = args.viewport.split('x').map(Number);
  const [x, y, cw, ch] = args.crop.split(',').map(Number);
  const file = `${key}${extname(args.file).toLowerCase() || '.png'}`;
  copyFileSync(args.file, join(runDir, 'captures', file));
  return { key, file, viewport: { w, h }, crop: { x, y, w: cw, h: ch }, mode: args.mode, capturedAt: new Date().toISOString() };
}

function approve() {
  const runDir = chosenRun();
  const manifest = readJson(join(runDir, 'manifest.json'), { captures: [] });
  const chosen = manifest.captures.filter((c) => !c.failed && (args.all || c.key === args.key));
  if (chosen.length === 0) fail('nothing to approve; pass --key <page-width> or --all');
  chosen.forEach((c) => {
    copyFileSync(join(runDir, 'captures', c.file), join(baselinesFolder(args.dir), c.file));
    writeJson(join(baselinesFolder(args.dir), `${c.key}.json`), { ...c, approvedAt: new Date().toISOString(), fromRun: basename(runDir) });
    console.log(`Approved ${c.key} as the new baseline`);
  });
}

function report() {
  const runDir = chosenRun();
  const path = writeReport(runDir);
  console.log(`Report: ${path}`);
}

// --run <folder> picks an older run; otherwise the newest run is used.
function chosenRun() {
  if (!args.run) return latestRunFolder(args.dir);
  const runDir = resolve(args.run);
  if (!existsSync(join(runDir, 'config.json'))) fail(`not a design-qe run folder: ${runDir}`);
  return runDir;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
