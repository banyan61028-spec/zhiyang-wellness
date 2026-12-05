---
name: verify-zhiyang
description: >
  Launch the local 知养 (zhiyang-wellness) diet app from an empty browser
  data directory and drive the real meal loop: log a meal, read today's
  calorie report, and open a next-meal suggestion from the recipe library.
  Use when verifying 知养, zhiyang-wellness, the diet core loop, or when
  asked to run verify-zhiyang. Does not call paid model or Boohee APIs.
---

# Verify 知养

Prove the diet loop in the running web app: log one meal, see today's calorie total, and open a next-meal suggestion that comes from this repo's recipe library. Meals live in the browser (IndexedDB `zhiyang-local-v2`), not on the server. The food and recipe tables stay in `data/nutrition/` and must not be emptied.

Run every command from the repository root. The scripts use absolute paths, so the current directory still has to be the repo when `scripts/dev.mjs` is started (the launch script does that).

Do not set `DASHSCOPE_API_KEY` or `BOOHEE_API_KEY`. Do not commit `.env`. An empty `INVITE_CODES` is the local preview gate: the home page opens without an invite code.

## Launch

1. Use a current Node that can run ESM and `node --test`. The app has no runtime npm dependencies. `npm ci` is only needed before `npm test` (devDependency `fake-indexeddb`).
2. `npm run dev` serves `dist/`, not the files in `src/` live. The launch script rebuilds when `dist/client/app.js` is older than `src/`, `public/`, `data/nutrition/`, or `scripts/`.
3. Start a new run. This creates an empty directory and uses it as Chrome's user-data-dir, then starts the preview with invite codes and model keys forced empty so a project `.env` cannot fill them in:

```sh
node .cursor/skills/verify-zhiyang/scripts/launch.mjs
```

Launch prints `VERIFY_URL`, `VERIFY_DATA`, `VERIFY_EVIDENCE`, and `VERIFY_PID`. The default bind is `127.0.0.1` and the first free port at or after `8765` (`ZHIYANG_VERIFY_PORT` overrides the start of that scan). Readiness is `GET /api/invite/status` returning `{"unlocked":true}` and `GET /` containing `<title>知养</title>`.

The empty data directory is the browser profile. It is usable because nutrition is read from `data/nutrition/*.csv` on startup, and a new profile has no meals yet. Do not point the server at this directory and do not delete `data/nutrition/`.

If a previous verify server is still recorded in `.cursor/skills/verify-zhiyang/current-run.json` and its process environment contains that run directory, launch stops that process. It does not kill other Node processes.

## Doctor

```sh
node .cursor/skills/verify-zhiyang/scripts/doctor.mjs
```

Run this after launch and before the browser journey. It must print `DOCTOR_OK`. It checks:

- the recorded server pid is alive and its `/proc/<pid>/environ` or cmdline contains this run directory
- `GET /` is the 知养 shell
- `GET /api/invite/status` is unlocked
- `GET /api/diet/catalog` includes calculable foods named `米饭` and `鸡蛋`, plus at least one recipe with a calorie figure

The report is `<run>/evidence/doctor.json`. Doctor does not open a browser and does not write meals.

## Drive

Install the harness browser library once if `node_modules` under this skill is missing (the drive script does this itself):

```sh
npm install --prefix .cursor/skills/verify-zhiyang --no-fund --no-audit
```

That installs `playwright-core` only. Chrome must already be on the machine (`google-chrome` or `chromium`). The script does not download a browser.

```sh
node .cursor/skills/verify-zhiyang/scripts/drive-core.mjs
```

This is the one core journey, through the real pages, not through `/api/diet` as a substitute for the UI:

1. Open `VERIFY_URL` in a fresh persistent Chrome profile (the empty data dir).
2. Dismiss the first-run card `知道了` if it is visible (`#first-run` / `[data-action="ack-privacy"]`).
3. On `记录`, type `中午一碗米饭和一个鸡蛋` into `#meal-form textarea[name="text"]` and press the send button (`button.send`, accessible name `识别这一餐`).
4. Wait for `核对这一餐`. The two cards must be `米饭` 150 克 / 195 千卡 and `鸡蛋` 50 克 / 72 千卡, each with the chip `知养食物库`. Those figures are `round(per100g × grams / 100)` from the catalog the server just returned (rice medium portion 150 g at 130 kcal/100 g, egg explicit 50 g at 143 kcal/100 g).
5. Press `记下来` (`[data-diet-action="save-draft"]`). The home column `今天已经记下` must show that meal and the same total.
6. Open `今日` (`button.nav-item[data-page="today"]`). Wait until `.kcal-hero .num` is the summed total, `.dash-gap` says the daily goal is not confirmed, `.advice-card` keeps the local sentence about the missing goal, and `article.next-meal h2` is the recipe `chooseRecipes` picks when no goal is confirmed (closest library calorie total to 450, then smaller recipe id).
7. Press `查看这道` and check the dialog lists `原料和克数` and `做法` for that same recipe.

