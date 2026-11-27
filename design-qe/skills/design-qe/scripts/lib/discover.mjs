// Finds a project's design sources and dev-server address on its own, so a
// run can start with no arguments. Anything given on the command line wins.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DESIGN_MD_PLACES = ['DESIGN.md', 'docs/DESIGN.md', 'design/DESIGN.md'];
const TOKEN_JSON_PLACES = ['tokens.json', 'design-tokens.json', 'design/tokens.json', 'src/tokens.json'];
const TOKEN_JSON_FOLDERS = ['tokens', 'design-tokens'];
const CSS_PLACES = [
  'app/globals.css', 'src/app/globals.css', 'styles/globals.css', 'src/styles/globals.css',
  'src/index.css', 'src/styles/tokens.css', 'styles/tokens.css', 'tokens.css',
];
const DEFAULT_PORTS = [
  { pattern: /\bnext\b/, port: 3000 },
  { pattern: /\bvite\b/, port: 5173 },
  { pattern: /\bastro\b/, port: 4321 },
  { pattern: /\bnuxt\b/, port: 3000 },
  { pattern: /\bremix\b/, port: 3000 },
  { pattern: /\bsvelte-kit\b/, port: 5173 },
];

export function discoverDesignSources(root) {
  const designMd = DESIGN_MD_PLACES.map((p) => join(root, p)).find(existsSync) || null;
  const tokenFiles = [
    ...TOKEN_JSON_PLACES.map((p) => join(root, p)).filter(existsSync),
    ...TOKEN_JSON_FOLDERS.flatMap((folder) => jsonFilesIn(join(root, folder))),
    ...CSS_PLACES.map((p) => join(root, p)).filter((p) => existsSync(p) && hasCustomProperties(p)),
  ];
  return { designMd, tokenFiles };
}

function jsonFilesIn(folder) {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((f) => f.endsWith('.json')).map((f) => join(folder, f));
}

function hasCustomProperties(path) {
  return /:root\s*\{[^}]*--[\w-]+\s*:/.test(readFileSync(path, 'utf8'));
}

// Reads the dev script in package.json for an explicit port, then falls back
// to the framework's usual port. Returns null when it cannot tell.
export function discoverDevServer(root) {
  const packageJson = join(root, 'package.json');
  if (!existsSync(packageJson)) return null;
  const scripts = JSON.parse(readFileSync(packageJson, 'utf8')).scripts || {};
  const dev = scripts.dev || scripts.start || '';
  const explicit = dev.match(/(?:-p|--port)[\s=](\d{2,5})/);
  const fallback = DEFAULT_PORTS.find(({ pattern }) => pattern.test(dev));
  const port = explicit ? Number(explicit[1]) : fallback ? fallback.port : null;
  return port ? { origin: `http://localhost:${port}`, devScript: dev } : null;
}

export async function isReachable(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return response.status < 500;
  } catch {
    return false;
  }
}

// "/pricing" -> "pricing", "/" -> "home"; used as the page name in file names.
export function pageNameFor(url) {
  const path = new URL(url).pathname.replace(/^\/+|\/+$/g, '');
  return (path || 'home').replace(/[^\w.-]+/g, '-');
}
