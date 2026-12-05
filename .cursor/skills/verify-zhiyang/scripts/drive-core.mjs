import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chooseRecipes, programReason } from '../../../../src/shared/nutrition/recommend.js';
import { sumNutrition } from '../../../../src/shared/nutrition/calculate.js';
import { inferCaution, programAdvice } from '../../../../src/shared/nutrition/advice.js';
import { resolveMealItem } from '../../../../src/shared/nutrition/match.js';
import { emptyTargets } from '../../../../src/shared/nutrition/targets.js';
import { stubParseText } from '../../../../src/server/qwen.js';
import { browserPidForDataDir, chromePath, CORE_MEAL_TEXT, fetchJson, readState, skillRoot, writeState } from './lib.mjs';

const PIXEL_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function verdict(status, message) {
  const error = new Error(message);
  error.verdict = status;
  return error;
}

function expect(condition, message) {
  if (!condition) throw verdict('NOT VERIFIED', message);
}

async function loadPlaywright() {
  const entry = resolve(skillRoot, 'node_modules/playwright-core/index.mjs');
  try {
    return await import(pathToFileURL(entry).href);
  } catch {
    const install = spawnSync('npm', ['install', '--no-fund', '--no-audit'], { cwd: skillRoot, stdio: 'inherit' });
    if (install.status !== 0) throw verdict('INCONCLUSIVE', 'playwright-core could not be installed for the harness');
    return import(pathToFileURL(entry).href);
  }
}

function expectMeal(catalog) {
  const source = { foods: catalog.foods, getFood: id => catalog.foods.find(food => food.id === id) || null };
  const parsed = stubParseText(CORE_MEAL_TEXT);
  const items = parsed.map(item => resolveMealItem(item, source));
  expect(items.length === 2 && items.every(item => item.status === 'matched' && item.nutrition), `local matcher did not calculate both foods: ${JSON.stringify(items.map(item => ({ name: item.name, status: item.status, reason: item.reason })))}`);
  const totals = sumNutrition(items);
  const targets = emptyTargets();
  const caution = inferCaution([CORE_MEAL_TEXT], {});
  const [recipe] = chooseRecipes({ recipes: catalog.recipes, totals, targets, caution, excludeIds: [], limit: 1 });
  expect(recipe?.name, 'recipe library returned no next meal for this total');
  return {
    items: items.map(item => ({ name: item.name, grams: item.grams, kcal: item.nutrition.kcal, protein: item.nutrition.protein, fat: item.nutrition.fat, carb: item.nutrition.carb, foodId: item.foodId })),
    totals,
    recipe: { id: recipe.id, name: recipe.name, kcal: recipe.nutrition.kcal },
    advice: programAdvice({ totals, targets, caution }),
    reason: programReason(recipe, { totals, targets, caution }),
  };
}

async function shoot(page, dir, name, fullPage) {
  const file = resolve(dir, name);
  await page.screenshot({ path: file, fullPage });
  return file;
}

async function publish(files) {
  const dest = '/opt/cursor/artifacts/verify-zhiyang';
  try {
    await mkdir(dest, { recursive: true });
    for (const file of files) await copyFile(file, resolve(dest, file.slice(file.lastIndexOf('/') + 1)));
  } catch { /* artifact upload dir is optional outside this environment */ }
}

const state = await readState();
const screenshots = [];
const notes = [];
const pageErrors = [];
const consoleErrors = [];
const externalHosts = new Set();
const observations = {};
let recognize = null;
let status = 'INCONCLUSIVE';
let failure = '';
let context = null;
let page = null;

