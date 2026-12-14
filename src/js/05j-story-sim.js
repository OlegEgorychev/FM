/* =========================================================
   v3.34 "Rehearsal" — StorySim: the story rules replayed over an exported chronicle, day by day (spec claude/spec-v3.34-repeticiya.md
   §2 part 6). tools/story-editor.html loads this file (and 11q) to answer "what would have fired, and when" without playing the season.
   It drives the REAL runtime (StoryRules, 11q: triggers, repeat, cast, conditions, queue, day limits, schedule / rule.done chains)
   on a stand-in state — no second copy of the rule logic:
     - game facts = the weekly snapshot (story.snaps, written every Monday, + the export's own) — between two snapshots the last one;
       date / weekday / month and the league form (md, act, streaks, goals) are recomputed from the date and the chronicle's match.end;
     - kid facts = the snapshot's kids; kid.injuriesSeason from the chronicle, kid.story.* from story.found (by date);
     - pair facts from the chronicle (the last pair.band entry, clashes, their cause);
     - story-internal effects (flag, count, schedule) are real; morale / bond / rep / money change nothing here (their facts come from
       the snapshots); a dialogue ends with no $choice; cutscenes play at the end of their day. Approximate on purpose (the editor says so).
   No RNG of its own; nothing here touches a GameState.
   ========================================================= */
