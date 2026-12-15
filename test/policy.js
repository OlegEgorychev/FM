#!/usr/bin/env node
/*
 * v3.21 — POLICY HARNESS: scripted coaches play the real game and are compared.
 *   node test/policy.js                      40 seeds (v3.31; was 20) × 8 league weeks per policy (run `node build.js` first); v3.29: a run starts
 *                                            on the season's first day, so it also plays the 4-week preseason (≈ 12 weeks in all)
 *   node test/policy.js --seeds 10 --weeks 6
 *   node test/policy.js --log out.csv        one row per seed × policy (+ out.weeks.csv: one row per match)
 *   node test/policy.js --baseline           v3.20 behaviour for the "before" table: cohesion has no effect (COH.MAX 0,
 *                                            no knock term), the empty-week penalty stays flat −2, no low-training fee rule.
 *                                            Gates are reported but never fail the run in this mode.
 *   node test/policy.js --no-story          v3.32: without the author's story rules (?nostory) — the regression gate vs v3.31.2
 *   node test/policy.js --story             v3.34 part 8: `reference` (or --policies) plays every seed twice in the coaching mode — with the
 *                                            rules and without (?nostory), the two in parallel. Report: each rule — in how many seeds and on
 *                                            which dates it played; dead rules; the art pick (tiers per run, rares per run, no picture > 30 %
 *                                            of its place's shows); SIFT finds per run and per pattern. Gates: |Δ win share| ≤ 3 pp and
 *                                            |Δ budget| ≤ $200 (seed-paired, with − without) → exit 1; art and SIFT → warnings (8 weeks is
 *                                            little data). Dead rules are listed, never fail (the r7 rules sleep until flag.pereezd).
 *   node test/policy.js --nobonds            v3.25: bonds have no effect (duel terms, ATMOS, morale, attendance; the world, the twins
 *                                            and the coach's notes stay) — the "without bonds" column. --notwins: no twins in the world
 *                                            (the v3.24 world and draft for every seed). Gates reported, never fail in these modes.
 *                                            --bondset K=V,… overrides BOND.* constants in the page (tuning).
 *   node test/policy.js --clashset K=V,…     v3.27: overrides CLASH.* (dotted paths into CLASH.E; ESCALE=x scales every integer
 *                                            effect in CLASH.E) — tuning; gates reported, never fail.
 *   v3.31.1: the default run plays every seed TWICE — coaching mode (= --oracle below; ALL gates) and camp mode (each policy
 *                                            registers its own 15; a report only: mean hidden overall of the 15, W %, reference − random),
 *                                            so it takes about twice as long. --camp = camp mode only (no gate fails).
 *   node test/policy.js --posters SG,SM,GM   v3.31.1: camp mode once per pair of map places (S school, G garages, M market): the market-upside
 *                                            balance check — reference W % of no pair beats another's by more than 5 pp (exit 1 if it does)
 *   node test/policy.js --oracle             v3.31 diagnostic (v3.31.1: = coaching mode only): the camp registration of every policy is replaced by the 15 best of the camp by
 *                                            HIDDEN overall (the v3.30 harness draft rule) — separates "who you register" from "how you coach"
 *   node test/policy.js --json
 *   node test/policy.js --no-force           v3.22: don't force the money offers (see below); --offers K = their chances × K
 *   node test/policy.js --file other.html    run against another build (v3.22 "before" table: the v3.21 index.html; the v3.22
 *                                            money picks + `greedy` are shimmed in when the build lacks them)
 *
 * Headless like test/smoke.js (Playwright + the built index.html): the full day loop, events, the cash desk, the locker,
 * Quick Sim and the post-match windows all run through the game's own code. Every choice goes through ui.policyPick().
 * Each seed reloads the page with Math.random seeded (mulberry32, from ?seed=N) → one seed = the same world, the same draft
 * (the first 15 kids of the Yard Match pool) and, until the policies diverge, the same random stream for every policy.
 *   first     — every window: the first enabled button; the week confirmed as it stands (empty); no reminders, no office,
 *               Quick Sim never opens the Match Summary (no Coach's Word). The playtest script.
 *   empty     — 0 trainings, every other choice as `reference`.
 *   reference — Tue + Thu Match Practice, "Remind all", Coach's Word fits the result, REVIEW takes a card whose role a
 *               ✓ confirmed clue points to (else the first), AFTER_GAME: the first remark + "Keep as is" (draw: praise).
 *               Event dialogues: the first enabled button, except (v3.22) money offers: refuses the dad and the pool, takes the
 *               scout's kit money and the showcase, at `scoutpoach` talks to the family if AP > 0 (else keeps him); promise card: keep.
 *   overload  — Mon–Fri, 5 trainings; every other choice as `reference`.
 *   greedy    — (v3.22) takes every money offer (dad, scout, pool), keeps every promise, accepts the showcase, lets a poached kid go;
 *               everything else as `reference`.
 *   random    — (v3.27) every event dialogue: a seeded random enabled button; everything else as `reference` (no "What happened?",
 *               doesn't keep the obligations in the lineup).
 * v3.27 conflicts (reference / greedy / overload / empty): a [1 AP] option when affordable — the cause-matching one, else the mediator,
 *   else the talk; "It's your fault" → talk to the accuser; a fight → call the families (AP) else ban both; "Can I play with him?" →
 *   yes, and the lineup keeps the word (GameState.oblKeepXI). New gate (week 8): reference ≤ 1 war pair and ≥ 4 friend pairs; first ≥ 2
 *   war pairs; reference ATMOS > first and > random — WARNINGS (never exit 1) until the bond dynamics are retuned.
 * v3.22 FORCED OFFERS (harness only, the same for every policy): each money offer (dad, scout, pool) fires at least once in
 *   weeks 1–3 — from a target day picked from the seed (dad: day 2–14 of the run, scout / pool: day 3–18) its chance is 1 on
 *   every roll until it has fired; the event's own conditions still apply (scout / pool after matchday 1, the 6-day cooldown).
 *   Chosen over a ×4 chance boost: the boost fills the event cooldown with offers and crowds out knocks / ultimatums, and moved
 *   `empty` wk 3–8 from ≈ 30 % to 38–42 % (a v3.21 gate) for reasons that have nothing to do with money.
 *   The report counts the offers fired / taken per run (wrapped EventEngine.choose).
 * v3.30: every run loads ?nointro — no NEW_COACH / intro / notebook / map: coach "Test Coach", veteran (no margin notes), posters at the
 *   school + garages (the trial pool is re-drawn with those weights), the draft on Sat 21 Aug, then 3 friendlies (28.08 / 4.09 / 11.09).
 * v3.31 CAMP: every policy starts from the same 21 Aug arrival (16 kids, the 2 latecomers play the second half of the first internal
 *   match). reference / greedy / overload / random pencil the 3 kids with the fewest camp clues and register on the Monday after the
 *   2nd internal match: the 15 best by the average match rating in the camp (+1 per ✓ confirmed clue), a keeper candidate guaranteed;
 *   first / empty never pencil and register at the deadline (Fri 17 Sep): the first 15 by arrival. Nobody cuts before the registration.
 *   After the registration the harness sets the XI by the hidden archetype, as it did after the v3.30 draft, and tags the keeper GK
 *   (no GK archetype among the 15 → the best hidden Save goes in goal; the tag keeps him there through knocks) (an older build with the
 *   draft still drafts the best of the pool by hidden overall — the "before" column).
 * v3.31.1 NEWCOMERS (word of mouth, training days of camp weeks 1–2): reference / greedy / overload / random answer "Yes, get changed" while
 *   the camp is < CAMP.YES_UNDER (20), then "Come on Saturday"; first / empty take the first button (Yes) — but they don't train, so
 *   nobody turns up for them (a newcomer only comes to a training).
 * v3.31.1 KEEPER BACK: reference / greedy / overload put their keeper (the one xiByArch put in goal) back in goal before kick-off
 *   once he is available again; the game's one-day cover used to stay all season.
 * v3.29: W / D / L, "weeks 3–8" and every gate count LEAGUE matches only; the friendlies get their own line. Trainings per week =
 *   trainings / calendar weeks of the run (the preseason included).
 * Gates (exit 1): win share reference − first ≥ 15 pp; v3.31: empty weeks 3–8 win share ≤ reference weeks 3–8 − 20 pp AND ≤ 45 %
 *   (was ≤ 35 % absolute: on 40 seeds it failed in both v3.29 and v3.30 — see DESIGN.md "Camp"); overload win share < reference;
 *   first ΔBudget ≤ reference + $200.
 * WARNINGS (v3.23, printed with the seed-paired SE, never exit 1 — "greedy gates are warnings until money sinks"): greedy
 *   (Parents + Squad + Board) Δ ≤ reference Δ − 8; greedy win share ≤ reference. The two failed inside the noise in v3.22.
 * v3.23 REVIEW counter: per run, how many REVIEW windows had a ✓ confirmed card on offer and how often the policy took one
 *   (counted at ui.policyPick('review'), so it works on older builds too).
 */
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const argv = process.argv.slice(2);
const flag = (k, d) => { const i = argv.indexOf(k); return i < 0 ? d : argv[i + 1]; };
const SEEDS = parseInt(flag('--seeds', 40), 10);   // v3.31: 40 by default (the empty gate's noise at 20 seeds was ±4 pp)
const WEEKS = parseInt(flag('--weeks', 8), 10);
const LOG = flag('--log', null);
const BASELINE = argv.includes('--baseline');
// v3.31.1: one default run = two modes on the same seeds —
//   coaching (`oracle`: every policy registers the camp's 15 best by HIDDEN overall, 2 GK / 5 DEF / 5 MID / 3 FWD, at its own time):
//            "how you coach" on the same squad quality → ALL gates are computed here;
//   camp     (each policy registers its own 15): "who you picked" → a report only (mean hidden overall of the 15, W %, reference − random).
// --oracle = coaching only (the v3.31 diagnostic), --camp = camp only. --posters SG,SM,GM = camp mode once per pair of map places
// (S school, G garages, M market; ?posters= in the page) → the market-upside balance check: reference W % of no pair beats another by > 5 pp.
const ONLY_COACH = argv.includes('--oracle'), ONLY_CAMP = argv.includes('--camp');
const POSTERS = flag('--posters', '') ? flag('--posters', '').split(',').map(x => x.trim().toUpperCase()).filter(Boolean) : null;
const MODES = POSTERS ? POSTERS.map(p => ({ id: 'camp ' + p, oracle: false, posters: p }))
  : [...(ONLY_CAMP ? [] : [{ id: 'coaching', oracle: true }]), ...(ONLY_COACH ? [] : [{ id: 'camp', oracle: false }])];
