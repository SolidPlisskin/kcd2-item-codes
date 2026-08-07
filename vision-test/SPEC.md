# Vision Test → macOS display tuning

A local app you click through with arrow keys and Enter. It measures your eyesight,
sends the results to Claude, and applies a display-settings profile tuned to them.

Personal tool. No accounts, no telemetry, no packaging.

## Why it must run locally

The whole point is writing macOS defaults and restarting Dock/Finder. That only works
on the machine being tuned, so this is built to run from a checkout on the MacBook —
not in a remote container.

## Shape

`npm start` boots a tiny Node server on 127.0.0.1 and opens a full-screen page in the
browser. The browser handles the test; the Node side handles the system.

```
vision-test/
  server.js          # 127.0.0.1 HTTP server, opens the browser
  lib/macos.js       # read / snapshot / apply / revert macOS settings
  lib/claude.js      # Anthropic SDK call, structured output
  lib/profile.js     # deterministic fallback mapping if no API access
  bin/revert.js      # `npm run revert` — restore the last snapshot
  public/            # index.html, app.js, style.css — the test itself
```

Only dependency: `@anthropic-ai/sdk`. Static serving and everything else is stdlib.

## The test

Driven entirely by arrow keys + Enter. Seven screens:

1. **Intro** — Enter to begin.
2. **Physical calibration** — a rectangle you resize with ←/→ until it matches a credit
   card (ISO ID-1, 85.60 mm wide). Yields px-per-mm, which is what makes every later
   measurement a real angular size instead of a number of pixels.
3. **Viewing distance** — ←/→ to set cm (default 60), Enter.
4. **Acuity** — tumbling E. Press the arrow key pointing the way the E opens. Two
   phases: coarse descent in 0.3 logMAR steps to bracket the threshold, then 0.1 steps
   with 3 trials per level. ~10–18 trials. Reports logMAR + Snellen equivalent.
5. **Contrast sensitivity** — same E, held 0.3 logMAR above your acuity threshold, with
   Weber contrast stepping down 100 → 0.8%. Reports log contrast sensitivity.
6. **Preferred reading size** — a sample paragraph you scale with ←/→ until it's
   comfortable. Recorded in arcmin, not px, so it transfers across displays.
7. **Review → apply.**

Letter geometry: a Snellen letter subtends 5 arcmin at logMAR 0, so the E height is
`distance_mm × (5 × 10^logMAR) arcmin` converted to radians, then × px-per-mm. The E is
drawn on a canvas as the standard 5×5 grid (three bars, one stem), rotated per trial.

Caveat worth knowing: the contrast test assumes a roughly sRGB-gamma display and doesn't
correct for it. Fine for tuning your own machine, not fine for anything clinical.

## What Claude does

Gets the measurements plus display info and the current settings snapshot. Returns a
structured profile (JSON schema, `output_config.format`) with a value per setting and a
one-line rationale for each, plus any concerns worth flagging — e.g. an acuity result
poor enough that the honest recommendation is an eye exam, not a bigger Dock.

Auth resolution, in order: `ANTHROPIC_API_KEY`, then an `ant auth login` profile, then
shelling out to the `claude` CLI, then a deterministic local mapping so the app still
works fully offline.

## Settings it touches

Every change is snapshotted to `~/.vision-test/snapshots/` first, and `npm run revert`
restores the most recent one. Each setting reports applied / failed / skipped
individually — nothing fails silently.

| Setting | Mechanism | Reliability |
|---|---|---|
| Dock tile size, magnification | `defaults write com.apple.dock` | solid |
| Sidebar icon size | `NSGlobalDomain NSTableViewDefaultSizeMode` | solid |
| Safari default page zoom | `defaults write com.apple.Safari DefaultPageZoom` | solid, needs Safari restart |
| VS Code editor + terminal font size | edits `settings.json` directly | solid, skipped if the file is JSONC and won't parse |
| Desktop / Finder icon + label size | PlistBuddy on `com.apple.finder.plist`, then `killall Finder` | can be clobbered by `cfprefsd`; verified after write |
| Cursor size, increase contrast, reduce transparency | `defaults write com.apple.universalaccess` | needs Full Disk Access for the terminal; detected and reported, not assumed |

Display scaling (Larger Text ↔ More Space) is deliberately **not** applied automatically
— it needs `displayplacer` from Homebrew and can black the screen out briefly. Claude
recommends a mode and the app prints the exact command for you to run.

## Running it

```sh
cd vision-test
npm install
npm start        # opens the test
npm run revert   # undo the last applied profile
```
