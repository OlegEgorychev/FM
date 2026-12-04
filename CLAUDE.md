# Working on this repo (for AI assistants)

Read `docs/DESIGN.md` first (mechanics, formulas, balance). Do NOT read whole files: grep for what you need.

## Rules
- Never edit `index.html` at the root by hand — it is built from `src/`.
- Every change = new version:
  1. bump `APP_VERSION` in `src/js/08-version-patch-notes.js`,
  2. add a new entry at the TOP of `PATCH_NOTES` (EN + RU, 3–6 short bullets),
  2a. if `STORY_SCHEMA` (`src/js/05d-story-schema.js`) or `assets/*.webp` changed: `node tools/schema.js` (regenerates `tools/story-schema.json` for the story editor; smoke fails if it is stale),
  3. `node build.js` (injects the version into `<title>`; fails if version and notes differ),
  4. `node test/smoke.js` (must print "All N checks passed"; add a check for new features),
  5. commit `vX.Y: <summary>` + annotated tag `vX.Y`, push `main` and the tag.
- All player-facing text goes through `I18N` (EN + RU) in `src/js/01-i18n.js`; Russian lines keep player names in the nominative case.
- Hidden player attributes are never shown in the UI (only DEBUG.EXE).
- Money changes go through `state.addMoney()`; narrative events live in `src/js/11d-events.js` (`NARRATIVE_EVENTS`).
- Keep the 2000s Win98 / CRT look; no native `alert()` — use `Modal` (`this.alert(...)` in the UI).

## Where things live
- Constants (energy, formations, speeds): `src/js/00-utils-data.js`, `MatchEngine.SPEED/HIGHLIGHT/AMBIENT/MAX_SUBS` in `06-match-engine.js`.
- Match maths: `MatchEngine.eff()` (multipliers), `mod()` (shouts), `sup()` (line superiority), `ambient()` (background stats).
- Live pitch: `PitchModel` (data) → `PitchRenderer` (DOM) → `MatchView` (rAF loop) in `09-live-pitch.js`.
- UI: `UIController` in `12-ui.js` (search `/* ---------- SECTION`).
- Styles: one file per feature in `src/css/`, `99-responsive.css` last. Layer z-index only via the `--z-*` tokens in `01-core.css`.
- Story rules (v3.32): authored in `tools/story-editor.html` (open from the repo in Chrome / Edge) → `src/js/05e-story-rules.js` (generated — never edit by hand). Catalog: `STORY_SCHEMA` (`05d`); validator + file format: `05g`; chronicle / facts / signals: `05f` (`s.signal(type, ctx)`); runtime: `11q`. A new trigger = a row in `STORY_SCHEMA.triggers` + one `this.signal(...)` call. v3.33: dialogues = `insert.kind: 'dialogue'` (cast selectors in `STORY_SCHEMA.selectors`), shown by `EventEngine` as the virtual event `sr:<rule id>`; every event answer signals `event.choice`.

## Cheap workflow
`grep -n "keyword" src -r` → edit the few lines → build → smoke test → commit. Match-engine balance: `node test/balance.js` (seeded, no deps, ~13 s; `--log out.csv` = duel-by-duel trace). Play-style balance (v3.21): `node test/policy.js` (Playwright, scripted coaches `first` / `empty` / `reference` / `overload` / `greedy`, 20 seeds × 8 weeks ≈ 7–10 min, gates exit 1 — except the two `greedy` ones, which are warnings until the money-sinks version (v3.23); `--baseline` = v3.20 behaviour). In-game match log: DEBUG.EXE → GOD MODE → LOG .CSV / .JSON (v3.26; was in Match Summary). Screenshots only for visual changes (`node test/smoke.js --shots` → `test/shots/`).