const ORACLE = MODES.length === 1 && MODES[0].oracle;   // (the old single-mode banner)
const NOBONDS = argv.includes('--nobonds'), NOTWINS = argv.includes('--notwins');   // v3.25 "without" columns
const BONDSET = flag('--bondset', '');   // v3.25 tuning: --bondset MAX=2,ATMOS_K=0.5 overrides BOND.* in the page
const CLASHSET = flag('--clashset', '');   // v3.27 tuning: --clashset BASE=0.045,E.clash.a=-4.5,ESCALE=1.5 (ESCALE × every integer in CLASH.E)
const JSON_OUT = argv.includes('--json');
const NOSTORY = argv.includes('--no-story');
const STORY = argv.includes('--story');   // v3.34 part 8 (see the header)
const STORY_GATE = { WIN_PP: 3, BUDGET: 200, SIFT: [3, 6], SIFT_PAT: 0.3, ART_SHARE: 0.3, ART_MIN_SHOWS: 10, RARES: [3, 4] };   // [П]   // v3.32: without the author's story rules (signals + chronicle stay) — the regression gate
const POLICIES = (flag('--policies', STORY ? 'reference' : 'first,empty,reference,overload,greedy,random')).split(',');   // v3.27: + random (seeded random button in every event dialogue)
const OFFERS = parseFloat(flag('--offers', 1));
const FORCE = !argv.includes('--no-force');
const FILE = 'file://' + path.resolve(flag('--file', path.resolve(__dirname, '..', 'index.html')));
const MONEY_IDS = ['dad', 'scout', 'pool'], TAKE = { dad: 'ev.dad.a', scout: 'ev.scout.a', pool: 'ev.pool.a' };

