/* =========================================================
   v3.34 "Rehearsal" part 2 — ArtPick: '@place' → one picture of ART_POOLS (design-v3.34-arty.md §3).
   1. candidates: entries of the place whose file exists and whose `if` holds (the base always fits);
   2. a rare one: seeded(date#art#rule#frame) < ART.P_RARE, not within RARE_GAP days of any rare, not within RARE_COOLDOWN of itself,
      `once` = once a season; the longest unseen of the fitting rares;
   3. else the most precise mood picture (all = sum of leaves, any = its least precise branch); tie → longest unseen (story.artSeen) → seeded;
   4. else the base (the first available `base`, else the `stand` entry, else ART.FALLBACK);
   5. never the same mood picture twice in a row at a place if another mood one fits (story.artLast).
   Reading never changes the state: ArtPick.seen() writes the journal when the picture is really shown.
   No Math.random: the same day, rule and frame give the same picture after a reload.
   ========================================================= */
const ArtPick = {
  /** Is the file shipped? (ASSET_FILES comes from build.js; outside the build — the editor — every file counts.) */
  files: null,   // tests / the editor: another file list (null = ASSET_FILES)
  has(img) { const f = this.files || (typeof ASSET_FILES === 'undefined' ? null : ASSET_FILES); return !f || f.includes(img); },
  /** Precision of a variant: all = the sum, any = its least precise branch (an "or" is not more precise than one condition). */
  precision(n) {
    if (!n) return 0;
    if (Array.isArray(n)) return n.reduce((a, x) => a + this.precision(x), 0);
    if (n.all) return this.precision(n.all);
    if (n.any) return n.any.length ? Math.min(...n.any.map(x => this.precision(x))) : 0;
    if (n.not) return this.precision(n.not);
    return n.f ? 1 : 0;
  },
  /** '@office' → 'office' (null = a fixed file). */
  place(ref) { return typeof ref === 'string' && ref[0] === '@' ? ref.slice(1) : null; },
  isPlace(ref) { const p = this.place(ref); return !!p && !!ART_POOLS[p]; },
  /** The base picture of a place now + the entry standing in for it. */
  base(place) {
    const pool = ART_POOLS[place] || [];
    const b = pool.find(e => e.tier === 'base' && this.has(e.img)) || pool.find(e => e.stand && this.has(e.img));
    return { img: b?.img || ART.FALLBACK, entry: b || null };
  },
  st(s) { return s.story || (s.story = GameState.freshStory()); },
  seasonFrom(s) { return s.seasonStartDate?.() || `${s.season}-07-01`; },
  /** Every variant of a place with why it does / doesn't fit (DEBUG, editor, tests). */
  explain(s, place, { ctx = {}, date = s.calendar?.date || '', daypart = null } = {}) {
    const st = this.st(s), c = { ...ctx, ...(daypart ? { daypart } : {}) }, b = this.base(place);
    s.facts?.(true);
    return (ART_POOLS[place] || []).map(e => {
      const file = this.has(e.img), standIn = e === b.entry && e.tier !== 'base';
      const cond = !e.if || StoryRules.test(s, e.if, c);
      const last = st.artSeen[e.img] || null, days = last ? isoDays(last, date) : null;
      let ok = file && cond, why = !file ? 'no file' : !cond ? 'conditions' : '';
      if (ok && e.tier === 'rare') {
        if (last && days < ART.RARE_COOLDOWN) { ok = false; why = `cooldown ${days}/${ART.RARE_COOLDOWN} d`; }
        else if (e.once && last && last >= this.seasonFrom(s)) { ok = false; why = 'once a season'; }
      }
      return { ...e, tier: standIn ? 'base' : e.tier, standIn, file, cond, ok: ok || e === b.entry, why, n: this.precision(e.if), last };
    });
  },
  /** The picture for one show. key = rule id (+ '#' + frame) — the rare roll's seed. rare: false = screens (no rare roll).
      → { img, alt (the base, for a broken file), tier: 'base' | 'mood' | 'rare' | 'fixed', place, why } */
  pick(s, ref, { ctx = {}, date = s.calendar?.date || '', key = '', daypart = null, rare = true } = {}) {
    const place = this.place(ref);
    if (!place) return { img: ref, alt: null, tier: 'fixed', place: null, why: 'fixed file' };
    if (!ART_POOLS[place]) return { img: ART.FALLBACK, alt: null, tier: 'base', place, why: 'unknown place' };
    const st = this.st(s), b = this.base(place), vs = this.explain(s, place, { ctx, date, daypart });
    const unseen = e => st.artSeen[e.img] ? Date.parse(st.artSeen[e.img]) : -Infinity;
    const out = (e, tier, why) => ({ img: e.img, alt: e.img === b.img ? null : b.img, tier, place, why });
    // 2. rare
    const rares = vs.filter(e => e.tier === 'rare' && e.ok);
    if (rare && rares.length) {
      const gap = st.rareLast && isoDays(st.rareLast, date) < ART.RARE_GAP;
      const roll = seeded(date + '#art#' + key)();
      if (!gap && roll < ART.P_RARE) {
        const w = [...rares].sort((x, y) => unseen(x) - unseen(y) || (x.img < y.img ? -1 : 1))[0];
        return out(w, 'rare', `rare roll ${roll.toFixed(3)} < ${ART.P_RARE}`);
      }
    }
    // 3. mood: most leaves → longest unseen → seeded; 5. not the same twice in a row
    const moods = vs.filter(e => e.tier === 'mood' && e.ok);
    if (moods.length) {
      const rnd = seeded(date + '#artmood#' + place + '#' + key);
      const tie = Object.fromEntries(moods.map(e => [e.img, rnd()]));
      const order = [...moods].sort((x, y) => y.n - x.n || unseen(x) - unseen(y) || tie[x.img] - tie[y.img]);
      let w = order[0], why = `${order.length} fit · ${w.n} cond.`;
      if (w.img === st.artLast[place] && order.length > 1) { w = order[1]; why += ' · not twice in a row'; }
      return out(w, 'mood', why);
    }
    // 4. base
    return { img: b.img, alt: null, tier: 'base', place, why: b.entry ? (b.entry.tier === 'base' ? 'base' : 'stand-in base') : 'fallback' };
  },
  /** The journal of a picture really shown (cutscenes, dialogue backgrounds; screens are not logged). */
  seen(s, a, date = s.calendar?.date || '') {
    if (!a?.img || !date) return;
    const st = this.st(s);
    st.artSeen[a.img] = date;
    if (a.place) st.artLast[a.place] = a.img;
    if (a.tier === 'rare') st.rareLast = date;
    if (a.place) { st.artLog.push({ d: date, p: a.place, img: a.img, t: a.tier, why: a.why || '' }); if (st.artLog.length > ART.LOG_MAX) st.artLog.splice(0, st.artLog.length - ART.LOG_MAX); }
  },
  /** Screen backgrounds (Office / Tactics → @office, Squad / Table → @locker, Match → @pitch): picked once a day, no rare roll. */
  screens(s, date = s.calendar?.date || '') {
    const st = this.st(s);
    if (st.artDay?.d !== date) {
      const out = { d: date };
      for (const place of new Set(Object.values(ART.SCREENS))) out[place] = this.pick(s, '@' + place, { date, key: 'screen', rare: false }).img;
      st.artDay = out;
    }
    return st.artDay;
  },
};
