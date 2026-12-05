# Log a meal

Record what was eaten, check the foods and grams, and keep the meal on this phone. Calories are calculated here, before the today page.

## Sub-features

- Choose the meal slot: 早餐, 午餐, 晚餐, 加餐. The trigger shows the current slot. The menu is `#meal-menu` and starts hidden. Options are `[data-diet-action="pick-meal"]` with `data-meal` of `breakfast`, `lunch`, `dinner`, or `snack`.
- Type a description, or attach a JPEG/PNG/WebP photo (`#meal-photo`, `accept="image/jpeg,image/png,image/webp"`).
- Send with `button.send` (accessible name `识别这一餐`). The draft heading is `核对这一餐`.
- Each food is `article.food-card`. Change 小 / 中 / 大 (`[data-diet-action="portion"]`), the gram input (`[data-diet-grams]`), or the food `<select>` (`[data-diet-food]`).
- `记下来` writes the meal. `先不记` drops the draft. A saved meal shows under `今天已经记下` with `修改` and `删除`.
- First visit shows a card: `照片和文字会用来识别这一餐，记录只留在这台手机上。热量是估算，不用于诊断或治疗。` Button: `知道了`.

## How to get to it (user POV)

Open the site. If this browser has not dismissed the notice, press `知道了`. The first screen is `记下这一餐`, with the placeholder `记录食物、感受或拍照…` and a send arrow. The left nav (bottom bar on a narrow phone) highlights `记录`. The empty side panel says `今天还没记` until something is saved.

There is no account. If the server was started with `INVITE_CODES`, the only screen is `请输入邀请码` until a code is accepted. Local verify leaves that variable empty, so this screen must not appear.

## Driving it with the harness

Core script: `.cursor/skills/verify-zhiyang/scripts/drive-core.mjs`.

```js
await page.locator('#first-run:not([hidden]) [data-action="ack-privacy"]').click();
await page.locator('#meal-form textarea[name="text"]').fill('中午一碗米饭和一个鸡蛋');
await page.locator('#meal-form button.send').click();
await page.locator('.draft-editor h2', { hasText: '核对这一餐' }).waitFor();
await page.locator('[data-diet-action="save-draft"]').click();
await page.locator('article.meal-tile', { hasText: '米饭' }).waitFor();
```

With no `DASHSCOPE_API_KEY`, the preview log line is `recognize_unconfigured` and the JSON response has `stub: true` and `mode: "meal_draft"`. The stub splits on `和`. `一碗` selects the food's medium grams (米饭 150). `一个` forces 50 g (鸡蛋). UI calories: 米饭 195, 鸡蛋 72, chip `知养食物库` on each card. After save, IndexedDB database `zhiyang-local-v2`, object store `meals`, has one record whose `rawText` is the sentence above.

Screenshot this screen as `02-meal-draft.png` before pressing `记下来`, and `03-meal-saved.png` after.

## Gotchas

- Empty send shows `写一句话，或拍一张这一餐的照片。` and does not create a draft.
- Photo-only, with no model key, does not invent a meal. The composer shows `暂时无法识别，请稍后再试或改为打字记录`. `stubImageItems()` in `src/server/qwen.js` is not called. `tests/nutrition.test.js` expects that rejection. Text plus no photo is the path that calculates calories offline.
- The page never prints `测试替身`. `friendlyMessage` replaces technical wording. Prove the stub with the network response (`stub: true`) and the server log, not with visible copy.
- `牛肉面`, `馒头`, `饺子`, `小米粥`, `白粥`, `面条`, `挂面`, and `阳春面` are in the CSV as not calculable. Without `BOOHEE_API_KEY` they stay `暂时算不出来` and must not gain a made-up calorie number. `外卖套餐` / `套餐` / `外卖` asks for specific dishes and does not call Boohee.
- The default slot follows the machine's local hour: 早餐 before 10:00, 午餐 before 15:00, 晚餐 before 21:00, otherwise 加餐. The core check does not depend on the slot name.
- `npm run dev` serves `dist/`. A source edit is invisible until rebuild.
- More than about 40 API calls in a minute from one client returns `请求较多，请稍后重试`.
