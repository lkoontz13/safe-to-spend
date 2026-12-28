# Safe to Spend

A small, private web app that shows how much is safe to spend from one checking account each day before the next payday.

- Everything is typed in by hand. There is no bank link, account or sync.
- All data stays in the browser on the phone. This repository holds only the app's code, so never upload a backup file here.
- It works offline once installed.

## Put it online with GitHub Pages
1. Create a public repository named `safe-to-spend`.
2. Choose **Add file > Upload files**, drag in everything from this folder and commit.
3. Go to **Settings > Pages**. Under **Branch**, pick `main` and `/ (root)`, then save.
4. After a minute or two the app is at `https://lkoontz13.github.io/safe-to-spend/`.

## Install on Android
Open that address in Chrome, tap the three-dot menu, choose **Add to Home screen**, then **Install**.

## Files
- `engine.js`: all the calculations, with no screen code
- `app.js`, `style.css`, `index.html`: the screens
- `sw.js`: offline support. Raise the version number in it whenever you change a file.
- `engine.test.js`: the spec's test cases. Run with `node --test engine.test.js`.
