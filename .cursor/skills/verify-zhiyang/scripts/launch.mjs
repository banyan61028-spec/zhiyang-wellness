import { spawn } from 'node:child_process';
import { closeSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ensureBuild, exists, fetchJson, freePort, openLog, readState, repoRoot, runtimeEnv, skillRoot, stopOwned, writeState } from './lib.mjs';

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
const runDir = resolve(skillRoot, 'runs', stamp);
const dataDir = resolve(runDir, 'data');
const evidenceDir = resolve(runDir, 'evidence');
const logPath = resolve(runDir, 'server.log');

async function assertEmptyDataDir() {
  await mkdir(dataDir, { recursive: true });
  const names = await readdir(dataDir);
  if (names.length) throw new Error(`data dir is not empty: ${dataDir} contains ${names.join(', ')}`);
}

async function retirePrevious() {
  try {
    const previous = await readState();
    if (!previous?.serverPid) return;
    const result = await stopOwned(previous.serverPid, previous.runDir);
    if (result === 'signaled-group' || result === 'signaled' || result === 'killed' || result === 'exited') {
      console.log(`Stopped previous verify server pid ${previous.serverPid} (${result}). Evidence in ${previous.evidenceDir} was left in place.`);
    }
  } catch { /* first launch has no pointer */ }
}

async function waitUntilReady(baseUrl, child) {
  const deadline = Date.now() + 20000;
  let last = 'no response yet';
  while (Date.now() < deadline) {
    if (child.exitCode != null) throw new Error(`preview process exited ${child.exitCode} before it was ready`);
    try {
      const health = await fetchJson(`${baseUrl}/api/invite/status`);
      if (health.status === 200 && health.body?.unlocked === true) return health.body;
      last = `invite status ${health.status} ${health.text.slice(0, 180)}`;
    } catch (error) {
      last = error.message;
    }
    await new Promise(resolveSleep => setTimeout(resolveSleep, 200));
  }
  throw new Error(`preview did not become ready: ${last}`);
}

let child = null;
try {
  await retirePrevious();
  const built = await ensureBuild();
  await assertEmptyDataDir();
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(resolve(evidenceDir, '.keep'), 'Evidence for this run. Cleanup must not delete this directory.\n');
  const port = await freePort(Number(process.env.ZHIYANG_VERIFY_PORT) || 8765);
  const baseUrl = `http://127.0.0.1:${port}`;
  const logFd = openLog(logPath);
  child = spawn(process.execPath, ['scripts/dev.mjs'], {
    cwd: repoRoot,
    env: runtimeEnv(port, runDir),
    detached: true,
    stdio: ['ignore', logFd, logFd],
  });
  child.unref();
  closeSync(logFd);
  const state = {
    id: stamp,
    runDir,
    dataDir,
    evidenceDir,
    logPath,
    port,
    baseUrl,
    serverPid: child.pid,
    browserPid: null,
    startedAt: new Date().toISOString(),
    dataDirEmptyAtLaunch: true,
    build: built,
    invite: 'disabled',
    model: 'local-stub',
    boohee: 'unset',
  };
  await writeState(state);
  const invite = await waitUntilReady(baseUrl, child);
  const page = await fetch(`${baseUrl}/`);
  const html = await page.text();
  if (!page.ok || !html.includes('<title>知养</title>')) throw new Error('preview home page did not contain the 知养 shell');
  console.log(`VERIFY_RUN=${runDir}`);
  console.log(`VERIFY_DATA=${dataDir}`);
  console.log(`VERIFY_URL=${baseUrl}`);
  console.log(`VERIFY_EVIDENCE=${evidenceDir}`);
  console.log(`VERIFY_PID=${child.pid}`);
  console.log(`Launch ready. Empty browser data dir, invite ${JSON.stringify(invite)}, build ${built}.`);
} catch (error) {
  if (child?.pid) {
    try { process.kill(-child.pid, 'SIGTERM'); } catch { try { process.kill(child.pid, 'SIGTERM'); } catch { /* already gone */ } }
  }
  console.error(error.message || error);
  process.exit(1);
}
