/* =========================================================
   v3.30 INHERITANCE — the story start in the game state.
   New game: phase 'intro' (state.intro.step: coach → cutscene → notebook → map) → 'wait' (16–20 Aug, no team: no squad
   routine, one seeded diary line a day) → 'draft' on the trial Saturday (calendar.trial, 21 Aug 2004) → 'calendar'.
   World generation and the Math.random order are untouched: the map re-draws the trial pool from a seeded stream only.
   ========================================================= */
GameState.PRE_SQUAD = ['intro', 'wait', 'draft', 'arrival'];   // v3.31: 'arrival' = the trial-day desk (the camp); 'draft' = a v3.30 save only
/** ?nointro (or window.YAM_SKIP_INTRO): tests skip NEW_COACH, the intro, the notebook and the map → straight to the trial-day draft. */
GameState.skipIntro = () => typeof window !== 'undefined' && (!!window.YAM_SKIP_INTRO || /[?&]nointro\b/.test(window.location?.search || ''));
/** v3.31.1 test hook: ?nointro&posters=SG|SM|GM → the two places of the map (else null = the default school + garages). */
GameState.testPosters = () => {
  const m = typeof window !== 'undefined' && /[?&]posters=([SGM]{2})\b/.exec(window.location?.search || '');
  if (!m) return null;
  const p = [...new Set([...m[1]].map(c => ({ S: 'school', G: 'garages', M: 'market' })[c]))];
  return p.length === POSTER.PICK ? p : null;
};
GameState.freshTut = (mode = 'newbie') => ({ mode: mode === 'veteran' ? 'veteran' : 'newbie', seen: {}, rules: {}, unlocked: [], log: [] });
/** Old saves and test games: every hint counts as seen (`legacy` also covers hint rows added by later versions). */
GameState.legacyTut = () => ({ mode: 'veteran', seen: Object.fromEntries(TUTORIAL_HINTS.map(h => [h.id, 'legacy'])), rules: {}, unlocked: [], log: [], legacy: true });
GameState.validTut = t => t && typeof t === 'object' && t.seen && typeof t.seen === 'object'
  ? { ...GameState.freshTut(t.mode), ...t, log: Array.isArray(t.log) ? t.log : [], unlocked: Array.isArray(t.unlocked) ? t.unlocked : [] } : null;
GameState.worldSeedOf = world => world.map(p => p.id + ':' + p.name).join(',');
/** The poster weight of one free kid for the chosen places (each factor ≥ MIN_W, the product too). */
GameState.posterWeight = (p, places) => {
  const f = x => Math.max(POSTER.MIN_W, x);
  let w = 1;
  if (places.includes('school')) w *= f(1 + POSTER.SCHOOL_K * (p.psych.discipline + p.tactical.decisions - 20));
  if (places.includes('garages')) w *= f(1 + POSTER.GARAGES_K * (p.physical.speed + p.technical.dribbling - p.psych.discipline - 10));
  if (places.includes('market') && p.wealth === 'poor') w *= POSTER.POOR_MULT;
  return Math.max(POSTER.MIN_W, w);
};
/** The trial pool after the map: WORLD.DRAFT_POOL kids drawn without repeats from the free agents, weighted by the places,
    stream seeded('poster#' + world + places). Twin pair 1 (both in the original pool) is always in; pair 2 stays out (elsewhere). */
GameState.posterPool = (world, pool0, places) => {
  const set = [...places].sort(), r = seeded('poster#' + GameState.worldSeedOf(world) + '#' + set.join('+'));
  const in0 = new Set(pool0), pair1 = world.filter(p => p.twinId && in0.has(p.id) && in0.has(p.twinId)), keep = new Set(pair1.map(p => p.id));
  const cand = world.filter(p => p.teamId === 'free_agent' && (!p.twinId || keep.has(p.id))).map(p => ({ p, w: GameState.posterWeight(p, set) }));
  const out = [];
  while (out.length < WORLD.DRAFT_POOL && cand.length) {
    let x = r() * cand.reduce((a, c) => a + c.w, 0), i = 0;
    while (i < cand.length - 1 && (x -= cand[i].w) > 0) i++;
    out.push(cand.splice(i, 1)[0].p.id);
  }
  for (const t of pair1) {
    if (out.includes(t.id)) continue;
    for (let i = out.length - 1; i >= 0; i--) if (!keep.has(out[i])) { out.splice(i, 1); break; }
    out.splice(Math.floor(r() * (out.length + 1)), 0, t.id);
  }
  return out;
};