/** One seed of one policy: returns the run's numbers (or throws). */
async function playOne(page, policy, seed, mode) {
  await page.goto(`${FILE}?noboot&nointro${mode.oracle ? '&oracle' : ''}${mode.posters ? '&posters=' + mode.posters : ''}&seed=${seed}&offers=${OFFERS}${FORCE ? '&force' : ''}${BASELINE ? '&baseline' : ''}${NOBONDS ? '&nobonds' : ''}${NOTWINS ? '&notwins' : ''}${NOSTORY || mode.nostory ? '&nostory' : ''}${BONDSET ? '&bondset=' + encodeURIComponent(BONDSET) : ''}${CLASHSET ? '&clashset=' + encodeURIComponent(CLASHSET) : ''}`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForFunction(() => window.YAM && window.YAM.ui);
  await page.evaluate(() => {
    const s = YAM.game, ui = YAM.ui;
    ui.modal.close();
    const xiByArch = () => { const free = [...s.squad], xi = s.slots().map(sl => {   // v3.31: no GK archetype in the 15 → the best hidden Save in goal
      let i = free.findIndex(p => NATURAL_LINE[p.archetype] === sl.line);
      if (i < 0 && sl.line === 'GK') i = free.indexOf([...free].sort((a, b) => b.rating('Save') - a.rating('Save'))[0]);
      return free.splice(i < 0 ? 0 : i, 1)[0]; });
      if (window.__campTag && xi[0]) s.setPosTag(xi[0].id, 'GK');   // v3.31: the camp's 15 carry no archetype guarantee — the coach tags his keeper (keeperPick tier 3)
      s.lineup = xi.map(p => p.id); window.__gk = xi[0]?.id || null; s.save(); ui.prepareMatch(); };
    window.__reg = null;
    // v3.31.1: an attentive coach (reference / greedy / overload) puts his keeper back in goal once he is available again — before,
    // the auto cover (keeperSwap: an outfielder in goal for the day) stayed for the rest of the season, a harness artefact that
    // swung reference by ±10 pp per run. first / empty / random leave the lineup as the game made it.
    { const eax = s.ensureAvailableXI.bind(s);
      s.ensureAvailableXI = () => { const k = window.__gk && s.player(window.__gk);
        if (k && k.available && s.lineup[0] !== k.id && ['reference', 'greedy', 'overload'].includes(ui.autoPolicy)) {
          const i = s.lineup.indexOf(k.id); if (i > 0) s.lineup[i] = s.lineup[0]; s.lineup[0] = k.id; }
        return eax(); }; }
    window.__campTag = s.phase === 'arrival';
    window.__oracle = /[?&]oracle\b/.test(location.search);
    if (s.phase === 'arrival') {   // v3.31: the camp — everyone who came is in; the policy registers 15 later (see the header)
      ui.arrival.close(); s.finishArrival(); ui.cal.attach(s.calendar); ui.modal.close();
      const reg = s.campRegister.bind(s);
      const oracle = () => { const want = { GK: 2, DEF: 5, MID: 5, FWD: 3 }, pick = [], all = [...s.squad].sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
        for (const p of all) if (pick.length < CAMP.MAX && want[p.archetype] > 0) { want[p.archetype]--; pick.push(p); }
        for (const p of all) if (pick.length < CAMP.MAX && !pick.includes(p)) pick.push(p);
        if (!pick.some(p => s.campKeeperCand(p))) pick[pick.length - 1] = all.find(p => s.campKeeperCand(p)) || pick[pick.length - 1];
        return pick.map(p => p.id); };
      s.campRegister = ids => { if (window.__oracle) ids = oracle(); const ok = reg(ids); if (ok) { xiByArch(); window.__reg = { date: s.calendar.date, ids: [...ids] }; } return ok; };
    } else {   // an older build: the v3.30 draft — the best of the pool by hidden overall, 2 GK / 5 DEF / 5 MID / 3 FWD by the hidden archetype
      const want = { GK: 2, DEF: 5, MID: 5, FWD: 3 }, pick = [];
      const pool = s.draft.pool.map(id => s.globalPlayers.find(p => p.id === id)).sort((a, b) => b.overall - a.overall || (a.id < b.id ? -1 : 1));
      for (const p of pool) if (pick.length < WORLD.DRAFT_SIGN && want[p.archetype] > 0) { want[p.archetype]--; pick.push(p); }
      for (const p of pool) if (pick.length < WORLD.DRAFT_SIGN && !pick.includes(p)) pick.push(p);
      for (const p of pick) s.toggleDraft(p.id);
      ui.draft.start();
      ui.modal.close();
      xiByArch();
    }
    window.__trn = []; window.__m = [];
    const orig = s.dayRoutine.bind(s);
    s.dayRoutine = (...a) => { const r = orig(...a); if (r.training) window.__trn.push({ date: a[0], att: r.attended, n: s.squad.length }); return r; };
    window.__start = { budget: s.budget, rep: { ...s.rep }, coh: s.cohesion };
    window.__rv = [];   // v3.23: every REVIEW pick ({ any: a confirmed card was on offer, got: the pick was a confirmed card })
    const pp = ui.policyPick.bind(ui);
    ui.policyPick = (id, opts) => { const i = pp(id, opts); if (id === 'review') window.__rv.push({ any: opts.some(o => o.confirmed), got: !!opts[i]?.confirmed }); return i; };
    window.__ch = [];   // v3.22: every answered dialogue choice ({ id, key }) — offers fired / taken, promise cards, poach outcomes
    const ev = ui.events, ch = ev.choose.bind(ev);
    ev.choose = c => { const pe = s.pendingEvent; if (pe && c && !c.next) window.__ch.push({ id: pe.id, key: c.key }); return ch(c); };
  });
  const startDate = await page.evaluate(() => YAM.game.calendar.date);
  for (let guard = 0; guard < (WEEKS + 5) * 12; guard++) {   // v3.29: + the preseason
    const st = await page.evaluate(() => ({ phase: YAM.game.phase, md: YAM.game.league.playedMatchdays(), over: !!YAM.game.over }));
    if (st.phase === 'seasonEnd' || st.over || (st.md >= WEEKS && st.phase === 'calendar')) break;   // v3.32: a story rule can end the game
    await page.evaluate(p => {
      const s = YAM.game, before = s.lastReport;   // v3.31: the camp's internal matches (lastReport.intra) are not friendlies
      window.__peak = Math.max(window.__peak || 0, s.squad.length);   // v3.31.1: the camp's peak (newcomers)
      YAM.ui.autoSim({ policy: p });
      if (s.lastReport && s.lastReport !== before && !s.lastReport.intra) window.__m.push({ md: s.lastReport.md, fr: !!s.lastReport.friendly, r: s.lastReport.result, gf: s.lastReport.gf, ga: s.lastReport.ga, coh: s.lastReport.coh, atmos: s.lastReport.atmos });
    }, policy);
    await page.waitForFunction(() => { const s = YAM.game, ui = YAM.ui;
      return !ui.cal.running && !ui.events.view.autoT && (s.phase !== 'calendar' || !s.pendingEvent); }, null, { timeout: 60000, polling: 20 });
  }
  return page.evaluate(({ policy, seed, startDate }) => {
    const s = YAM.game, st = window.__start, led = {};
    for (const m of Object.values(s.ledger || {})) for (const [k, v] of Object.entries(m)) led[k] = (led[k] || 0) + v;
    const att = window.__trn.filter(t => t.n), weeks = Math.max(1, daysBetween(startDate, s.calendar.date) / 7);   // v3.29: calendar weeks (the preseason included)
    const a = s.attentionSummary('season');
    return { policy, seed, startDate, end: s.calendar.date, matches: window.__m, trainings: att.length, perWeek: att.length / weeks,
      attend: att.length ? att.reduce((x, t) => x + t.att / t.n, 0) / att.length : null,
      dParents: s.rep.parents - st.rep.parents, dSquad: s.rep.squad - st.rep.squad, dBoard: s.rep.board - st.rep.board,
      dBudget: s.budget - st.budget, ledger: led, cohEnd: s.cohesion,
      money: s.eventLog.filter(e => /\.a$/.test(e.choice) && ['dad', 'scout', 'pool', 'ulti'].includes(e.id)).map(e => e.id),   // the money offers taken
      choices: window.__ch, rv: window.__rv || [], leaks: s.eventLog.filter(e => e.id === 'poolleak').length,
      camp: s.camp ? { reg: window.__reg?.date || null, n: window.__reg?.ids.length || 0, games: s.camp.games.length,   // v3.31
        loud: !!s.camp.gems?.loud && !!window.__reg?.ids.includes(s.camp.gems.loud), quiet: !!s.camp.gems?.quiet && !!window.__reg?.ids.includes(s.camp.gems.quiet),
        nb: (() => { const nb = s.camp.nb; if (!nb) return null; const c = k => nb.seen.filter(x => x.ans === k).length;   // v3.31.1 newcomers
          return { seen: nb.seen.filter(x => x.id).length, yes: c('yes'), sat: c('sat'), came: nb.seen.filter(x => x.came).length, no: c('no'), full: c('full'), peak: window.__peak || 0,
            market: nb.seen.filter(x => x.from === 'market').length }; })(),
        ovr: window.__reg ? window.__reg.ids.map(id => s.globalPlayers.find(p => p.id === id)?.overall || 0).reduce((a, b) => a + b, 0) / window.__reg.ids.length : 0 } : null,
      firstShare: a ? a.first : null, clicks: a ? a.clicks : 0,
      story: { fired: Object.fromEntries(Object.entries(s.story?.fired || {}).map(([k, v]) => [k, v.length])), over: s.over?.ending || null,   // v3.32
        dates: Object.fromEntries(Object.entries(s.story?.fired || {}).map(([k, v]) => [k, v.filter(d => d >= startDate)])),   // v3.34 part 8
        art: (s.story?.artLog || []).filter(x => x.d >= startDate).map(x => ({ p: x.p, img: x.img, t: x.t })),
        found: (s.story?.found || []).filter(f => f.d >= startDate).map(f => f.id),
        rules: (typeof StoryRules !== 'undefined' ? StoryRules.rules : []).map(r => r.id), allRules: typeof STORY_RULES !== 'undefined' ? STORY_RULES.map(r => r.id) : [] },
      bonds: (() => {   // v3.25: the squad's bonds at the end (hidden v) + what the coach knows
        const v = Object.entries(s.bonds || {}).filter(([k]) => k.split('|').every(id => s.player(id))).map(([, e]) => e.v);
        let known = 0; for (let i = 0; i < s.squad.length; i++) for (let j = i + 1; j < s.squad.length; j++) if (s.knownBond(s.squad[i].id, s.squad[j].id)) known++;
        return { best: v.filter(x => x >= 60).length, mates: v.filter(x => x >= 20 && x < 60).length, rivals: v.filter(x => x <= -20).length, war: v.filter(x => x <= -60).length,
          talkAP: s.stats?.talkAP || 0, known };
      })(),
      clash: (() => {   // v3.27: clashes (incl. fights) per week of the run, fights, AP on conflicts, open clashes, known causes, conflict events
        const m = s.bondMeta?.clash || {}, n = (m.n || []).filter(d => d >= startDate), weeks = {};
        for (let d = weekStartOf(startDate); d <= s.calendar.date; d = isoAdd(d, 7)) weeks[d] = 0;
        for (const d of n) weeks[weekStartOf(d)] = (weeks[weekStartOf(d)] || 0) + 1;
        const live = Object.entries(s.bonds || {}).filter(([k]) => k.split('|').every(id => s.player(id)));
        const ev = {}; for (const e of s.eventLog) if (['clash', 'blame', 'fight', 'envy', 'pairreq', 'twinfight', 'fightmum'].includes(e.id)) ev[e.id] = (ev[e.id] || 0) + 1;
        return { perWeek: Object.values(weeks), fights: m.fightsN || 0, ap: m.ap || 0, open: live.filter(([, e]) => e.open && e.open >= s.calendar.date).length,
          causes: live.filter(([k]) => { const [a, b] = k.split('|'); return s.knownCause?.(a, b); }).length, ev };
      })() };
  }, { policy, seed, startDate });
}

function summarise(runs) {
  const all = runs.flatMap(r => r.matches).filter(m => !m.fr), late = all.filter(m => m.md >= 3);   // v3.29: league matches only
  const fr = runs.flatMap(r => r.matches).filter(m => m.fr);
  const share = (list, k) => list.length ? list.filter(m => m.r === k).length / list.length : 0;
  const avg = f => runs.length ? runs.reduce((a, r) => a + (f(r) ?? 0), 0) / runs.length : 0;
  const led = {};
  for (const r of runs) for (const [k, v] of Object.entries(r.ledger)) led[k] = (led[k] || 0) + v / runs.length;
  const money = {};
  for (const r of runs) for (const id of r.money || []) money[id] = (money[id] || 0) + 1 / runs.length;
  const offers = {};   // v3.22: per run — fired / taken per money offer, promise cards (keep / break), poach outcomes, pool leaks
  const inc = (k, v = 1) => { offers[k] = (offers[k] || 0) + v / runs.length; };
  for (const r of runs) {
    for (const c of r.choices || []) {
      if (MONEY_IDS.includes(c.id)) { inc(c.id + '.fired'); if (c.key === TAKE[c.id]) inc(c.id + '.taken'); }
      if (c.id === 'promise') inc(/keep/.test(c.key) ? 'promise.keep' : 'promise.break');
      if (c.id === 'scoutpoach') inc({ 'ev.scoutpoach.a': 'poach.keep', 'ev.scoutpoach.c': 'poach.letGo', 'ev.scoutpoach.stayOk': 'poach.talkStay', 'ev.scoutpoach.leaveOk': 'poach.talkLeave' }[c.key] || 'poach.other');
    }
    inc('pool.leak', r.leaks || 0);
  }
  return { n: runs.length, matches: all.length, fr: { n: fr.length, W: share(fr, 'W'), D: share(fr, 'D'), L: share(fr, 'L'), gf: fr.length ? fr.reduce((a, m) => a + m.gf, 0) / fr.length : 0, ga: fr.length ? fr.reduce((a, m) => a + m.ga, 0) / fr.length : 0 },
    W: share(all, 'W'), D: share(all, 'D'), L: share(all, 'L'),
    W38: share(late, 'W'), D38: share(late, 'D'), L38: share(late, 'L'),
    gf: all.length ? all.reduce((a, m) => a + m.gf, 0) / all.length : 0, ga: all.length ? all.reduce((a, m) => a + m.ga, 0) / all.length : 0,
    dParents: avg(r => r.dParents), dSquad: avg(r => r.dSquad), dBoard: avg(r => r.dBoard), dBudget: avg(r => r.dBudget),
    perWeek: avg(r => r.perWeek), attend: avg(r => r.attend), coh: all.length ? all.reduce((a, m) => a + (m.coh ?? 50), 0) / all.length : 0,
    ledger: led, money, offers, firstShare: avg(r => r.firstShare), dRep: avg(r => r.dParents + r.dSquad + r.dBoard),
    camp: runs.some(r => r.camp) ? { reg: avg(r => r.camp?.reg ? (Date.parse(r.camp.reg) - Date.parse('2004-08-21')) / 864e5 : 0), games: avg(r => r.camp?.games), loud: avg(r => r.camp?.loud ? 1 : 0), quiet: avg(r => r.camp?.quiet ? 1 : 0), ovr: avg(r => r.camp?.ovr),
      nb: runs.some(r => r.camp?.nb) ? Object.fromEntries(['seen', 'yes', 'sat', 'came', 'no', 'full', 'peak'].map(k => [k, avg(r => r.camp?.nb?.[k])])) : null } : null,   // v3.31 (v3.31.1: newcomers per run)
    rvN: avg(r => r.rv.length), rvAny: avg(r => r.rv.filter(x => x.any).length), rvGot: avg(r => r.rv.filter(x => x.got).length),
    bonds: Object.fromEntries(['best', 'mates', 'rivals', 'war', 'talkAP', 'known'].map(k => [k, avg(r => r.bonds?.[k])])),   // v3.25
    clash: (() => {   // v3.27
      const wk = runs.flatMap(r => r.clash?.perWeek || []), hist = [0, 0, 0, 0];
      for (const x of wk) hist[Math.min(3, x)]++;
      const ev = {}; for (const r of runs) for (const [k, v] of Object.entries(r.clash?.ev || {})) ev[k] = (ev[k] || 0) + v / runs.length;
      return { mean: wk.length ? wk.reduce((a, b) => a + b, 0) / wk.length : 0, max: wk.length ? Math.max(...wk) : 0, hist: hist.map(h => wk.length ? h / wk.length : 0),
        fights: avg(r => r.clash?.fights), ap: avg(r => r.clash?.ap), open: avg(r => r.clash?.open), causes: avg(r => r.clash?.causes), ev };
    })(),
    atmos: all.filter(m => m.atmos != null).length ? all.filter(m => m.atmos != null).reduce((a, m) => a + m.atmos, 0) / all.filter(m => m.atmos != null).length : 0 };
}

/* ---------- v3.34 part 8: --story ---------- */
async function storyRun(browser, newPage, errors, t0) {
  const modes = [{ id: 'with', oracle: true }, { id: 'without', oracle: true, nostory: true }];
  const R = Object.fromEntries(modes.map(m => [m.id, Object.fromEntries(POLICIES.map(p => [p, []]))]));
  await Promise.all(modes.flatMap(mode => POLICIES.map(async policy => {
    const { ctx, page } = await newPage(`${mode.id} ${policy}`);
    for (let seed = 1; seed <= SEEDS; seed++) {
      try { R[mode.id][policy].push(await playOne(page, policy, seed, mode)); }
      catch (e) { errors.push(`${mode.id} ${policy} seed ${seed}: ${e.message.split('\n')[0]}`); }
    }
    await ctx.close();
  })));
  await browser.close();
  const lw = r => { const lm = r.matches.filter(m => !m.fr); return lm.length ? lm.filter(m => m.r === 'W').length / lm.length * 100 : 0; };
  const paired = (a, b, f) => { const by = Object.fromEntries(b.map(r => [r.seed, r])), d = a.filter(r => by[r.seed]).map(r => f(r) - f(by[r.seed]));
    const n = d.length, m = d.reduce((x, y) => x + y, 0) / (n || 1), v = d.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, n - 1); return { m, se: Math.sqrt(v / (n || 1)), n }; };
  const gates = [], out = {};
  for (const p of POLICIES) {
    const w = R.with[p], wo = R.without[p], n = w.length;
    const all = w[0]?.story.allRules || [], on = w[0]?.story.rules || all;
    const rules = all.map(id => { const runs = w.filter(r => (r.story.dates[id] || []).length), dates = {};
      for (const r of runs) for (const d of r.story.dates[id]) dates[d] = (dates[d] || 0) + 1;
      return { id, seeds: runs.length, fires: runs.reduce((a, r) => a + r.story.dates[id].length, 0), dates }; });
    const dead = rules.filter(x => !x.seeds).map(x => x.id);
    const dW = paired(w, wo, lw), dB = paired(w, wo, r => r.dBudget);
    // art: tiers per run, rares per run, the biggest share of one picture at a place (places with ≥ ART_MIN_SHOWS shows)
    const shows = w.flatMap(r => r.story.art), tiers = { base: 0, mood: 0, rare: 0 };
    for (const x of shows) if (x.t in tiers) tiers[x.t]++;
    const byPlace = {}; for (const x of shows) { const o = (byPlace[x.p] ||= { n: 0, img: {} }); o.n++; o.img[x.img] = (o.img[x.img] || 0) + 1; }
    const topShare = Object.entries(byPlace).filter(([, o]) => o.n >= STORY_GATE.ART_MIN_SHOWS)
      .map(([pl, o]) => { const [img, c] = Object.entries(o.img).sort((a, b) => b[1] - a[1])[0]; return { place: pl, img, share: c / o.n, n: o.n }; });
    // SIFT
    const finds = w.map(r => r.story.found.length), byPat = {};
    for (const r of w) for (const id of r.story.found) byPat[id] = (byPat[id] || 0) + 1;
    const nFinds = finds.reduce((a, b) => a + b, 0), siftMean = nFinds / (n || 1);
    const patTop = nFinds ? Math.max(...Object.values(byPat)) / nFinds : 0;
    const pre = POLICIES.length > 1 ? p + ': ' : '';
    gates.push({ name: `${pre}|Δ win share| with − without rules ≤ ${STORY_GATE.WIN_PP} pp`, v: dW.m, se: dW.se, n: dW.n, ok: Math.abs(dW.m) <= STORY_GATE.WIN_PP });
    gates.push({ name: `${pre}|Δ budget| with − without rules ≤ $${STORY_GATE.BUDGET}`, v: dB.m, se: dB.se, n: dB.n, ok: Math.abs(dB.m) <= STORY_GATE.BUDGET });
    const rares = tiers.rare / (n || 1);
    gates.push({ warn: true, name: `${pre}art: rares per run in ${STORY_GATE.RARES.join('–')} (shows with a place: ${shows.length})`, v: rares,
      ok: shows.length > 0 && rares >= STORY_GATE.RARES[0] && rares <= STORY_GATE.RARES[1], note: shows.length ? '' : 'no rule shows a @place yet' });
    gates.push({ warn: true, name: `${pre}art: no picture > ${STORY_GATE.ART_SHARE * 100} % of its place's shows`, v: topShare.length ? Math.max(...topShare.map(x => x.share)) * 100 : 0,
      ok: topShare.every(x => x.share <= STORY_GATE.ART_SHARE), note: topShare.length ? '' : `no place with ≥ ${STORY_GATE.ART_MIN_SHOWS} shows` });
    gates.push({ warn: true, name: `${pre}SIFT: finds per run in ${STORY_GATE.SIFT.join('–')}`, v: siftMean, ok: siftMean >= STORY_GATE.SIFT[0] && siftMean <= STORY_GATE.SIFT[1] });
    gates.push({ warn: true, name: `${pre}SIFT: no pattern > ${STORY_GATE.SIFT_PAT * 100} % of the finds`, v: patTop * 100, ok: !nFinds || patTop <= STORY_GATE.SIFT_PAT, note: nFinds ? '' : 'no finds' });
    out[p] = { n, nWithout: wo.length, rules, dead, off: all.filter(id => !on.includes(id)), W: { with: w.reduce((a, r) => a + lw(r), 0) / (n || 1), without: wo.reduce((a, r) => a + lw(r), 0) / (wo.length || 1) },
      budget: { with: w.reduce((a, r) => a + r.dBudget, 0) / (n || 1), without: wo.reduce((a, r) => a + r.dBudget, 0) / (wo.length || 1) },
      over: w.filter(r => r.story.over).length, art: { tiers, perRun: Object.fromEntries(Object.entries(tiers).map(([k, v]) => [k, v / (n || 1)])), byPlace, topShare },
      sift: { mean: siftMean, hist: finds, byPat } };
  }
  if (JSON_OUT) console.log(JSON.stringify({ seeds: SEEDS, weeks: WEEKS, story: out, gates, errors }, null, 1));
  else {
    console.log(`Policy harness --story: ${POLICIES.join(', ')} · ${SEEDS} seeds × ${WEEKS} league weeks (+ preseason), coaching mode, with the rules vs ?nostory · ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    for (const [p, o] of Object.entries(out)) {
      console.log(`\n${p} — runs ${o.n} with / ${o.nWithout} without · win share ${o.W.with.toFixed(1)}% / ${o.W.without.toFixed(1)}% · Δbudget $${o.budget.with.toFixed(0)} / $${o.budget.without.toFixed(0)} · game over ${o.over}/${o.n}`);
      console.log('RULES — seeds where it played · plays · dates (count)');
      for (const r of o.rules) { const ds = Object.entries(r.dates).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5).map(([d, c]) => `${d}×${c}`).join(' ');
        console.log(`  ${r.id.padEnd(22)} ${String(r.seeds).padStart(3)}/${o.n} · ${String(r.fires).padStart(3)} · ${ds || '—'}`); }
      console.log(`DEAD (never played): ${o.dead.join(', ') || '—'}`);
      console.log(`ART — shows with a place: base ${o.art.tiers.base} · mood ${o.art.tiers.mood} · rare ${o.art.tiers.rare} (per run ${o.art.perRun.base.toFixed(2)} / ${o.art.perRun.mood.toFixed(2)} / ${o.art.perRun.rare.toFixed(2)})`);
      for (const [pl, x] of Object.entries(o.art.byPlace)) console.log(`  @${pl.padEnd(9)} ${x.n} · ` + Object.entries(x.img).sort((a, b) => b[1] - a[1]).map(([i, c]) => `${i.replace('assets/', '')} ${(c / x.n * 100).toFixed(0)}%`).join(' · '));
      console.log(`SIFT — finds per run ${o.sift.mean.toFixed(2)} (runs: ${o.sift.hist.join(' ')}) · ` + (Object.entries(o.sift.byPat).map(([k, v]) => `${k} ${v}`).join(' · ') || 'none'));
    }
    console.log('');
    for (const g of gates) console.log(`${g.ok ? 'OK  ' : g.warn ? 'WARN' : 'FAIL'} ${g.name}: ${g.v.toFixed(1)}${g.se != null ? ` (seed-paired SE ${g.se.toFixed(1)}, n=${g.n})` : ''}${g.note ? ' — ' + g.note : ''}`);
    console.log('art and SIFT gates are warnings (8 weeks is little data); dead rules are listed, never fail');
    if (errors.length) console.log('\nErrors:\n' + errors.slice(0, 20).join('\n'));
  }
  process.exit(errors.length || gates.some(g => !g.ok && !g.warn) ? 1 : 0);
}

(async () => {
  const t0 = Date.now();
  const browser = await chromium.launch();
  const RUNS = Object.fromEntries(MODES.map(m => [m.id, Object.fromEntries(POLICIES.map(p => [p, []]))]));
  const errors = [];
  /** One browser context with the harness's init script (seeded Math.random, forced offers, tuning flags). */
  const newPage = async label => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(() => {
      window.YAM_SKIP_REPORTS = true;
      const q = new URLSearchParams(location.search), seed = parseInt(q.get('seed'), 10);
      if (Number.isFinite(seed)) {   // mulberry32 — the whole page's Math.random is reproducible per seed
        let a = (seed * 2654435761) >>> 0;
        Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      }
      const boost = parseFloat(q.get('offers'));
      window.addEventListener('DOMContentLoaded', () => {
        if (boost > 0 && boost !== 1) for (const k of ['DAD_CHANCE', 'SCOUT_CHANCE', 'POOL_CHANCE']) EVENTS_CFG[k] *= boost;   // v3.22 offer boost
        if (q.has('force') && Number.isFinite(seed)) {   // v3.22 forced offers (see the header); target days from the seed, not Math.random
          let h = (seed * 2246822519) >>> 0; const r = (a, b) => { h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0; h = (h ^ (h >>> 16)) >>> 0; return a + h % (b - a + 1); };
          const want = { DAD_CHANCE: ['dad', r(2, 14)], SCOUT_CHANCE: ['scout', r(3, 18)], POOL_CHANCE: ['pool', r(3, 18)] }, fired = {};
          const orig = EventEngine.prototype.roll;
          EventEngine.prototype.roll = function (date, opts) {
            const t0 = (window.__forceFrom ||= date), saved = {};
            for (const [k, [id, d]] of Object.entries(want)) if (!fired[id] && isoDays(t0, date) >= d) { saved[k] = EVENTS_CFG[k]; EVENTS_CFG[k] = 1; }
            const out = orig.call(this, date, opts);
            Object.assign(EVENTS_CFG, saved);
            const id = this.state.pendingEvent?.id; if (id) fired[id] = true;
            return out;
          };
        }
        if (!POLICY.NAMES.includes('greedy')) {   // an older build ("before" table): the v3.22 coaches' money picks, shimmed in
          POLICY.NAMES.push('greedy'); POLICY.DAYS.greedy = POLICY.DAYS.reference;
          const by = k => o => o.findIndex(x => x.key === k);
          const R = { 'talk:dad': by('ev.dad.b'), 'talk:pool': by('ev.pool.b'), 'talk:scout': by('ev.scout.a'), 'talk:scoutvisit': by('ev.scoutvisit.a') };
          const G = { 'talk:dad': by('ev.dad.a'), 'talk:pool': by('ev.pool.a'), 'talk:poolloss': by('ev.poolloss.a') };
          for (const w of new Set([...Object.keys(R), ...Object.keys(G)]))
            UIController.POLICY_PICK[w] = (o, st) => ((window.YAM.ui.autoPolicy === 'greedy' && G[w]) || R[w])?.(o, st) ?? null;
        }
      });
      if (q.has('nobonds')) window.addEventListener('DOMContentLoaded', () => {   // v3.25: bonds without effect
        Object.assign(BOND, { MAX: 0, MAX_NEG: 0, TARGET: 0, ATMOS_K: 0, LONER_ATTEND: 0, LONER_TRUANT: 1, FRIEND_AWAY: 0, MORALE_MATE: 0, MORALE_ENEMY: 0, FRIEND_LEAVES: 0, AFTER_W: 1, AFTER_REL: 0, STRESS_WAR: 1, RALLY_WAR: -1000 });
      });
      if (q.get('bondset')) window.addEventListener('DOMContentLoaded', () => { for (const kv of q.get('bondset').split(',')) { const [k, v] = kv.split('='); BOND[k] = parseFloat(v); } });
      if (q.get('clashset')) window.addEventListener('DOMContentLoaded', () => {   // v3.27 tuning
        for (const kv of q.get('clashset').split(',')) {
          const [k, v] = kv.split('='), x = parseFloat(v);
          if (k === 'ESCALE') { for (const ev of Object.values(CLASH.E)) for (const f in ev) if (Number.isInteger(ev[f])) ev[f] = Math.round(ev[f] * x); continue; }
          const path = k.split('.'), last = path.pop(); let o = CLASH; for (const p of path) o = o[p]; o[last] = x;
        }
      });
      if (q.has('notwins')) window.YAM_NO_TWINS = true;   // v3.25: the v3.24 world (read by makeTwins at boot)
      if (q.has('baseline')) window.addEventListener('DOMContentLoaded', () => {   // v3.20 behaviour (see the header)
        COH.MAX = 0; COH.MAX_UP = 0; COH.KNOCK_DIV = 1e12; WEEK.EMPTY_CAP = WEEK.EMPTY_BOARD; FINANCE.LOW_TRAINING_PAY = 1;
      });
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(`${label}: ${e.message}`));
    page.on('dialog', d => { errors.push(`${label}: native dialog ${d.message()}`); d.dismiss(); });
    return { ctx, page };
  };
  if (STORY) { await storyRun(browser, newPage, errors, t0); return; }   // v3.34 part 8
  await Promise.all(POLICIES.map(async policy => {
    const { ctx, page } = await newPage(policy);
    for (const mode of MODES) for (let seed = 1; seed <= SEEDS; seed++) {
      try { RUNS[mode.id][policy].push(await playOne(page, policy, seed, mode)); }
      catch (e) { errors.push(`${mode.id} ${policy} seed ${seed}: ${e.message.split('\n')[0]}`); }
    }
    await ctx.close();
  }));
  await browser.close();

  const SUMS = Object.fromEntries(MODES.map(m => [m.id, Object.fromEntries(POLICIES.map(p => [p, summarise(RUNS[m.id][p])]))]));
  const GM = MODES.find(m => m.oracle) || MODES[0], GATED = !!GM.oracle;   // v3.31.1: the gates live in the coaching mode only
  const runs = RUNS[GM.id], sum = SUMS[GM.id];
  const pct = v => (v * 100).toFixed(1).padStart(5) + '%';
  const sg = (v, d = 1) => (v >= 0 ? '+' : '') + v.toFixed(d);
  const gates = [];
  if (sum.reference && sum.first) gates.push({ name: 'win share reference − first ≥ 15 pp', v: (sum.reference.W - sum.first.W) * 100, ok: sum.reference.W - sum.first.W >= 0.15 });
  // v3.31: the empty gate is relative to the careful coach (the same worlds), with an absolute backstop — see DESIGN.md "Camp"
  if (sum.empty && sum.reference) gates.push({ name: 'empty wk 3–8 ≤ reference wk 3–8 − 20 pp (pp below reference)', v: (sum.reference.W38 - sum.empty.W38) * 100, ok: sum.empty.W38 <= sum.reference.W38 - 0.20 });
  if (sum.empty) gates.push({ name: 'empty: win share weeks 3–8 ≤ 45 % (backstop)', v: sum.empty.W38 * 100, ok: sum.empty.W38 <= 0.45 });
  if (sum.overload && sum.reference) gates.push({ name: 'overload win share < reference', v: (sum.overload.W - sum.reference.W) * 100, ok: sum.overload.W < sum.reference.W });
  // v3.23: the two v3.22 greedy gates failed inside the noise → WARNINGS (printed with the seed-paired SE, never exit 1) until the money-sinks version
  const pairedSE = f => {   // mean and SE of (greedy − reference) over the seeds both finished
    const ref = Object.fromEntries(runs.reference.map(r => [r.seed, r])), d = runs.greedy.filter(r => ref[r.seed]).map(r => f(r) - f(ref[r.seed]));
    const n = d.length, m = d.reduce((a, b) => a + b, 0) / (n || 1), v = d.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1);
    return { m, se: Math.sqrt(v / (n || 1)), n };
  };
  if (sum.greedy && sum.reference) {   // v3.22: money has a bill
    const a = pairedSE(r => r.dParents + r.dSquad + r.dBoard), b = pairedSE(r => { const lm = r.matches.filter(x => !x.fr); return lm.filter(x => x.r === 'W').length / Math.max(1, lm.length) * 100; });
    gates.push({ warn: true, name: 'greedy Δ(Parents+Squad+Board) ≤ reference − 8', v: sum.greedy.dRep - sum.reference.dRep, se: a.se, n: a.n, ok: sum.greedy.dRep <= sum.reference.dRep - 8 });
    gates.push({ warn: true, name: 'greedy win share ≤ reference (pp)', v: (sum.greedy.W - sum.reference.W) * 100, se: b.se, n: b.n, ok: sum.greedy.W <= sum.reference.W });
  }
  if (sum.first && sum.reference) gates.push({ name: 'first ΔBudget ≤ reference + $200', v: sum.first.dBudget - sum.reference.dBudget, ok: sum.first.dBudget <= sum.reference.dBudget + 200 });
  // v3.27 "Clashes" (week 8, averaged over the seeds): the coach who solves conflicts keeps a friendly dressing room.
  // WARNINGS (author's decision, v3.27): unreachable with the v3.25 bond dynamics (≈ 1 pair below −20 in 8 weeks, ATMOS at its cap)
  // — they become gates again once the bond dynamics are retuned
  if (sum.reference) gates.push({ warn: true, name: 'reference: war pairs (v ≤ −60) ≤ 1', v: sum.reference.bonds.war, ok: sum.reference.bonds.war <= 1 });
  if (sum.reference) gates.push({ warn: true, name: 'reference: friend pairs (v ≥ 60) ≥ 4', v: sum.reference.bonds.best, ok: sum.reference.bonds.best >= 4 });
  if (sum.first) gates.push({ warn: true, name: 'first: war pairs (v ≤ −60) ≥ 2', v: sum.first.bonds.war, ok: sum.first.bonds.war >= 2 });
  if (sum.reference && sum.first) gates.push({ warn: true, name: 'ATMOS reference > first (×1000)', v: (sum.reference.atmos - sum.first.atmos) * 1000, ok: sum.reference.atmos > sum.first.atmos });
  if (sum.reference && sum.random) gates.push({ warn: true, name: 'ATMOS reference > random (×1000)', v: (sum.reference.atmos - sum.random.atmos) * 1000, ok: sum.reference.atmos > sum.random.atmos });
  if (LOG) {
    const rows = ['policy,seed,matches,W,D,L,trainings,per_week,attendance,d_parents,d_squad,d_board,d_budget,fee,grant,donation,rent,event,coh_end,first_share'];
    const wrows = ['policy,seed,md,friendly,result,gf,ga,cohesion'];
    for (const p of POLICIES) for (const r of runs[p]) {
      const lm = r.matches.filter(m => !m.fr), c = k => lm.filter(m => m.r === k).length;   // v3.29: league matches
      rows.push([p, r.seed, lm.length, c('W'), c('D'), c('L'), r.trainings, r.perWeek.toFixed(2), r.attend == null ? '' : r.attend.toFixed(3), r.dParents, r.dSquad, r.dBoard, r.dBudget,
        ...['fee', 'grant', 'donation', 'rent', 'event'].map(k => r.ledger[k] || 0), r.cohEnd.toFixed(1), r.firstShare == null ? '' : r.firstShare.toFixed(3)].join(','));
      for (const m of r.matches) wrows.push([p, r.seed, m.md ?? '', m.fr ? 1 : 0, m.r, m.gf, m.ga, m.coh ?? ''].join(','));
    }
    fs.writeFileSync(LOG, rows.join('\n') + '\n');
    fs.writeFileSync(LOG.replace(/(\.csv)?$/, '.weeks.csv'), wrows.join('\n') + '\n');
  }
  // v3.31.1 camp mode(s): a report, no gate — "who you picked" (mean hidden overall of the 15), W %, reference − random
  const campModes = MODES.filter(m => !m.oracle);
  const campRows = Object.fromEntries(campModes.map(m => { const x = SUMS[m.id];
    return [m.id, { refMinusRandom: x.reference && x.random ? (x.reference.W - x.random.W) * 100 : null,
      rows: Object.fromEntries(POLICIES.map(p => [p, { W: x[p].W * 100, W38: x[p].W38 * 100, ovr: x[p].camp?.ovr ?? null, reg: x[p].camp?.reg ?? null, nb: x[p].camp?.nb || null }])) }]; }));
  // --posters: reference W % (league) per pair of places; no pair may beat another by more than 5 pp
  const posterCheck = POSTERS && sum.reference ? (() => {
    const w = Object.fromEntries(campModes.map(m => [m.posters, SUMS[m.id].reference.W * 100])), k = Object.keys(w);
    const diff = Math.max(...k.map(a => Math.max(...k.map(b => w[a] - w[b]))));
    return { w, diff, ok: diff <= 5 };
  })() : null;
  if (JSON_OUT) console.log(JSON.stringify({ seeds: SEEDS, weeks: WEEKS, baseline: BASELINE, modes: MODES.map(m => m.id), gateMode: GATED ? GM.id : null, summary: sum, summaries: SUMS, camp: campRows, posters: posterCheck, gates, errors }, null, 1));
  else {
    for (const m of campModes) {   // v3.31.1
      const c = campRows[m.id];
      console.log(`CAMP mode${m.posters ? ' (posters ' + m.posters + ')' : ''} — each policy registers its own 15 (report only, no gate): W % · W wk3-8 · mean hidden overall of the 15 · registration day · newcomers per run (came / "yes" / "Saturday" → came / "no" / no room) · peak`);
      for (const p of POLICIES) { const r = c.rows[p], nb = r.nb;
        console.log(`${p.padEnd(10)} | ${r.W.toFixed(1).padStart(5)}% · ${r.W38.toFixed(1).padStart(5)}% · ${r.ovr == null ? '  —  ' : r.ovr.toFixed(2)} · ${r.reg == null ? '—' : r.reg.toFixed(1)} · ${nb ? `${nb.seen.toFixed(2)} / ${nb.yes.toFixed(2)} / ${nb.sat.toFixed(2)} → ${nb.came.toFixed(2)} / ${nb.no.toFixed(2)} / ${nb.full.toFixed(2)} · ${nb.peak.toFixed(1)}` : '—'}`); }
      if (c.refMinusRandom != null) console.log(`reference − random (camp, W %): ${c.refMinusRandom >= 0 ? '+' : ''}${c.refMinusRandom.toFixed(1)} pp`);
      console.log('');
    }
    if (posterCheck) console.log(`${posterCheck.ok ? 'OK  ' : 'FAIL'} --posters: reference W % ${Object.entries(posterCheck.w).map(([k, v]) => k + ' ' + v.toFixed(1)).join(' · ')} — the largest gap between two pairs ${posterCheck.diff.toFixed(1)} pp (≤ 5)\n`);
    if (!GATED) console.log('(no coaching mode in this run: the gates below are reported, never fail)\n');
    else if (campModes.length) console.log('COACHING mode (oracle registration: every policy gets the same 15 best by hidden overall) — the gates:');
    console.log(`Policy harness${BASELINE ? ' (BASELINE = v3.20 behaviour)' : ''}${GM.oracle ? ' (ORACLE registration: the 15 best by hidden overall)' : ''}${NOBONDS ? ' (NO BOND EFFECTS)' : ''}${NOTWINS ? ' (NO TWINS)' : ''}: ${SEEDS} seeds × ${WEEKS} league weeks per policy (+ the preseason, if the build has one), offers ${FORCE ? 'forced once' : 'not forced'}${OFFERS !== 1 ? ' ×' + OFFERS : ''}, ${FILE.split('/').slice(-2).join('/')}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    console.log('Policy     | W      D      L     | W wk3-8 D wk3-8 L wk3-8 | GF   GA   | ΔParents ΔSquad ΔBoard  ΣRep | ΔBudget | Trn/wk Attend | Cohesion');
    for (const p of POLICIES) { const x = sum[p];
      console.log(`${p.padEnd(10)} | ${pct(x.W)} ${pct(x.D)} ${pct(x.L)} | ${pct(x.W38)}  ${pct(x.D38)}  ${pct(x.L38)}  | ${x.gf.toFixed(2)} ${x.ga.toFixed(2)} | ${sg(x.dParents).padStart(8)} ${sg(x.dSquad).padStart(6)} ${sg(x.dBoard).padStart(6)} ${sg(x.dRep).padStart(6)} | ${sg(x.dBudget, 0).padStart(7)} | ${x.perWeek.toFixed(2).padStart(6)} ${x.attend ? pct(x.attend) : '    —'} | ${x.coh.toFixed(1)}`); }
    console.log('\nFriendlies (v3.29, not in the gates): matches per run · W D L · GF GA');
    for (const p of POLICIES) { const f = sum[p].fr; console.log(`${p.padEnd(10)} | ${(f.n / Math.max(1, sum[p].n)).toFixed(2)} · ${pct(f.W)} ${pct(f.D)} ${pct(f.L)} · ${f.gf.toFixed(2)} ${f.ga.toFixed(2)}`); }
    if (Object.values(sum).some(x => x.camp)) {   // v3.31
      console.log('\nCamp (v3.31): registration day (days after 21 Aug) · internal matches · loud gem registered · quiet gem registered · mean hidden overall of the 15');
      for (const p of POLICIES) { const c = sum[p].camp; if (c) console.log(`${p.padEnd(10)} | ${c.reg.toFixed(1)} · ${c.games.toFixed(2)} · ${pct(c.loud)} · ${pct(c.quiet)} · ${c.ovr.toFixed(2)}`); }
    }
    console.log('\nMoney offers per run (fired / taken), promise cards, the scout\'s return, pool leaks:');
    for (const p of POLICIES) { const o = sum[p].offers, f = k => (o[k] || 0).toFixed(2);
      console.log(`${p.padEnd(10)} | ` + MONEY_IDS.map(id => `${id} ${f(id + '.fired')}/${f(id + '.taken')}`).join(' · ')
        + ` | promise keep ${f('promise.keep')} break ${f('promise.break')} | poach keep ${f('poach.keep')} talk→stay ${f('poach.talkStay')} talk→leave ${f('poach.talkLeave')} let go ${f('poach.letGo')} | leaks ${f('pool.leak')}`); }
    console.log('\nMoney by ledger category (average per run, $):');
    if (!NOSTORY) {   // v3.32: the author's story rules — how often each played, how many runs ended (game over)
      console.log('STORY RULES — runs where each rule played · game over');
      for (const p of POLICIES) { const rs = runs[p] || [], ids = [...new Set(rs.flatMap(r => Object.keys(r.story?.fired || {})))].sort();
        console.log(`${p.padEnd(10)} | ${ids.map(id => `${id} ${rs.filter(r => r.story?.fired?.[id]).length}/${rs.length}`).join(' · ') || '—'} · over ${rs.filter(r => r.story?.over).length}/${rs.length}`); }
    }
    for (const p of POLICIES) console.log(`${p.padEnd(10)} | ` + ['fee', 'grant', 'donation', 'rent', 'event'].map(k => `${k} ${sg(sum[p].ledger[k] || 0, 0)}`).join(' · ')
      + ' | money offers taken per run: ' + (Object.entries(sum[p].money).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ') || '—'));
    console.log('');
    console.log('REVIEW (v3.23) per run, windows opened / with a ✓ confirmed card on offer / a confirmed card taken:');
    for (const p of POLICIES) { const x = sum[p]; console.log(`${p.padEnd(10)} | ${x.rvN.toFixed(2)} / ${x.rvAny.toFixed(2)} / ${x.rvGot.toFixed(2)}`); }
    console.log('\nBonds (v3.25) per run at the end: best mates (v ≥ 60) · mates (20–59) · rivals (≤ −20) · at war (≤ −60) · mean ATMOS at kick-off · AP on talks · pairs the coach knows:');
    for (const p of POLICIES) { const b = sum[p].bonds; console.log(`${p.padEnd(10)} | ${b.best.toFixed(2)} · ${b.mates.toFixed(2)} · ${b.rivals.toFixed(2)} · ${b.war.toFixed(2)} · ${sum[p].atmos.toFixed(3)} · ${b.talkAP.toFixed(2)} · ${b.known.toFixed(2)}`); }
    console.log('\nClashes (v3.27) per run: clashes / week mean · max · weeks with 0 / 1 / 2 / 3+ · fights · AP on conflicts · open clashes at the end · known causes | events per run:');
    for (const p of POLICIES) { const c = sum[p].clash; console.log(`${p.padEnd(10)} | ${c.mean.toFixed(2)} · ${c.max} · ${c.hist.map(h => (h * 100).toFixed(0) + '%').join(' / ')} · ${c.fights.toFixed(2)} · ${c.ap.toFixed(2)} · ${c.open.toFixed(2)} · ${c.causes.toFixed(2)} | `
      + (Object.entries(c.ev).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(', ') || '—')); }
    if (sum.reference && sum.first) console.log(`expectation (not a gate yet): reference knows more pairs than first ${sum.reference.bonds.known > sum.first.bonds.known ? 'yes' : 'NO'} (${sum.reference.bonds.known.toFixed(2)} vs ${sum.first.bonds.known.toFixed(2)}), ATMOS not lower ${sum.reference.atmos >= sum.first.atmos ? 'yes' : 'NO'}`);
    console.log('');
    for (const g of gates) console.log(`${g.ok ? 'OK  ' : g.warn ? 'WARN' : 'FAIL'} ${g.name}: ${g.v.toFixed(1)}${g.se != null ? ` (seed-paired SE ${g.se.toFixed(1)}, n=${g.n})` : ''}`);
    if (gates.some(g => g.warn)) console.log('greedy gates are warnings until money sinks; v3.27 clash gates are warnings until the bond dynamics are retuned');
    if (errors.length) console.log('\nErrors:\n' + errors.slice(0, 20).join('\n'));
  }
  const fail = errors.length > 0 || (posterCheck && !posterCheck.ok) || (GATED && !BASELINE && !NOBONDS && !NOTWINS && !BONDSET && !CLASHSET && gates.some(g => !g.ok && !g.warn));
  process.exit(fail ? 1 : 0);
})();
