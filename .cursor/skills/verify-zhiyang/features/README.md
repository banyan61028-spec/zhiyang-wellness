# 知养 feature map

The app shell has four destinations. `src/client/app.js` `navigate()` only accepts `home`, `today`, `library`, and `profile`. Hash routes are `#home`, `#today`, `#library`, and `#profile`.

| Feature | File | In the core journey script |
| --- | --- | --- |
| Log a meal | [log-a-meal.md](log-a-meal.md) | Yes. Text `中午一碗米饭和一个鸡蛋`, then `记下来`. |
| Today's report | [today-report.md](today-report.md) | Yes. Opened after the meal is saved. |
| Next meal | [next-meal.md](next-meal.md) | Yes. The card on 今日, then 查看这道. |
| Recipe library | [recipes.md](recipes.md) | No. Same library, separate page. |
| Daily goals | [daily-goals.md](daily-goals.md) | No. The core journey leaves the goal unset on purpose. |

`npm run dev` and `npm start` both serve `dist/client` and the worker in `dist/server`. Change `src/` only shows up after `npm run build` (the launch script rebuilds when those sources are newer than `dist`). User meals are not in `data/`. `data/nutrition/foods.csv` and `recipes.csv` are the catalog.
