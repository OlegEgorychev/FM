/* =========================================================
   v3.34 "Rehearsal" — SIFT: small stories found in the chronicle (spec claude/spec-v3.34-repeticiya.md §2 part 4).
   StorySift is pure (chronicle + pattern in, matches out): the game, tools/story-editor.html (it loads this file) and Node share it.
   The patterns are data: STORY_SCHEMA.sift (05d). The step language is described there.
   Runtime (GameState mixin, below): siftScan() runs every Monday (time.week) and after the last league match.
     A new find → state.story.found[] = { id, who, d, from, s: season, key }, signal 'story.found' ($story, $kid, $b),
     fact kid.story.<id>; at most one diary line about finds per SIFT.NOTE_DAYS; one pattern per kid (or pair) per season.
   ========================================================= */
const SIFT = { NOTE_DAYS: 7, FOUND_MAX: 200 };

const StorySift = {
  /** Days from ISO date a to ISO date b (no dependency on 00-utils: the editor loads this file alone). */
  days: (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5),
  types: st => [].concat(st.t),
  /** Is the entry in this step's stream: its type, not skipped by `not`, and of the already bound kid / pair? */
  inStream(st, e, v) {
    if (!StorySift.types(st).includes(e.t)) return false;
    for (const [f, x] of Object.entries(st.not || {})) if (e[f] === x) return false;
    for (const [k, f] of Object.entries(st.bind || {})) if (k in v && e[f] !== v[k]) return false;
    if (st.pair) {
      const a = v[st.pair[0]], b = v[st.pair[1]];
      if (a !== undefined && b !== undefined && !(e.a === a && e.b === b || e.a === b && e.b === a)) return false;
    }
    return true;
  },
  /** The step's conditions on one entry; returns the new bindings or null. */
  test(st, e, v) {
    for (const [f, x] of Object.entries(st.eq || {})) if (e[f] !== x) return null;
    for (const [f, xs] of Object.entries(st.in || {})) if (!xs.includes(e[f])) return null;
    for (const [f, n] of Object.entries(st.gte || {})) if (!(Number(e[f]) >= n)) return null;
    for (const [f, k] of Object.entries(st.has || {})) if (!(k in v) || !Array.isArray(e[f]) || !e[f].includes(v[k])) return null;
    const nv = { ...v };
    for (const [k, f] of Object.entries(st.bind || {})) { if (e[f] === undefined || e[f] === null) return null; nv[k] = e[f]; }
    return nv;
  },
  /** All matches of one pattern in a chronicle: [{ id, who, d, from, key }], one per key (the earliest). depth → info.best. */
  match(chron, pat, info = {}) {
    const list = Array.isArray(chron) ? chron : [], steps = pat?.steps || [], out = [], keys = new Set();
    info.best = 0;
    const done = (v, from, d) => {
      const who = (pat.who || []).map(k => v[k]).filter(x => x !== undefined);
      const key = pat.id + ':' + (who.length ? [...who].sort().join(',') : d);
      if (!keys.has(key)) { keys.add(key); out.push({ id: pat.id, who, d, from, key }); }
    };
    // dfs: step i, search after index `after`, previous date, bindings, the first entry's date
    const dfs = (i, after, prevD, v, from) => {
      info.best = Math.max(info.best, i);
      if (i >= steps.length) { done(v, from, prevD); return; }
      const st = steps[i], run = Math.max(1, st.run || 1), stream = [];
      for (let j = after + 1; j < list.length; j++) if (StorySift.inStream(st, list[j], v)) stream.push(j);
      const starts = st.first ? stream.slice(0, 1) : stream;
      for (let n = 0; n < starts.length; n++) {
        const p = stream.indexOf(starts[n]);
        if (p + run > stream.length) break;
        const e0 = list[stream[p]];
        if (i && st.within != null && StorySift.days(prevD, e0.d) > st.within) break;   // dates only grow
        let nv = v, ok = true;
        for (let r = 0; r < run && ok; r++) { nv = StorySift.test(st, list[stream[p + r]], nv); ok = !!nv; }
        if (!ok) continue;
        const last = list[stream[p + run - 1]];
        dfs(i + 1, stream[p + run - 1], last.d, nv, i ? from : e0.d);
      }
    };
    dfs(0, -1, null, {}, null);
    return out;
  },
  /** "Why not" for the editor: per pattern — how many finds, how far the best attempt got, the first step never reached. */
  explain(chron, patterns) {
    return (patterns || []).map(p => {
      const info = {}, found = StorySift.match(chron, p, info), n = (p.steps || []).length;
      return { id: p.id, found: found.length, matches: found, best: Math.min(info.best, n), steps: n,
        stuck: found.length ? null : (p.steps[Math.min(info.best, n - 1)] || null) };
    });
  },
};

if (typeof GameState !== 'undefined') {
  const SiftMixin = {
    /** v3.34: find new stories in this season's chronicle. Returns the new finds. Never throws into gameplay; no RNG draws. */
    siftScan() {
      try {
        const st = this.story || (this.story = GameState.freshStory()), date = this.calendar?.date || '';
        if (!date || this.noSquad) return [];
        st.found ||= [];
        const season = this.season, have = new Set(st.found.filter(f => f.s === season).map(f => f.key));
        const inSquad = new Set(this.squad.map(p => p.id)), fresh = [];
        for (const pat of STORY_SCHEMA.sift || []) {
          for (const m of StorySift.match(this.chronicle, pat)) {
            if (have.has(m.key) || !m.who.every(id => inSquad.has(id))) continue;
            have.add(m.key);
            const f = { ...m, s: season };
            st.found.push(f); fresh.push(f);
          }
        }
        if (st.found.length > SIFT.FOUND_MAX) st.found.splice(0, st.found.length - SIFT.FOUND_MAX);
        if (!fresh.length) return fresh;
        // one diary line per NOTE_DAYS: the newest find (ties → schema order); the others are facts + signals only
        if (!st.siftNote || StorySift.days(st.siftNote, date) >= SIFT.NOTE_DAYS) {
          const pick = fresh.reduce((a, b) => b.d > a.d ? b : a);
          const v = seeded('sf#' + pick.key + '#' + season)() < 0.5 ? 1 : 2;
          const vars = {};
          if (pick.who[0]) vars.k = { pid: pick.who[0] };
          if (pick.who[1]) vars.b = { pid: pick.who[1] };
          this.addDiary({ date, key: `sf.${pick.id}.${v}`, vars, cls: 'ev' });
          pick.noted = true; st.siftNote = date;
        }
        for (const f of fresh) this.signal('story.found', { story: f.id, kid: f.who[0] || null, b: f.who[1] || null });
        return fresh;
      } catch (err) { console.warn('sift', err); return []; }
    },
    /** v3.34: is this kid in a story of this kind this season? (fact kid.story.<id>) */
    inStory(kidId, id) { return (this.story?.found || []).some(f => f.id === id && f.s === this.season && f.who.includes(kidId)); },
  };
  for (const k of Object.keys(SiftMixin)) GameState.prototype[k] = SiftMixin[k];
  for (const p of STORY_SCHEMA.sift || []) if (p.who.length) GameState.KID_FACT_GET['kid.story.' + p.id] = (s, k) => s.inStory(k.id, p.id);
}