const StoryMixin = {
  get noSquad() { return GameState.PRE_SQUAD.includes(this.phase); },
  /** NEW_COACH.EXE → the intro cutscene. */
  setCoach(first, last, mode) {
    first = String(first || '').trim().slice(0, 20); last = String(last || '').trim().slice(0, 20);
    if (this.phase !== 'intro' || !first || !last) return false;
    this.coach = { first, last };
    this.tut = GameState.freshTut(mode);
    this.intro = { step: 'cutscene' };
    this.save();
    return true;
  },
  introStep(step) { if (this.phase !== 'intro') return; this.intro = { step }; this.save(); },
  /** The district map: exactly POSTER.PICK places → the trial pool, state.poster, phase 'wait'. */
  applyPoster(places) {
    if (!this.draft || !GameState.PRE_SQUAD.includes(this.phase)) return false;
    const set = POSTER.PLACES.map(p => p.id).filter(id => places.includes(id));
    if (set.length !== POSTER.PICK) return false;
    this.draft.pool = GameState.posterPool(this.globalPlayers, this.draft.pool, set);
    this.draft.signed = [];
    this.poster = { places: set, date: this.calendar.date };
    return true;
  },
  finishMap(places) {
    if (this.phase !== 'intro' || !this.applyPoster(places)) return false;
    this.addDiary({ date: this.calendar.date, key: 'poster.diary', vars: { p: { places: this.poster.places } }, cls: 'ev' });
    this.phase = 'wait'; this.intro = null;
    this.save();
    return true;
  },
  /** 16–20 Aug: the day passes with no squad routine (no training, briefing, KASSA, events) — one seeded "waiting" line.
      Returns false when the trial day has come (phase → 'arrival', v3.31). */
  waitDay() {
    if (this.phase !== 'wait') return false;
    const date = this.calendar.date, trial = this.calendar.trial;
    if (date < trial) {
      this.away ||= [];   // the lines also wait in "While you were away"
      const k = 1 + Math.floor(seeded('wait#' + date + '#' + GameState.worldSeedOf(this.globalPlayers))() * POSTER.WAIT_LINES);
      this.addDiary({ date, key: 'wait.' + k, cls: 'ev' });
      this.calendar.date = isoAdd(date, 1);
    }
    if (this.calendar.date >= trial) { this.calendar.date = trial; this.enterArrival(); }   // v3.31: the camp arrival (was the draft)
    this.save();
    return this.phase === 'wait';
  },
  /** ?nointro: coach "Test Coach", veteran (no hints), posters at the school + garages, the trial-day arrival (v3.31; was the draft). */
  skipToTrial() {
    this.coach = { first: 'Test', last: 'Coach' };
    this.tut = GameState.legacyTut();
    this.applyPoster(GameState.testPosters() || ['school', 'garages']);   // v3.31.1: ?posters=SM (test/policy.js --posters) — S school, G garages, M market
    this.calendar.date = this.calendar.trial;
    this.intro = null;
    this.enterArrival();
  },
  coachName() { return this.coach ? `${this.coach.first} ${this.coach.last}` : ''; },
};
Object.defineProperty(GameState.prototype, 'noSquad', Object.getOwnPropertyDescriptor(StoryMixin, 'noSquad'));
for (const k of Object.keys(StoryMixin)) if (k !== 'noSquad') GameState.prototype[k] = StoryMixin[k];