Exit `0` and `JOURNEY_STATUS=VERIFIED` only when every one of those checks passed, the recognize response had `stub: true`, the server log contains `recognize_unconfigured`, and the page made no request to a host other than `127.0.0.1`. Exit `1` is `NOT VERIFIED`. Exit `2` is `INCONCLUSIVE` (Chrome missing, or the browser never opened). Inconclusive is not a pass.

The script also opens `我的`, then goes back to `记录`, attaches a tiny PNG with an empty caption, and presses send. That photo check is recorded in `report.json`. It is not a second meal. Photo-only without a model key must show `暂时无法识别，请稍后再试或改为打字记录` and must not open a rice-and-egg draft. If that observation throws, the journey stays `VERIFIED` only when the meal, report, and next-meal checks already passed; the note explains the photo result.

## Evidence

Evidence is `<run>/evidence/`. The drive script writes:

- `01-record-empty.png` through `04-today.png` and `05-recipe.png` for the core journey
- `06-profile.png` and `07-photo-without-key.png` for the side observations
- `report.json` with `status`, observed numbers, IndexedDB read-back, external hosts, and page errors
- `doctor.json` from the doctor step
- `server-excerpt.log` copied from the preview log
- `failure.png` when the journey fails after the page has opened

`report.json` `status` is the journey result. Paths inside it are absolute. A missing screenshot or a failed assertion is not `VERIFIED`.

## Cleanup

```sh
node .cursor/skills/verify-zhiyang/scripts/cleanup.mjs
```

Cleanup sends `SIGTERM`, then `SIGKILL` if needed, only to the server pid and browser pid stored for this run, and only when `/proc/<pid>/cmdline` or `environ` still contains that run directory. It then lists `<run>/evidence`. If any evidence filename that existed at the start of cleanup is gone, cleanup exits non-zero. It does not delete the run directory, the browser profile, or the evidence files.

After cleanup, confirm the journey screenshots and `report.json` are still in `VERIFY_EVIDENCE`.

## Helpers

| What you see | Selector or location |
| --- | --- |
| Record / today / recipes / profile | `button.nav-item[data-page="home|today|library|profile"]` |
| Meal text | `#meal-form textarea[name="text"]` |
| Send | `#meal-form button.send` |
| Draft | `.draft-editor`, cards `article.food-card`, kcal `[data-kcal-value]`, grams `[data-diet-grams]` |
| Save / discard | `[data-diet-action="save-draft"]`, `[data-diet-action="discard"]` |
| Today total | `.kcal-hero .num`, gap `.dash-gap`, advice `.advice-card` |
| Next meal | `article.next-meal h2`, blurb `.next-blurb`, another `[data-diet-action="another"]`, open `[data-diet-action="recipe"]` |
| Recipe dialog | `#detail-dialog`, close `[data-close="detail"]` |
| Daily goal | `#target-form input[name="kcal"]`, confirm `#target-form input[name="confirm"]`, submit `#target-form button[type="submit"]` |
| Recipe filters | `.diet-library-page [data-diet-action="library-filter"]` |

Calorie rule used by the product: `Math.round(per100g * grams / 100)` per nutrient, then sum the already-rounded item values. The stub splitter in `src/server/qwen.js` (`stubParseText`) breaks on `和`, `加`, commas, and `、`. `一碗` becomes portion `中` (food `portion.medium` grams). `一个` forces 50 g.

Feature maps for a later run are in [features/README.md](features/README.md). The core script does not set a daily goal and does not browse the recipe filters; those pages are mapped there.

Do not drive the loop by POSTing `/api/diet/*` yourself and calling that the journey. The page does call those routes; the proof is the screen, then an IndexedDB read-back of what `记下来` stored. Do not clear site data before the screenshots. Do not spend paid API quota. Health-safety behavior (urgent triage, sensitive flags, reply checks) is out of scope for this happy-path script; do not weaken it to make the journey pass.
