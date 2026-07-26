# AGENTS.md

## Cursor Cloud specific instructions

This repository is a static Kingdom Come: Deliverance II item-codes tool:

- `index.html` — full catalog browser
- `remote.html` — iOS / phone remote (Add to Home Screen PWA)
- `data.js` — shared item data and helpers
- `manifest.webmanifest` + `sw.js` + `icons/` — PWA install support

There are **no npm dependencies, no build step, and no automated tests**.

### Running

```bash
python3 -m http.server 8000
```

Then open:

- Catalog: `http://localhost:8000/index.html`
- Remote: `http://localhost:8000/remote.html`

Serve over `http://localhost` (not `file://`) so the Clipboard API and service worker work.

### Smoke checks

- Catalog and Remote both render item lists from `data.js`
- Copy actions show a success toast
- Remote category chips filter the list; quantity stepper changes `wh_cheat_addItem` vs `CreateItem`
- Filter narrows visible items
- Recents appear on Remote after copying an item
