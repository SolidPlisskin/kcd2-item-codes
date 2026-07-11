# AGENTS.md

## Cursor Cloud specific instructions

This repository is a single, self-contained static web page: `index.html` (a
"Kingdom Come: Deliverance II — item codes" reference tool). All markup, CSS,
and vanilla JavaScript live inline in that one file.

- **No dependencies, no build, no package manager, no tests, no lint config.**
  There is nothing to install and no build/lint/test step to run.
- **Running it:** serve the folder with any static file server and open the
  page in a browser, e.g. `python3 -m http.server 8000` from the repo root, then
  visit `http://localhost:8000/index.html`.
- **Non-obvious caveat:** the Copy buttons use the async Clipboard API
  (`navigator.clipboard.writeText`), which browsers restrict on `file://`
  origins. Serve over `http://localhost` (as above) rather than opening the file
  directly so clipboard copy + the green toast work reliably. A legacy
  `document.execCommand("copy")` fallback exists but is less reliable.
- Core functionality to smoke-test: page loads with item cards, the "Copy
  add-money" / "Copy god mode" buttons and per-card "Copy" buttons each show a
  green toast, and the filter box narrows the visible cards.
