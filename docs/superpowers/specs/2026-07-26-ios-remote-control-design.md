# KCD2 Console Remote (iOS) — Design

## Intent

Turn this item-codes site into a phone remote you can Add to Home Screen on iOS, so while playing Kingdom Come: Deliverance II on PC you can tap large buttons on your phone to copy console commands (items, money, god mode) and paste them into the game.

Assumptions (from prompt “remote control on ios app” + this repo):
- Target is an **iOS web app / PWA**, not a native Swift binary (this repo is static HTML, no Xcode toolchain).
- Remote **copies** cheat commands to the clipboard; it does not inject keystrokes into the PC game.
- Existing browse page stays available for desktop; Remote is the phone-first surface.

## Approaches considered

1. **Dedicated `remote.html` PWA + shared `data.js`** (recommended) — large touch UI, home-screen install, keep `index.html` as the full catalog.
2. **Single-page mode toggle** — less files, but mixes two layouts and makes the installable app identity fuzzier.
3. **Native SwiftUI app** — best device integration, but out of scope for this static repo / environment.

## Product surface

### Install
- Web App Manifest (`display: standalone`)
- Apple meta tags + apple-touch-icon
- Short “Add to Home Screen” tip on first visit (dismissible)

### Remote layout (phone-first)
1. **Top bar** — brand “KCD2 Remote”, link back to full catalog
2. **Action strip** — Money amount + copy, God mode, Quantity stepper (− / value / +)
3. **Category rail** — horizontal chips for essentials, potions, weapons, etc.
4. **Item list** — one row per item: name, short note, large Copy control
5. **Recents** — last ~8 copied items (localStorage), shown above the list when present

### Behavior
- Copy uses Clipboard API with textarea fallback (same as today)
- Success toast + light haptic (`navigator.vibrate`) when available
- Safe-area insets for notched iPhones
- Filter field to narrow the active category quickly

## Files

| File | Role |
|------|------|
| `data.js` | Shared `GOD`, `G`, `ITEMS`, `STATKIND` + small helpers |
| `remote.html` | iOS remote UI |
| `manifest.webmanifest` | PWA manifest |
| `icons/icon.svg` + generated PNG touch icon | Home screen icons |
| `index.html` | Load `data.js`; add “Open Remote” entry point |

## Out of scope

- Pushing commands to the PC without paste
- Accounts, sync, or backend
- Native App Store binary
