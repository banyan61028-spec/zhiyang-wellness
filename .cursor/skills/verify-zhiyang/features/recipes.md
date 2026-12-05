# Recipe library

Browse every recipe the catalog loaded from `data/nutrition/recipes.csv`. Choosing what to cook next on 今日 is [next-meal.md](next-meal.md). This page does not log a meal and does not calculate a new dish.

## Sub-features

- Filters in `.diet-library-page`: `全部` (`all`), `清淡` (`light`), `家常` (`home`), `早餐` (`breakfast`), `午餐` (`lunch`), `晚餐` (`dinner`). Buttons are `[data-diet-action="library-filter"]` with `data-diet-filter`.
- Each dish is `button.recipe-row` with the name, `约 N 千卡`, the meal slot, and sometimes `先不主动推荐` when herb rules blocked it.
- Pressing a row opens the same `#detail-dialog` as `查看这道`: ingredients with grams, steps, note when the note is safe to show.
- Footer line: `记下今日饮食，遇见更合适的食谱`.
- Empty filter: `这一类里还没有食谱。`
- Catalog still loading: `正在准备食谱。` Catalog error: the red storage message from `食谱暂时打不开，请稍后再试`.

`清淡` keeps recipes whose note contains `清淡`. `家常` keeps notes containing `家常`. Meal filters compare `recipe.meal`.

## How to get to it (user POV)

Press `食谱` in the nav. The title is `食谱` and the subtitle is `按现在的记录，挑下一餐`. Chips sit in a row. The list is the household drafts shipped in the CSV (the file header plus one row per dish). Open any row to read grams and steps. Nothing you do here writes a meal.

## Driving it with the harness

Not part of `drive-core.mjs`. After the app is up:

```js
await page.locator('button.nav-item[data-page="library"]').click();
await page.locator('.diet-library-page .recipe-row').first().waitFor();
const shown = await page.locator('.diet-library-page .recipe-row').count();
await page.locator('.diet-library-page [data-diet-filter="breakfast"]').click();
await page.locator('.diet-library-page .recipe-row').first().waitFor();
```

`shown` on `全部` must equal `recipes.length` from `GET /api/diet/catalog`. A breakfast row's dialog `h2` must equal that row's button name. Do not assert a hard-coded count in a new run if the CSV gained or lost a row; compare to the catalog response.

## Gotchas

- Calories on this page are the sum of ingredient grams through the food table. The CSV does not store a calorie column. If an ingredient is not calculable, import fails and this page will not load (`食物数据未通过校验`).
- Herb-blocked recipes still appear in the list with `先不主动推荐`. They are omitted from the 今日 suggestion.
- Notes that mention USDA, FDC, 待审核, 示例, Demo, or similar are stripped by `visibleNote` before display. A missing note line is that filter, not a blank recipe.
- The old example recipes in `src/client/data.js` (tea, three-meal demo tiles) are not this list. `navigate()` will not open the old `food` page.
