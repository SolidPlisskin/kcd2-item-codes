# Vision test → macOS display tuning

An app you click through with arrow keys and Enter. It measures your eyesight, sends the
results to Claude, and applies a macOS display profile tuned to them.

## Three ways to run it

**`Vision Test.app`** — a double-clickable macOS app. Build it once on the Mac you'll
use it on:

```sh
npm install && npm run desktop     # builds it and puts it on your Desktop
```

Use `npm run build:app` to leave it in `dist/` instead. The bundle resolves its own location, so you can
move it anywhere afterwards — Desktop, /Applications, wherever. It applies settings like the Node app
does; closing the browser tab quits it.

Build it locally rather than downloading it. A bundle that arrives over the internet
carries `com.apple.quarantine` and Gatekeeper blocks it unless it's signed and notarised,
which needs a paid Apple Developer account. One you built yourself has no quarantine
attribute and simply opens.

It bundles your `node` binary unmodified (~120 MB) rather than compiling a single-file
executable. Node's SEA support injects a blob into the binary, which invalidates its code
signature — and on Apple Silicon an unsigned binary won't execute at all until re-signed.
Copying the signed binary avoids that problem entirely.

## The other two

**`dist/vision-test.html`** — one self-contained file, ~54 KB. Copy it anywhere, double-click,
done. No install, no terminal, no network requests. Works on macOS, Windows, Linux, a
phone, whatever has a browser. It runs the full test and gives you the settings, then
hands you the commands to paste, since a browser can't change system settings itself.

**The Node app** — same test, but it reads your current settings, asks Claude to tune the
profile against them, applies everything for you, and can undo it.

```sh
cd vision-test
npm install
npm start         # opens the test in your browser
npm run revert    # undo the last applied profile
npm run build     # regenerate dist/vision-test.html
npm run build:app # regenerate dist/Vision Test.app
npm test          # optics + staircase + profile + command tests
```

There is no `.exe`, deliberately: it would not run on macOS, and the settings half of
this app is macOS-only, so a Windows binary would have nothing to write. The single HTML
file is the portable build — strictly more portable than an executable.

The standalone file uses the same source as the served app; `npm run build` inlines the
modules rather than keeping a second copy that could drift. Paste an Anthropic API key on
the results screen (press <kbd>K</kbd>) and it calls the API directly for a Claude-tuned
profile; without one it uses the built-in mapping. The key is kept in memory for that run
only — never written to disk, since the file is meant to be copied between machines.

## The test

Five screens, all arrow keys and Enter:

1. **Calibrate** — resize an outline until it matches a bank card held against the
   screen. This is the step that turns everything after it into a real measurement
   instead of a pixel count.
2. **Distance** — how far your eyes are from the screen. Every result scales directly
   with this, so measure it rather than guessing.
3. **Acuity** — a tumbling E shrinks until you can't call which way it opens. Coarse
   0.3 logMAR steps bracket the threshold, then 0.1 steps refine it: ~10–18 trials
   instead of the ~50 a flat sweep would need.
4. **Contrast** — the same letter, held above your acuity threshold, fading toward the
   background until it disappears.
5. **Reading size** — a paragraph you scale until it's comfortable. Recorded in arcmin,
   not pixels, so it means the same thing on any display.

Guessing when you genuinely can't tell is expected — that's how a forced-choice
staircase finds a threshold.

## What it changes

Current values are snapshotted to `~/.vision-test/snapshots/` before anything is
written, and `npm run revert` restores the most recent one.

| Setting | How | Notes |
|---|---|---|
| Dock tile size, magnification | `defaults write com.apple.dock` | reliable |
| Sidebar icon size | `NSGlobalDomain NSTableViewDefaultSizeMode` | reliable |
| Safari default page zoom | `defaults write com.apple.Safari` | needs a Safari restart |
| VS Code editor + terminal font size | edits `settings.json` | skipped if the file has comments and won't parse |
| Desktop + Finder icon and label size | PlistBuddy, then `killall Finder` | `cfprefsd` can clobber this; verified after writing |
| Cursor size, increase contrast, reduce transparency | `defaults write com.apple.universalaccess` | **needs Full Disk Access for your terminal** |

Every write is read back and confirmed. Anything reported as `applied` was verified;
anything that quietly failed says `failed` and why. Nothing is assumed.

Display scaling (Larger Text ↔ More Space) is deliberately *not* applied automatically —
it needs `displayplacer` from Homebrew and can black the screen out briefly. The app
recommends a mode and prints the command.

### Full Disk Access

The three accessibility settings live in a TCC-protected domain. Without Full Disk
Access granted to whatever runs `npm start` (Terminal, iTerm, VS Code), those writes
are silently ignored by macOS. Grant it in System Settings → Privacy & Security → Full
Disk Access. The app probes for this up front and tells you rather than reporting
success it didn't get.

## Where the profile comes from

Claude gets your measurements, the display hardware, your current settings, and a
deterministic baseline computed locally — then adjusts it and explains each choice.
Auth resolves in order: `ANTHROPIC_API_KEY` → an `ant auth login` profile → the `claude`
CLI → the local mapping. The app works fully offline; the results screen says which path
produced the profile.

## Honest limits

- **Not a diagnosis.** Self-administered, on an uncalibrated consumer display, with no
  clinician checking that you're not squinting or leaning in.
- **The contrast test assumes roughly sRGB gamma** and doesn't correct for it. Fine for
  tuning your own machine; not a real contrast sensitivity measurement.
- **Your display bounds the acuity result.** A tumbling E's stroke is a fifth of its
  height, so once that stroke drops below one device pixel the letter isn't the shape it
  claims to be. The app computes that floor from your calibration, distance and DPR, and
  stops there rather than measuring the panel. If you hit the floor it says so — sitting
  further back extends the range, since angular size is fixed but the letter gets
  physically larger.
- **One eye at a time is more informative.** The test doesn't enforce it; cover one eye
  and run it twice if you want per-eye numbers.

If a result comes back genuinely poor, the answer is an optometrist, not a larger Dock.
The app says so too.

## Undoing changes

`npm run revert` restores the snapshot taken before the last apply. That only exists if
you used the Node app — pasting the generated shell commands writes no snapshot.

`npm run reset` needs no snapshot. It restores macOS stock values by deleting the keys
outright, so the system default applies again rather than a value guessed at here. Use it
if things look wrong and you're not sure how they got that way.

Neither touches VS Code font sizes — remove `editor.fontSize` and
`terminal.integrated.fontSize` from `settings.json` by hand if you changed them.
