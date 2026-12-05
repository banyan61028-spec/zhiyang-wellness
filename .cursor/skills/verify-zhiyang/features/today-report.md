# Today's report

Show the day's summed calories, macros, the meals that were saved, a short note, and (on the same page) the next-meal card. This file is the report. The suggestion itself is in [next-meal.md](next-meal.md).

## Sub-features

- Empty day: heading `今天还没记`, short line `轻轻记一笔，这里才会出现合计。`, button `去记一餐` (`data-page="home"`). No total and no invented calories.
- After at least one saved meal for the local calendar date: section `今日热量` (`.dash`).
  - Eyebrow `今日摄入`, big number `.kcal-hero .num`, unit `千卡` when something was countable.
  - Gap `.dash-gap`. With no confirmed goal: `还没确认每日目标，这里只显示合计。`
  - Ring `role="img"` whose label mentions the total.
  - Macro tiles: 蛋白质, 碳水化合物, 脂肪, each `未设目标` until a goal is saved.
- `餐次记录` lists today's meals again (`article.meal-tile`) with `修改` and `删除`.
- `今天的建议` (`.advice-card`) when the report kept a sentence.
- Loading copy before the response returns: `正在汇总今天的热量。` Failure shows the message plus `重试` (`[data-diet-action="retry-today"]`).
- Foods that could not be calculated are named in `还没算进去：…`.

## How to get to it (user POV)

Press `今日` in the nav. The page title is `今日` and the subtitle is `看看今天大约吃了多少。` Nothing is summed until a meal has been saved with `记下来` on the record page. Refreshing the browser keeps the meals; they are in this browser's IndexedDB, not on the server.

## Driving it with the harness

After the core meal is saved:

```js
await page.locator('button.nav-item[data-page="today"]').click();
await page.waitForFunction(kcal => {
  const hero = document.querySelector('.kcal-hero .num');
  return hero && hero.textContent.trim() === String(kcal);
}, 267);
```

For `中午一碗米饭和一个鸡蛋` with the current CSV, the hero is `267` (195 + 72). Protein, fat, and carb tiles are `10`, `5`, and `42` grams: each food is rounded first (`Math.round(per100g * grams / 100)`), then the rounded values are added. The advice card contains `今天只显示已经算出的合计。每日目标还没填写，所以没有和目标对比。`

The page itself POSTs `/api/diet/report` with the saved meals. Do not mark the report verified from a hand-written POST. Wait for `.kcal-hero` after the nav click, then screenshot `04-today.png`.

Read-back that is allowed after the click: the same page's IndexedDB store `meals` in `zhiyang-local-v2`.

## Gotchas

- The report is requested only when `今日` renders and there is a meal whose `date` is `localDateString()` (the machine's local date, not UTC). A meal saved near midnight can fall on another local date than the one you expect.
- No confirmed goal means the gap must not say `还差` or `多了` a number of kilocalories. That comparison appears only after `我的` saves a confirmed kcal target. See [daily-goals.md](daily-goals.md).
- Deleting the last meal and returning to `今日` goes back to `今天还没记`. The core script does not delete.
- Urgent wording in a saved meal's text short-circuits the report to emergency help and must not be "fixed" by skipping that check.
- The advice sentence is the local program sentence when no model key is set. It must not introduce numbers that are not in the totals.
