import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pidsWithCmdline, readState, stopOwned } from './lib.mjs';

let state;
try {
  state = await readState();
} catch (error) {
  console.error(`Nothing to clean up: ${error.message}`);
  process.exit(1);
}

const evidenceDir = state.evidenceDir;
let before = [];
try { before = await readdir(evidenceDir); }
catch { before = []; }

const results = [];
const recorded = [state.browserPid, state.serverPid].filter(Boolean);
const chromePids = pidsWithCmdline(state.dataDir);
for (const pid of [...new Set([...recorded, ...chromePids])]) {
  results.push({ pid, result: await stopOwned(pid, state.runDir) });
}
if (!recorded.length && !chromePids.length) results.push({ pid: null, result: 'not-recorded' });

let after = [];
try { after = await readdir(evidenceDir); }
catch { after = []; }
const removed = before.filter(name => !after.includes(name));
if (removed.length) {
  console.error(`Cleanup removed evidence files: ${removed.join(', ')}`);
  process.exit(1);
}

console.log(`CLEANUP ${JSON.stringify(results)}`);
console.log(`EVIDENCE_DIR=${evidenceDir}`);
console.log(`EVIDENCE_REMAINS=${after.length ? 'yes' : 'no'}`);
for (const name of after.sort()) console.log(`EVIDENCE_FILE=${resolve(evidenceDir, name)}`);
if (before.length && !after.length) {
  console.error('Evidence directory is empty after cleanup.');
  process.exit(1);
}
if (!after.includes('report.json') && before.includes('report.json')) {
  console.error('report.json disappeared during cleanup.');
  process.exit(1);
}

const marker = after.includes('.keep') ? await readFile(resolve(evidenceDir, '.keep'), 'utf8') : '';
if (before.includes('.keep') && !marker.includes('Evidence')) {
  console.error('Evidence marker was damaged.');
  process.exit(1);
}
console.log('CLEANUP_OK');