const StorySim = {
  SNAPS_MAX: 60,
  /** Chronicle entries the sim does not replay: the real game's own rule.done (the sim makes its own), dialogue answers of rules. */
  skip: e => e.t === 'rule.done' || (e.t === 'event.choice' && typeof e.event === 'string' && e.event.startsWith('sr:')),
  /** The snapshots of an export, oldest first (the export's own facts = the last one if it has no snapshot list). */
  snapsOf(exp) {
    const list = [...(exp?.story?.snaps || []), ...(exp?.now ? [exp.now] : [])].filter(x => x && typeof x.d === 'string' && x.f && typeof x.f === 'object');
    if (!list.length && exp?.facts && exp?.date) list.push({ d: exp.date, f: exp.facts, kk: [], k: {} });
    const start = exp?.seasonStart || exp?.chron?.[0]?.d;   // this season only (story.snaps outlives a season in old saves)
    return (start ? list.filter(x => x.d >= start || x === list.at(-1)) : list).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  },
  /** The league form from match.end entries (non-friendly), like GameState.leagueForm(). */
  form(chron) {
    const res = [], out = { res, gf: 0, ga: 0, md: 0 };
    for (const e of chron) if (e.t === 'match.end' && !e.friendly) { res.push(e.res); out.gf += +e.gf || 0; out.ga += +e.ga || 0; out.md++; }
    return out;
  },
  streak: (res, ok) => { let n = 0; for (let i = res.length - 1; i >= 0 && ok(res[i]); i--) n++; return n; },

  /** exp = DEBUG → STORY → Export chronicle (.json). rules = the rule list to test (the editor's). Returns the report. */
  run(exp, { rules, R0 = (typeof StoryRules !== 'undefined' ? StoryRules : null), maxDays = 400 } = {}) {
    if (!R0) throw new Error('StorySim needs StoryRules (11q)');
    const warnings = [], chronAll = (Array.isArray(exp?.chron) ? exp.chron : []).filter(e => e && typeof e.d === 'string' && typeof e.t === 'string');
    const snaps = this.snapsOf(exp), found = Array.isArray(exp?.story?.found) ? exp.story.found : [];
    if (!chronAll.length) warnings.push('the chronicle is empty');
    if (snaps.length <= 1) warnings.push('no weekly snapshots (a save from before v3.34): every day uses the export\'s own facts');
    const from = [chronAll[0]?.d, snaps[0]?.d].filter(Boolean).sort()[0], to = [exp?.date, chronAll.at(-1)?.d].filter(Boolean).sort().at(-1);
    if (!from || !to) return { from: null, to: null, days: 0, fires: [], byRule: {}, never: [], gameOver: null, warnings: [...warnings, 'nothing to replay'] };
    if (snaps[0] && snaps[0].d > from) warnings.push(`before the first snapshot (${snaps[0].d}) the facts come from it`);
    const byDay = {};
    for (const e of chronAll) (byDay[e.d] ||= []).push(e);

    // ---------- the stand-in state ----------
    const BANDV = Object.fromEntries((typeof BOND !== 'undefined' ? BOND.BANDS : []).map((b, i, a) => [b.key, i ? Math.round((b.min + a[i - 1].min) / 2) : b.min + 10]));
    let snap = snaps[0] || { d: from, f: {}, kk: [], k: {} }, si = 0, kids = [];
    const kidObj = {};
    const kidVal = (id, key) => { const i = (snap.kk || []).indexOf(key), v = snap.k?.[id]; return i >= 0 && Array.isArray(v) ? v[i] : null; };
    const s = {
      calendar: { date: from }, season: exp?.season ?? null, chronicle: [],
      story: { fired: {}, flags: {}, counts: {}, queue: [], sched: [], said: {}, hurt: {}, day: null, monthPending: null, today: null, found: [], siftNote: null,
        roles: { ...(exp?.story?.roles || {}) }, rolesSeason: exp?.story?.rolesSeason ?? null, snaps: [] },
      bonds: {},
      get squad() { return kids; },
      player(id) { return kids.find(p => p.id === id) || null; },
      get duties() { return { captain: kids.find(p => kidVal(p.id, 'kid.isCaptain'))?.id || null }; },
      seasonStartDate: () => (exp?.seasonStart || from),
      facts() {
        const f = { ...snap.f }, d = this.calendar.date, x = StorySim.form(this.chronicle);
        Object.assign(f, { date: d, weekday: weekKey(d), month: Number(d.slice(5, 7)), md: x.md, 'form.goalsFor': x.gf, 'form.goalsAgainst': x.ga,
          'form.winStreak': StorySim.streak(x.res, r => r === 'W'), 'form.lossStreak': StorySim.streak(x.res, r => r === 'L'),
          'form.unbeaten': StorySim.streak(x.res, r => r !== 'L'), 'form.lossesLast4': x.res.slice(-4).filter(r => r === 'L').length });
        if ('act' in f) f.act = 1 + STORY_RT.ACT_MD.filter(m => x.md >= m).length;
        return f;
      },
      factOf(id, key) {
        if (!this.player(id)) return null;
        if (key === 'kid.injuriesSeason') return this.chronicle.filter(e => e.t === 'kid.injury' && e.kid === id).length;
        if (key.startsWith('kid.story.')) { const p = key.slice(10), d = this.calendar.date; return found.some(f => f.id === p && f.who?.includes(id) && f.d <= d); }
        if (key === 'kid.role') { const r = this.story.roles || {}; return Object.keys(r).find(x => r[x] === id) || 'none'; }
        return kidVal(id, key);
      },
      pairFact(a, b, key) {
        if (!a || !b || a === b) return null;
        const mine = e => e.a === a && e.b === b || e.a === b && e.b === a;
        if (key === 'pair.band') return [...this.chronicle].reverse().find(e => e.t === 'pair.band' && mine(e))?.band || 'neutral';
        if (key === 'pair.clashes') return this.chronicle.filter(e => (e.t === 'pair.clash' || e.t === 'pair.fight') && mine(e)).length;
        if (key === 'pair.cause') return [...this.chronicle].reverse().find(e => (e.t === 'pair.clash' || e.t === 'pair.fight') && mine(e) && e.cause)?.cause || 'none';
        return null;
      },
      bondV(a, b) { return BANDV[this.pairFact(a, b, 'pair.band')] ?? 0; },
      fact(key, of = null) {   // = GameState.fact on the stand-ins
        if (key.startsWith('kid.')) return this.factOf(of, key);
        if (key.startsWith('pair.')) return Array.isArray(of) ? this.pairFact(of[0], of[1], key) : null;
        const st = this.story;
        if (key.startsWith('flag.')) return !!st.flags[key.slice(5)];
        if (key.startsWith('count.')) return Number(st.counts[key.slice(6)]) || 0;
        if (key.startsWith('said.')) return !!st.said[key.slice(5)];
        const m = /^rule\.(.+)\.(fired|daysAgo)$/.exec(key);
        if (m) { const ds = st.fired[m[1]] || []; return m[2] === 'fired' ? ds.length : ds.length ? isoDays(ds.at(-1), this.calendar.date) : -1; }
        const f = this.facts();
        return key in f ? f[key] : undefined;
      },
      signal(type, ctx = {}) {
        if (!type.startsWith('time.')) this.chronicle.push({ d: this.calendar.date, t: type, ...ctx });
        R.onSignal(this, type, ctx);
      },
      addDiary() {}, addClue() {}, addBond() {}, addRep() {}, addMoney() {},
    };
    const useSnap = d => {
      while (si + 1 < snaps.length && snaps[si + 1].d <= d) si++;
      if (snaps[si] && snaps[si] !== snap) snap = snaps[si];
      kids = Object.keys(snap.k || {}).map(id => {
        const p = kidObj[id] ||= { id, available: true, absentToday: false, dyn: { morale: 50 } };
        p.injuryDays = kidVal(id, 'kid.injured') ? 1 : 0; p.dyn.morale = kidVal(id, 'kid.morale') ?? p.dyn.morale; p.benchStreak = kidVal(id, 'kid.benchStreak') || 0;
        return p;
      });
    };

    // ---------- the runtime, instrumented ----------
    const R = Object.create(R0);
    R.rules = Array.isArray(rules) ? rules : R0.rules; R._index = null;
    const rep = {}, fires = [], one = id => rep[id] ||= { fired: [], seen: 0, limit: [], dropped: [], why: null, last: null };
    let marking = false, gameOver = null;
    R.note = (st, r) => {};   // the line itself is not shown here
    R.mark = function (st, q) { marking = true; R0.mark.call(this, st, q); marking = false; one(q.id).fired.push(st.calendar.date); fires.push({ d: st.calendar.date, id: q.id, kind: q.kind }); };
    R.drop = function (st, q) { if (!marking && st.queue.includes(q)) one(q.id).dropped.push(s.calendar.date); R0.drop.call(this, st, q); };
    R.morning = function (st0, date) {
      const before = s.story.queue.slice();
      R0.morning.call(this, st0, date);
      for (const q of before) if (!s.story.queue.includes(q)) one(q.id).dropped.push(date);
    };
    R.consider = function (st0, r, type, ctx, date, targeted = false) {
      const fit = this.triggerFits(r, type, ctx, date, targeted);
      const ok = R0.consider.call(this, st0, r, type, ctx, date, targeted);
      if (fit.ok) {
        const x = one(r.id); x.seen++; x.last = date;
        if (!ok && !(x.fired.length)) {   // the newest reason it did not queue (kept for rules that never fire)
          const e = this.explain(s, r, { ...ctx, ...(fit.fallback ? { fallback: true } : {}) }), c = e.conds.find(c => c.ok === false && !/^(ALL|ANY|NOT)$/.test(c.text));
          x.why = { d: date, text: s.story.queue.some(q => q.id === r.id) ? 'already queued' : !e.repeat.ok ? `repeat: ${e.repeat.kind} (${e.repeat.why})`
            : !e.castOk ? `cast: slot ${e.cast.find(k => k.who == null)?.slot} is empty` : c ? `${c.text} → ${c.actual}` : 'conditions' };
        }
      }
      return ok;
    };

    // ---------- day by day ----------
    let days = 0;
    for (let d = from; d <= to && days < maxDays; d = isoAdd(d, 1), days++) {
      s.calendar.date = d; s.story.day = d; useSnap(d);
      R.onSignal(s, 'time.date', { date: d });
      if (weekKey(d) === 'mon') R.onSignal(s, 'time.week', { week: d });
      if (d.slice(8) === '01') R.onSignal(s, 'time.month', { month: Number(d.slice(5, 7)) });
      for (const e of byDay[d] || []) {
        if (this.skip(e)) continue;
        const { d: _d, t, ...ctx } = e;
        s.chronicle.push(e);
        R.onSignal(s, t, ctx);
      }
      for (let q; (q = R.nextScene(s));) {
        R.mark(s, q);
        const end = R.finish(s, q, { scene: true });
        if (end) { gameOver = { d, id: q.id, ending: end }; break; }
      }
      const st = s.story, t = st.today || { scenes: 0, notes: 0 };
      for (const q of st.queue) {
        const full = q.kind === 'scene' ? t.scenes >= STORY_RT.MAX_SCENES_DAY : t.notes >= STORY_RT.MAX_NOTES_DAY;
        if (full && one(q.id).limit.at(-1) !== d) one(q.id).limit.push(d);
      }
      if (gameOver) break;
    }
    if (days >= maxDays) warnings.push(`stopped after ${maxDays} days`);
    const ids = R.rules.map(r => r.id);
    for (const id of ids) one(id);
    const never = ids.filter(id => !rep[id].fired.length).map(id => {
      const r = R.rules.find(x => x.id === id), x = rep[id];
      return { id, trigger: r.trigger?.type || '?', seen: x.seen, why: x.seen ? (x.why?.text || (x.limit.length ? 'day limit' : x.dropped.length ? 'queued, then dropped' : '?')) : `trigger ${r.trigger?.type} never came`, d: x.why?.d || x.last };
    });
    return { from, to: s.calendar.date, days, fires, byRule: rep, never, gameOver, warnings };
  },
};
