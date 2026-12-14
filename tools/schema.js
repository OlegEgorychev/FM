#!/usr/bin/env node
/* v3.32 "Chronicle" — dump the story schema for tools/story-editor.html.
   `node tools/schema.js` loads src/js/05d-story-schema.js in a vm sandbox (no browser, no dependencies), reads STORY_SCHEMA,
   lists assets/*.webp and writes tools/story-schema.json (stable order, 2-space indent → readable git diffs).
   Run it whenever STORY_SCHEMA or the assets change; test/smoke.js fails if the JSON is out of date.
   Output: { version, triggers, facts, families, ops, effects, selectors, slotFilters, npcs, sift, roles, assets }. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src', 'js', '05d-story-schema.js');
const ASSETS = path.join(ROOT, 'assets');
const OUT = path.join(__dirname, 'story-schema.json');

/** Load STORY_SCHEMA from the game source (throws with a clear message on failure). */
function loadSchema() {
  let code;
  try { code = fs.readFileSync(SRC, 'utf8'); } catch (e) { throw new Error(`cannot read ${path.relative(ROOT, SRC)}: ${e.message}`); }
  const cx = vm.createContext({});
  try {
    vm.runInContext(code, cx, { filename: SRC });
    const s = vm.runInContext('typeof STORY_SCHEMA === "undefined" ? undefined : STORY_SCHEMA', cx);
    if (!s || typeof s !== 'object') throw new Error('STORY_SCHEMA is not defined');
    return JSON.parse(JSON.stringify(s));   // plain objects from this realm
  } catch (e) { throw new Error(`cannot load STORY_SCHEMA from ${path.relative(ROOT, SRC)}: ${e.message}`); }
}

/** The editor's JSON as a string (deterministic: schema order as written, assets sorted). */
function buildJson() {
  const s = loadSchema();
  const assets = fs.existsSync(ASSETS) ? fs.readdirSync(ASSETS).filter(f => /\.webp$/i.test(f)).sort().map(f => 'assets/' + f) : [];
  const out = { version: s.version, triggers: s.triggers, facts: s.facts, families: s.families, ops: s.ops, effects: s.effects, selectors: s.selectors, slotFilters: s.slotFilters, npcs: s.npcs, sift: s.sift, roles: s.roles, assets };
  return JSON.stringify(out, null, 2) + '\n';
}

module.exports = { buildJson, loadSchema, OUT };

if (require.main === module) {
  try {
    const json = buildJson();
    fs.writeFileSync(OUT, json);
    const o = JSON.parse(json);
    console.log(`tools/story-schema.json: ${o.triggers.length} triggers, ${o.facts.length} facts, ${o.effects.length} effects, ${o.npcs.length} NPCs, ${o.assets.length} assets`);
  } catch (e) {
    console.error('schema.js: ' + e.message);
    process.exit(1);
  }
}
