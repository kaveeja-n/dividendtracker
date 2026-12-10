# CSE Dividend Studio (Local Storage Package)

## Included Files
- `index.html` — Main application entry point
- `css/styles.css` — Theme variables, layout, responsive grids, and smooth animations
- `js/storage.js` — `localStorage` persistence, CSE directory loader, and JSON/CSV import/export
- `js/analytics.js` — Sankey, Sunburst, Lorenz/Gini, Bump, Bullet, and Small Multiples visualizations
- `js/app.js` — Portfolio/dividend CRUD, dynamic year switching, By Company / By Sector toggles, and Chart.js controllers
- `data/cse-companies.json` — Complete 302-company CSE directory (281 Voting `.N0000` and 21 Non-Voting `.X0000`)
- `data/sample-portfolio.json` — Starter sample portfolio and dividend ledger
- `icons/favicon.svg` & `icons/app-icon.svg` — Custom SVG icons

## How to Run Locally
Because `index.html` loads `./data/cse-companies.json` and `./data/sample-portfolio.json` via `fetch()`, serve the folder over a local static server (for example: `python -m http.server 8080` in this folder and open `http://localhost:8080`).