try {
  const catalogResponse = await fetchJson(`${state.baseUrl}/api/diet/catalog`);
  expect(catalogResponse.status === 200 && catalogResponse.body?.foods, `catalog HTTP ${catalogResponse.status}`);
  const expected = expectMeal(catalogResponse.body);
  const chrome = chromePath();
  if (!chrome) throw verdict('INCONCLUSIVE', 'No Chrome or Chromium binary was found');
  const { chromium } = await loadPlaywright();
  context = await chromium.launchPersistentContext(state.dataDir, {
    executablePath: chrome,
    headless: true,
    viewport: { width: 1280, height: 1680 },
    locale: 'zh-CN',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--lang=zh-CN'],
  });
  state.browserPid = browserPidForDataDir(state.dataDir);
  await writeState(state);
  page = context.pages()[0] || await context.newPage();
  page.on('pageerror', error => pageErrors.push(String(error)));
  page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  page.on('request', request => {
    try {
      const host = new URL(request.url()).host;
      if (host && !host.startsWith('127.0.0.1') && host !== 'localhost') externalHosts.add(host);
    } catch { /* non-http requests are not part of the diet loop */ }
  });
  page.on('response', async response => {
    if (!response.url().includes('/api/diet/recognize')) return;
    try { recognize = await response.json(); }
    catch { recognize = null; }
  });

  await page.goto(state.baseUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction(() => {
    const form = document.querySelector('#meal-form textarea[name="text"]');
    const main = document.querySelector('#main');
    return Boolean(form && main && !main.textContent.includes('正在打开饮食记录'));
  }, null, { timeout: 15000 });
  if (await page.getByRole('heading', { name: '请输入邀请码' }).count()) throw verdict('NOT VERIFIED', 'Invite gate is showing. Launch must leave INVITE_CODES empty.');
  const ack = page.locator('#first-run:not([hidden]) [data-action="ack-privacy"]');
  if (await ack.count()) await ack.click();
  screenshots.push(await shoot(page, state.evidenceDir, '01-record-empty.png', true));

  await page.locator('#meal-form textarea[name="text"]').fill(CORE_MEAL_TEXT);
  await page.locator('#meal-form button.send').click();
  await page.locator('.draft-editor h2', { hasText: '核对这一餐' }).waitFor({ timeout: 15000 });
  expect(recognize?.stub === true && recognize?.mode === 'meal_draft', `recognize response was ${JSON.stringify(recognize && { stub: recognize.stub, mode: recognize.mode, items: recognize.items?.map(item => item.name) })}`);
  const cards = page.locator('article.food-card');
  expect(await cards.count() === expected.items.length, `draft cards ${await cards.count()} expected ${expected.items.length}`);
  for (let index = 0; index < expected.items.length; index += 1) {
    const card = cards.nth(index);
    const item = expected.items[index];
    const name = (await card.locator('h3').innerText()).trim();
    const kcal = Number(await card.locator('[data-kcal-value]').innerText());
    const grams = Number(await card.locator('[data-diet-grams]').inputValue());
    const chip = (await card.locator('.chip').first().innerText()).trim();
    expect(name === item.name, `food ${index} showed ${name}, expected ${item.name}`);
    expect(kcal === item.kcal, `food ${name} showed ${kcal} kcal, expected ${item.kcal}`);
    expect(grams === item.grams, `food ${name} showed ${grams} g, expected ${item.grams}`);
    expect(chip === '知养食物库', `food ${name} source chip was 「${chip}」, expected 知养食物库`);
  }
  screenshots.push(await shoot(page, state.evidenceDir, '02-meal-draft.png', true));

  await page.locator('[data-diet-action="save-draft"]').click();
  const tile = page.locator('article.meal-tile').filter({ hasText: '米饭' });
  await tile.first().waitFor({ timeout: 10000 });
  const tileText = await tile.first().innerText();
  expect(tileText.includes('米饭') && tileText.includes('鸡蛋') && tileText.includes(String(expected.totals.kcal)), `saved meal tile was: ${tileText}`);
  screenshots.push(await shoot(page, state.evidenceDir, '03-meal-saved.png', true));

  await page.locator('button.nav-item[data-page="today"]').click();
  await page.waitForFunction(expectedKcal => {
    const kcal = document.querySelector('.kcal-hero .num');
    const name = document.querySelector('article.next-meal h2');
    const advice = document.querySelector('.advice-card');
    return Boolean(kcal && kcal.textContent.trim() === String(expectedKcal) && name && name.textContent.trim() && advice);
  }, expected.totals.kcal, { timeout: 15000 });
  const hero = (await page.locator('.kcal-hero .num').innerText()).trim();
  const gap = (await page.locator('.dash-gap').innerText()).replace(/\s+/g, '');
  const advice = await page.locator('.advice-card').innerText();
  const nextName = (await page.locator('article.next-meal h2').innerText()).trim();
  const blurb = await page.locator('.next-blurb').innerText();
  expect(hero === String(expected.totals.kcal), `today total ${hero} expected ${expected.totals.kcal}`);
  expect(gap.includes('还没确认每日目标'), `gap copy was 「${gap}」`);
  expect(advice.includes('每日目标还没填写'), `advice was 「${advice}」`);
  expect(advice.includes(expected.advice) || advice.includes('今天只显示已经算出的合计'), `advice did not keep the local report sentence: ${advice}`);
  expect(nextName === expected.recipe.name, `next meal 「${nextName}」 was not the library pick 「${expected.recipe.name}」`);
  expect(blurb.includes(expected.recipe.name) && blurb.includes('每日目标还没填'), `next-meal blurb was 「${blurb}」`);
  const protein = Number.parseInt(await page.locator('.macro-tile', { hasText: '蛋白质' }).locator('strong.num').innerText(), 10);
  const fat = Number.parseInt(await page.locator('.macro-tile', { hasText: '脂肪' }).locator('strong.num').innerText(), 10);
  const carb = Number.parseInt(await page.locator('.macro-tile', { hasText: '碳水' }).locator('strong.num').innerText(), 10);
  expect(protein === expected.totals.protein && fat === expected.totals.fat && carb === expected.totals.carb, `macros ${protein}/${fat}/${carb} expected ${expected.totals.protein}/${expected.totals.fat}/${expected.totals.carb}`);
  screenshots.push(await shoot(page, state.evidenceDir, '04-today.png', true));

  await page.locator('article.next-meal [data-diet-action="recipe"]').click();
  await page.locator('#detail-dialog h2').waitFor({ timeout: 5000 });
  const dialogTitle = (await page.locator('#detail-dialog h2').innerText()).trim();
  const dialogText = await page.locator('#detail-dialog').innerText();
  expect(dialogTitle === expected.recipe.name, `recipe dialog title 「${dialogTitle}」`);
  expect(dialogText.includes('原料和克数') && dialogText.includes('做法'), 'recipe dialog did not show library ingredients and steps');
  expect(dialogText.includes(String(expected.recipe.kcal)), 'recipe dialog did not show the library calorie figure');
  screenshots.push(await shoot(page, state.evidenceDir, '05-recipe.png', false));
  await page.locator('[data-close="detail"]').click();

  await page.locator('button.nav-item[data-page="profile"]').click();
  await page.locator('#target-form').waitFor({ timeout: 5000 });
  const profileText = await page.locator('#main').innerText();
  observations.dailyGoalsVisible = profileText.includes('每日目标');
  observations.frozenEntryVisible = profileText.includes('已冻结的内容');
  observations.navLabels = await page.locator('button.nav-item').allInnerTexts();
  expect(observations.dailyGoalsVisible, '我的 did not show 每日目标');
  screenshots.push(await shoot(page, state.evidenceDir, '06-profile.png', true));

  const stored = await page.evaluate(async () => {
    const db = await new Promise((resolveDb, reject) => {
      const request = indexedDB.open('zhiyang-local-v2');
      request.onsuccess = () => resolveDb(request.result);
      request.onerror = () => reject(request.error);
    });
    const meals = await new Promise((resolveMeals, reject) => {
      const tx = db.transaction('meals', 'readonly');
      const request = tx.objectStore('meals').getAll();
      request.onsuccess = () => resolveMeals(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return meals.map(meal => ({
      meal: meal.meal,
      rawText: meal.rawText,
      items: meal.items.map(item => ({ name: item.name, grams: item.grams, kcal: item.nutrition?.kcal ?? null, foodId: item.foodId })),
    }));
  });
  expect(stored.length === 1 && stored[0].rawText === CORE_MEAL_TEXT, `IndexedDB meals were ${JSON.stringify(stored)}`);
  observations.indexedDb = stored;

  try {
    const pixel = resolve(state.runDir, 'pixel.png');
    await writeFile(pixel, PIXEL_PNG);
    await page.locator('button.nav-item[data-page="home"]').click();
    await page.locator('#meal-form textarea[name="text"]').waitFor();
    await page.locator('#meal-form textarea[name="text"]').fill('');
    await page.locator('#meal-photo').setInputFiles(pixel);
    await page.locator('[data-photo-status]', { hasText: '可以直接拖动这张照片' }).waitFor({ timeout: 5000 });
    await page.locator('#meal-form button.send').click();
    await page.locator('.composer-error').waitFor({ timeout: 10000 });
    observations.photoOnlyError = (await page.locator('.composer-error').innerText()).trim();
    observations.photoOpenedDraft = await page.locator('.draft-editor').count() > 0;
    screenshots.push(await shoot(page, state.evidenceDir, '07-photo-without-key.png', true));
    if (observations.photoOpenedDraft) await page.locator('[data-diet-action="discard"]').click();
    expect(observations.photoOnlyError.includes('暂时无法识别'), `photo-only without a key showed 「${observations.photoOnlyError}」`);
  } catch (error) {
    observations.photoOnlyError = `observation failed: ${error.message}`;
    notes.push('Photo-only observation did not finish. The core meal journey above is separate.');
  }

  expect(externalHosts.size === 0, `browser called external hosts: ${[...externalHosts].join(', ')}`);
  expect(pageErrors.length === 0, `page errors: ${pageErrors.join(' | ')}`);
  const serverLog = await readFile(state.logPath, 'utf8').catch(() => '');
  await writeFile(resolve(state.evidenceDir, 'server-excerpt.log'), serverLog);
  observations.recognizeUnconfigured = serverLog.includes('recognize_unconfigured');
  expect(observations.recognizeUnconfigured, 'server log did not record recognize_unconfigured, so the stub path is not proven');
  observations.expected = expected;
  status = 'VERIFIED';
} catch (error) {
  failure = error.message || String(error);
  status = error.verdict || (page ? 'NOT VERIFIED' : 'INCONCLUSIVE');
  if (page) {
    try { screenshots.push(await shoot(page, state.evidenceDir, 'failure.png', true)); }
    catch { notes.push('Failure screenshot could not be taken.'); }
  }
  notes.push(failure);
} finally {
  const report = {
    journey: 'log-meal-then-today-then-next-meal',
    status,
    mealText: CORE_MEAL_TEXT,
    model: 'local-stub',
    boohee: 'unset',
    baseUrl: state.baseUrl,
    failure,
    notes,
    observations,
    screenshots,
    pageErrors,
    consoleErrors,
    externalHosts: [...externalHosts],
    finishedAt: new Date().toISOString(),
  };
  const reportPath = resolve(state.evidenceDir, 'report.json');
  await writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
  await publish([...screenshots, reportPath]);
  if (context) await context.close().catch(() => {});
}

console.log(`JOURNEY_STATUS=${status}`);
console.log(`EVIDENCE_DIR=${state.evidenceDir}`);
if (failure) console.error(failure);
process.exit(status === 'VERIFIED' ? 0 : status === 'INCONCLUSIVE' ? 2 : 1);
