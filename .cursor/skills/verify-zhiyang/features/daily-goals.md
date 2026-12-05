# Daily goals

The person types the calories they want in a day. Protein, fat, and carbohydrate grams are filled from that number. The today page compares against the goal only after it is confirmed. The core journey leaves this unset so the report has to say the goal is missing.

## Sub-features

- Section heading `每日目标` inside `#target-form` on `我的`.
- `每天热量（千卡）` is `input[name="kcal"]` (integer, max 10000).
- After a whole-number calorie value is entered, `.macro-plan` is shown. Default split is protein 20%, fat 25%, carbohydrate 55%, turned into grams. Editing one macro recalculates the other two; editing two leaves the third as the remainder. Clearing a field releases that lock.
- Checkbox `把这些数字当作我的每日目标` is `input[name="confirm"]`.
- Submit `保存目标`. Toast: `每日目标已保存在本机`.
- Separate form `#flags-form`: 孕期或备孕, 哺乳, 未成年, 肾病, 糖尿病, 高血压, and the eating-disorder line. It has its own confirm checkbox and `保存`. Those flags make later advice more cautious. They are not required to log a meal.
- `清除这台手机上的记录` asks `清除本机记录？` and only deletes after `确认清除`. Diet records and goals go together.

## How to get to it (user POV)

Press `我的`, or the round `养` button in the top bar (`button.avatar`). The page title is `我的`. The first card is `每日目标` with the line `先填每天想吃多少热量。蛋白质、脂肪和碳水会按这个热量算出来。` Until calories are typed, a line says `填好热量后，会显示蛋白质、脂肪和碳水各多少克。` Below the goal card are the caution checkboxes, then `隐私与说明` and `清除这台手机上的记录`.

There is no menu item labeled `已冻结的内容`. 体质测评, 茶饮, 专题, and the old consult screen are still in the repo and are not on this nav.

## Driving it with the harness

Not part of the core script. Drive it only as its own pass, after the core screenshots, or in a later run with the same preview:

```js
await page.locator('button.nav-item[data-page="profile"]').click();
await page.locator('#target-form input[name="kcal"]').fill('1800');
await page.locator('#target-form input[name="kcal"]').blur();
await page.locator('#target-form input[name="confirm"]').check();
await page.locator('#target-form button[type="submit"]').click();
await page.locator('#toast', { hasText: '每日目标已保存在本机' }).waitFor();
await page.locator('button.nav-item[data-page="today"]').click();
```

Then `.dash-gap` must mention `目标` and `1800`, and must not be the unset sentence `还没确认每日目标，这里只显示合计。` The next-meal blurb may then mention the remaining calories instead of `每日目标还没填`.

`fill('1800')` has to fire an `input` event. The macro block stays `hidden` until the calorie field is all digits.

## Gotchas

- Submit without the confirm checkbox toasts `请先勾选确认，再保存目标` and does not change 今日.
- Submit with confirm but an empty calorie field toasts `先填写每天的热量`.
- Saving replaces the today cache. Go back to `今日` to see the comparison; the open today page does not update by itself if you saved the goal in another tab.
- Goals are in IndexedDB `dietSettings`, key `current`, on this browser profile only. The empty verify data dir has no goal, which is why the core report stops at the sum.
- Do not turn on 肾病, 孕期, 未成年, 糖尿病, 高血压, or the eating-disorder flag to "make recommendations more interesting." Those paths are safety rails. The core journey leaves `#flags-form` untouched.
- The clear-data control removes the meal you just proved. Do not press `确认清除` before screenshots exist.
