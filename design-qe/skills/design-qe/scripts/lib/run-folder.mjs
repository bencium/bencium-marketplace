// Where a run's files live:
//   <dir>/baselines/<page>-<width>.jpg + .json   approved screenshots
//   <dir>/runs/<stamp>-<page>/                     one folder per run
//       config.json  tokens.json  inject.js  manifest.json
//       captures/  diffs/  audit-<w>.json  axe-<w>.json  visual.json
//       judgement.md  report.md
//   <dir>/latest-run.txt                           points at the newest run

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const SAFE_NAME = /^[\w.-]+$/;

export function createRunFolder(dir, page) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const runDir = resolve(dir, 'runs', `${stamp}-${page}`);
  ['captures', 'diffs'].forEach((sub) => mkdirSync(join(runDir, sub), { recursive: true }));
  mkdirSync(resolve(dir, 'baselines'), { recursive: true });
  writeFileSync(resolve(dir, 'latest-run.txt'), runDir + '\n');
  return runDir;
}

export function latestRunFolder(dir) {
  const pointer = resolve(dir, 'latest-run.txt');
  if (!existsSync(pointer)) throw new Error(`No run found in ${dir}. Start one with: node dqe.mjs init --url <page>`);
  return readFileSync(pointer, 'utf8').trim();
}

export function readJson(path, fallback) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : fallback;
}

export function writeJson(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
}

export function baselinesFolder(dir) {
  return resolve(dir, 'baselines');
}
