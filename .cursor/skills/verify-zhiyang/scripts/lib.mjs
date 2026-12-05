import { spawn } from 'node:child_process';
import { accessSync, constants, openSync, readdirSync, readFileSync } from 'node:fs';
import { access, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
export const repoRoot = resolve(here, '../../../..');
export const skillRoot = resolve(repoRoot, '.cursor/skills/verify-zhiyang');
export const pointerPath = resolve(skillRoot, 'current-run.json');

export const CORE_MEAL_TEXT = '中午一碗米饭和一个鸡蛋';

export const blankKeys = {
  HOST: '127.0.0.1',
  INVITE_CODES: '',
  INVITE_SECRET: '',
  DASHSCOPE_API_KEY: '',
  DASHSCOPE_BASE_URL: '',
  DASHSCOPE_VISION_MODEL: '',
  DASHSCOPE_TEXT_MODEL: '',
  DASHSCOPE_ENABLE_THINKING: '',
  BOOHEE_API_KEY: '',
  BOOHEE_BASE_URL: '',
};

export function runtimeEnv(port, runDir) {
  return {
    ...process.env,
    ...blankKeys,
    PORT: String(port),
    ZHIYANG_VERIFY_RUN: runDir,
  };
}

export async function readState() {
  const pointer = JSON.parse(await readFile(pointerPath, 'utf8'));
  const state = JSON.parse(await readFile(resolve(pointer.runDir, 'state.json'), 'utf8'));
  if (state.runDir !== pointer.runDir) throw new Error('current-run.json does not match state.json');
  return state;
}

export async function writeState(state) {
  await mkdir(state.runDir, { recursive: true });
  await mkdir(state.evidenceDir, { recursive: true });
  const json = JSON.stringify(state, null, 2) + '\n';
  await writeFile(resolve(state.runDir, 'state.json'), json);
  await writeFile(pointerPath, JSON.stringify({ runDir: state.runDir }, null, 2) + '\n');
}

export function processText(pid, file) {
  try { return readFileSync(`/proc/${pid}/${file}`); }
  catch { return null; }
}

export function processOwnedByRun(pid, runDir) {
  if (!pid || Number(pid) === process.pid) return false;
  const cmd = processText(pid, 'cmdline');
  const env = processText(pid, 'environ');
  if (!cmd && !env) return false;
  const blob = `${cmd ? cmd.toString('utf8') : ''}\n${env ? env.toString('utf8') : ''}`;
  return blob.includes(runDir);
}

export function pidsWithCmdline(fragment) {
  const pids = [];
  let entries = [];
  try { entries = readdirSync('/proc'); }
  catch { return pids; }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const id = Number(entry);
    if (id === process.pid) continue;
    const cmd = processText(id, 'cmdline');
    if (cmd && cmd.includes(fragment)) pids.push(id);
  }
  return pids;
}

export function browserPidForDataDir(dataDir) {
  const matches = pidsWithCmdline(dataDir);
  return matches.find(pid => {
    const raw = processText(pid, 'cmdline');
    if (!raw) return false;
    const cmd = raw.toString('utf8');
    return cmd.includes('user-data-dir') && !cmd.includes('--type=');
  }) || matches[0] || null;
}

export function signalOwned(pid, runDir, signal) {
  const id = Number(pid);
  if (!id || id === process.pid) return 'skipped';
  if (!processText(id, 'cmdline') && !processText(id, 'environ')) return 'already-exited';
  if (!processOwnedByRun(id, runDir)) return 'refused-not-this-run';
  try {
    process.kill(-id, signal);
    return 'signaled-group';
  } catch {
    try {
      process.kill(id, signal);
      return 'signaled';
    } catch {
      return 'already-exited';
    }
  }
}

export async function stopOwned(pid, runDir) {
  const first = signalOwned(pid, runDir, 'SIGTERM');
  if (first === 'already-exited' || first === 'refused-not-this-run' || first === 'skipped') return first;
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (!processText(pid, 'cmdline') && !processText(pid, 'environ')) return 'exited';
    await new Promise(resolveSleep => setTimeout(resolveSleep, 100));
  }
  signalOwned(pid, runDir, 'SIGKILL');
  return 'killed';
}

export function chromePath() {
  const candidates = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try { accessSync(candidate, constants.X_OK); return candidate; }
    catch { /* try the next browser */ }
  }
  return '';
}

export async function freePort(start = 8765) {
  const { createServer } = await import('node:net');
  const attempt = port => new Promise((resolvePort, reject) => {
    if (port > start + 40) { reject(new Error(`no free port from ${start}`)); return; }
    const server = createServer();
    server.once('error', () => { server.close(); resolvePort(attempt(port + 1)); });
    server.listen(port, '127.0.0.1', () => {
      const { port: chosen } = server.address();
      server.close(() => resolvePort(chosen));
    });
  });
  return attempt(start);
}

export async function newestMtime(dir) {
  let max = 0;
  async function walk(path) {
    let entries = [];
    try { entries = await readdir(path, { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'runs') continue;
      const full = join(path, entry.name);
      if (entry.isDirectory()) await walk(full);
      else {
        const info = await stat(full);
        if (info.mtimeMs > max) max = info.mtimeMs;
      }
    }
  }
  await walk(dir);
  return max;
}

export async function ensureBuild() {
  const appJs = resolve(repoRoot, 'dist/client/app.js');
  const serverJs = resolve(repoRoot, 'dist/server/index.js');
  const html = resolve(repoRoot, 'dist/client/index.html');
  let built = 0;
  try {
    built = Math.min((await stat(appJs)).mtimeMs, (await stat(serverJs)).mtimeMs, (await stat(html)).mtimeMs);
  } catch { built = 0; }
  const source = Math.max(
    await newestMtime(resolve(repoRoot, 'src')),
    await newestMtime(resolve(repoRoot, 'public')),
    await newestMtime(resolve(repoRoot, 'data/nutrition')),
    await newestMtime(resolve(repoRoot, 'scripts')),
  );
  if (built && built >= source) return 'dist-current';
  const code = await new Promise((resolveCode, reject) => {
    const child = spawn(process.execPath, ['scripts/build.mjs'], { cwd: repoRoot, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', resolveCode);
  });
  if (code !== 0) throw new Error(`npm run build equivalent failed with exit ${code}`);
  return 'rebuilt';
}

export function openLog(path) {
  return openSync(path, 'a');
}

export async function exists(path) {
  try { await access(path); return true; }
  catch { return false; }
}

export async function fetchJson(url) {
  const response = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' });
  const text = await response.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  return { status: response.status, body, text };
}
