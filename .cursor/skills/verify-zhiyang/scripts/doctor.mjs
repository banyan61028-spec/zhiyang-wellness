import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fetchJson, processOwnedByRun, processText, readState } from './lib.mjs';

const checks = [];
function add(name, ok, detail) {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
}

let state;
try {
  state = await readState();
} catch (error) {
  console.error(`DOCTOR_FAIL ${error.message}`);
  process.exit(1);
}

const serverAlive = Boolean(processText(state.serverPid, 'cmdline'));
add('server-process', serverAlive && processOwnedByRun(state.serverPid, state.runDir), serverAlive ? `pid ${state.serverPid} belongs to ${state.runDir}` : `pid ${state.serverPid} is not running`);

let home = '';
try {
  const response = await fetch(state.baseUrl, { cache: 'no-store' });
  home = await response.text();
  add('home-shell', response.ok && home.includes('<title>知养</title>') && home.includes('app.js'), `HTTP ${response.status}, title present`);
} catch (error) {
  add('home-shell', false, error.message);
}

try {
  const invite = await fetchJson(`${state.baseUrl}/api/invite/status`);
  add('invite-open', invite.status === 200 && invite.body?.unlocked === true, JSON.stringify(invite.body));
} catch (error) {
  add('invite-open', false, error.message);
}

try {
  const catalog = await fetchJson(`${state.baseUrl}/api/diet/catalog`);
  const foods = catalog.body?.foods || [];
  const recipes = catalog.body?.recipes || [];
  const rice = foods.find(food => food.name === '米饭' && food.calculable === true && food.per100g?.kcal);
  const egg = foods.find(food => food.name === '鸡蛋' && food.calculable === true && food.per100g?.kcal);
  const ok = catalog.status === 200 && rice && egg && recipes.some(recipe => recipe.name && recipe.nutrition?.kcal != null);
  add('catalog', ok, `HTTP ${catalog.status}, foods ${foods.length}, recipes ${recipes.length}, rice ${rice ? 'yes' : 'no'}, egg ${egg ? 'yes' : 'no'}`);
} catch (error) {
  add('catalog', false, error.message);
}

const report = { checkedAt: new Date().toISOString(), baseUrl: state.baseUrl, checks };
await writeFile(resolve(state.evidenceDir, 'doctor.json'), JSON.stringify(report, null, 2) + '\n');
const failed = checks.filter(check => !check.ok);
if (failed.length) {
  console.error(`DOCTOR_FAIL ${failed.map(check => check.name).join(',')}`);
  process.exit(1);
}
console.log('DOCTOR_OK');
