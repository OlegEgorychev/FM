/* =========================================================
   PORTRAIT GENERATOR (v1.4) — procedural 32x32 pixel-art "paper doll".
   A face is 7 trait indices; layers are plain [x, y, w, h] rect lists.
   ========================================================= */
const PortraitGenerator = (() => {
  const BG    = ['#22282a', '#28252e', '#252b24', '#2c2823'];                         // wet dusk
  const SKIN  = ['#e3c4a6', '#d0a581', '#b48364', '#8a5d42', '#5c3d2b'];
  const HAIRC = ['#1d1b19', '#4a3324', '#a8905c', '#7f3b25'];                         // black, brown, blonde, red
  const KIT   = { home: '#3a5d8f', away: '#8f3b33', gk: '#7d7b34' };                  // muted club colours
  const HEAD  = [                                                                    // round, square, long
    [[11, 8, 10, 1], [10, 9, 12, 12], [11, 21, 10, 1], [13, 22, 6, 1]],
    [[10, 8, 12, 14], [12, 22, 8, 1]],
    [[11, 7, 10, 1], [10, 8, 12, 13], [11, 21, 10, 2], [13, 23, 6, 1]],
  ];
  const EYES  = [                                                                    // [brows], [eyes], [bags]
    [[[12, 12, 2, 1], [18, 12, 2, 1]], [[12, 14, 2, 1], [18, 14, 2, 1]], []],            // neutral
    [[[12, 12, 2, 1], [18, 12, 2, 1]], [[12, 14, 2, 1], [18, 14, 2, 1]], [[12, 15, 2, 1], [18, 15, 2, 1]]], // tired
    [[[11, 12, 2, 1], [13, 13, 1, 1], [19, 12, 2, 1], [18, 13, 1, 1]], [[12, 14, 2, 1], [18, 14, 2, 1]], []], // angry
  ];
  const MOUTH = [[[14, 18, 4, 1]], [[14, 18, 3, 1], [17, 17, 1, 1]], [[13, 17, 6, 2]]]; // neutral, smirk, grit
  const HAIR  = [                                                                    // messy, short, long, bald
    [[9, 5, 14, 4], [9, 9, 2, 4], [21, 9, 2, 3], [11, 4, 2, 1], [16, 4, 3, 1], [14, 9, 2, 1], [18, 9, 1, 1]],
    [[10, 6, 12, 3], [10, 9, 1, 3], [21, 9, 1, 3]],
    [[9, 5, 14, 4], [9, 9, 2, 13], [21, 9, 2, 13], [11, 9, 2, 1]],
    [[10, 9, 1, 2], [21, 9, 1, 2]],
  ];
  const SIZES = [BG.length, HEAD.length, SKIN.length, EYES.length, MOUTH.length, HAIR.length, HAIRC.length];
  const dark = (hex, f) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');
  const rects = (list, fill, op = '') => list.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join('')
    .replace(/^/, `<g fill="${fill}"${op ? ` opacity="${op}"` : ''}>`) + '</g>';
  /** Deterministic fallback for saves made before v1.4 (same kid keeps the same face). */
  const hashFace = str => { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return SIZES.map(n => { h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0; return h % n; }); };

  return {
    /** v1.9: anonymous adult (parents, officials): a dark backlit silhouette in a doorway. */
    silhouette(tie = '#5a2c28') {
      return `<svg class="portrait-svg" viewBox="0 0 32 32" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`
        + `<rect width="32" height="32" fill="#2b2a24"/>` + rects([[7, 0, 18, 32]], '#4a4637') + rects([[8, 0, 16, 32]], '#6b6248', '.55')   // lit doorway
        + rects([[3, 6, 1, 2], [27, 14, 1, 2], [5, 22, 1, 2], [29, 3, 1, 2]], '#9fb2bf', '.18')
        + rects([[12, 5, 8, 1], [11, 6, 10, 9], [12, 15, 8, 1], [14, 16, 4, 3], [6, 19, 20, 2], [4, 21, 24, 11]], '#0b0c0d')       // head, neck, coat
        + rects([[11, 7, 1, 7], [5, 21, 1, 11], [26, 21, 1, 11]], '#3a4248', '.8')                                                // rim light
        + rects([[15, 19, 2, 1], [15, 20, 2, 7]], tie, '.9') + rects([[13, 19, 2, 3], [17, 19, 2, 3]], '#d8d2c0', '.35')          // tie + collar
        + '</svg>';
    },
    roll: () => SIZES.map(n => Math.floor(Math.random() * n)),
    valid: f => Array.isArray(f) && f.length === SIZES.length && f.every((v, i) => Number.isInteger(v) && v >= 0 && v < SIZES[i]),
    hashFace,
    /** v3.27 mark: 'bruise' (cheek) · 'lip' (split lip) · 'eye' (black eye) · 'eyelip' (both) — a few pixels, drawn last. */
    svg([bg, head, skin, eyes, mouth, hair, hairC], kit = 'home', mark = null) {
      const s = SKIN[skin], sd = dark(s, 0.78), hc = HAIRC[hairC], j = KIT[kit] || KIT.home;
      const rain = [0, 1, 2, 3].map(i => [(bg * 7 + i * 9 + head * 5) % 30 + 1, (i * 11 + skin * 3) % 20 + 1, 1, 2]);
      const [brows, eye, bags] = EYES[eyes];
      return `<svg class="portrait-svg" viewBox="0 0 32 32" shape-rendering="crispEdges" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">`
        + `<rect width="32" height="32" fill="${BG[bg]}"/>` + rects(rain, '#9fb2bf', '.18')
        + rects([[5, 27, 22, 5], [7, 25, 18, 2]], j) + rects([[5, 30, 22, 2], [7, 25, 2, 2]], dark(j, 0.7))       // shoulders/jersey
        + rects([[13, 21, 6, 5]], sd) + rects([[14, 25, 4, 1]], dark(j, 0.55))                                  // neck + collar
        + rects([...HEAD[head], [9, 13, 1, 3], [22, 13, 1, 3]], s) + rects([[21, 10, 1, 10], [16, 15, 1, 2]], sd) // head, ears, shade, nose
        + rects(bags, sd) + rects(eye, '#15120f') + rects(brows, dark(hc, 0.85))                                  // eyes / brows
        + rects(MOUTH[mouth], mouth === 2 ? '#2a1a16' : dark(s, 0.55)) + (mouth === 2 ? rects([[14, 17, 4, 1]], '#cfc6b0') : '')
        + rects(HAIR[hair], hc, hair === 3 ? '.55' : '')
        + (mark === 'bruise' ? rects([[19, 16, 2, 2]], '#6b4a7a', '.85') : '')
        + (mark === 'eye' || mark === 'eyelip' ? rects([[17, 13, 4, 1], [17, 15, 4, 1], [21, 14, 1, 1]], '#5a3a6e', '.9') : '')
        + (mark === 'lip' || mark === 'eyelip' ? rects([[15, 19, 2, 1]], '#9e2b25') : '')
        + '</svg>';
    },
  };
})();

/* =========================================================
   PLAYER (v1.8: nested attribute structure)
   bio       — age 13–15, height (cm), weight (kg), strongFoot L/R, weakFoot 1–5   (position stays on p.position)
   physical  — acceleration, speed, agility, strength, baseStamina          (1–20, HIDDEN)
   technical — firstTouch, dribbling, passing, crossing, shooting, tackling, goalkeeping (1–20, HIDDEN)
   tactical  — positioning, vision, decisions                               (1–20, HIDDEN)
   psych     — passion, discipline, composure (1–20) + potential (v3.12: growth room 1–10)  (HIDDEN)
   dyn       — condition (= energy), sharpness (match tone), morale         (0–100)
   ========================================================= */
const AttrGen = {
  /** Fresh roll. r = rng (Math.random or seeded), mod = club strength shift for skill groups. */
  roll(position, r = Math.random, mod = 0, age = null) {
    const P = PROFILES[position] || PROFILES.MID, out = {};
    for (const g of SKILL_KEYS) { out[g] = {}; for (const k of ATTR_GROUPS[g]) { const [lo, hi] = P[k]; out[g][k] = clamp(rndR(r, lo, hi) + mod, 1, 20); } }
    out.psych = { passion: rndR(r, 4, 18), discipline: rndR(r, 3, 18), composure: rndR(r, 3, 17),
      potential: Math.round(2 + (r() + r() + r()) / 3 * 6 + mod * 0.2) };   // v3.12: growth room, bell-ish 2–8 (same 3 random calls)
    out.bio = AttrGen.bio(position, r, age, out.physical);
    out.psych.potential = clamp(out.psych.potential + (GROWTH.AGE[out.bio.age] ?? 0), GROWTH.MIN, GROWTH.MAX);   // younger → more room
    return out;
  },
  bio(position, r, age, phys) {
    age = Number.isInteger(age) && age >= 13 && age <= 16 ? age : rndR(r, 13, 15);
    const height = Math.round(150 + (age - 13) * 6 + (position === 'GK' ? 5 : 0) + (r() - 0.5) * 20);
    const weight = Math.round(height * 0.45 - 22 + (phys ? (phys.strength - 10) * 0.6 : 0) + (r() - 0.5) * 8);
    const strongFoot = r() < 0.76 ? 'R' : 'L';
    const wf = r(); const weakFoot = wf < 0.30 ? 1 : wf < 0.68 ? 2 : wf < 0.88 ? 3 : wf < 0.97 ? 4 : 5;
    return { age, height, weight, strongFoot, weakFoot };
  },
  /** Saves made before v1.8 only have the 6 old attrs (Speed/Pass/Dribble/Shoot/Tackle/Save): derive stable values. */
  fromLegacy(position, a, seed, age) {
    const r = seeded(seed), j = v => clamp(Math.round(v + (r() - 0.5) * 4), 1, 20);
    const avg = (...x) => x.reduce((s, v) => s + v, 0) / x.length;
    const fresh = AttrGen.roll(position, r, 0, age);   // psych, bio, stamina come from the seed
    fresh.physical = { acceleration: j(a.Speed), speed: j(a.Speed), agility: j(avg(a.Speed, a.Dribble)),
      strength: j(avg(a.Tackle, 10)), baseStamina: fresh.physical.baseStamina };
    fresh.technical = { firstTouch: j(a.Dribble), dribbling: j(a.Dribble), passing: j(a.Pass), crossing: j(a.Pass - 1),
      shooting: j(a.Shoot), tackling: j(a.Tackle), goalkeeping: j(a.Save) };
    fresh.tactical = { positioning: j(position === 'GK' ? a.Save - 2 : a.Tackle), vision: j(a.Pass), decisions: j(avg(a.Pass, a.Tackle)) };
    return fresh;
  },
  validGroup(o, g) { return o && typeof o === 'object' && ATTR_GROUPS[g].every(k => Number.isFinite(o[k])); },
};

/** v3.6: the archetype a formation slot / line / position tag stands for ('GK'|'DEF'|'MID'|'FWD'), or null. */
function slotArchetype(slotOrTag) {
  const v = slotOrTag && typeof slotOrTag === 'object' ? (slotOrTag.line ?? slotOrTag.tag) : slotOrTag;
  return LINE_POS[v] || (POS_ORDER[v] !== undefined ? v : null);
}
/** v3.6: does this slot / tag match his HIDDEN archetype? No tag / unknown slot = out of position. */
function isPlayingNaturalPosition(player, slotOrTag) {
  const a = slotArchetype(slotOrTag);
  return !!a && !!player && a === player.archetype;
}

class Player {
  constructor(o) {
    const { id, name, tags, number, face } = o;
    // v3.0 FOG OF WAR: the generated role is HIDDEN (`archetype`, only shapes the hidden stats);
    // academy kids show the coach's own `tag` instead (null = not assigned). Old saves keep their known position as the tag.
    const position = POS_ORDER[o.archetype] !== undefined ? o.archetype : o.position;
    this.id = id;
    this.name = name;
    this.archetype = position;
    this.number = number;
    if (tags) {                      // only the academy squad carries roles (+ v1.9 story flags)
      // v3.19 GROWTH: roles [{ id, level 1–3, m }] (≤ ROLES.SLOTS, no clashing pair); an old single role (`tags` + v3.18 roleMatches) → level 2
      this.roles = Player.cleanRoles(o, tags);
      this.banned = Array.isArray(o.banned) ? [...new Set(o.banned.filter(id => ROLE_BY_ID[id]))] : [];   // v3.19: roles banished from his REVIEW.EXE this season
      this.flags = Array.isArray(o.flags) ? o.flags.filter(f => FLAGS[f]) : [];
      this.injuryDays = Math.max(0, Math.round(o.injuryDays || 0));                // v2.2: calendar days out
      this.suspensionMatches = Math.max(0, Math.round(o.suspensionMatches || 0));  // v2.2: matches banned
      this.awayDays = Math.max(0, Math.round(o.awayDays || 0));                    // v2.3: kept at home by a parent (days)
      this.promiseBy = o.promiseBy || null;
      this.promiseChoice = ['keep', 'break'].includes(o.promiseChoice) ? o.promiseChoice : null;   // v3.22: the coach's answer on the kick-off promise card
      this.plateau = Array.isArray(o.plateau) ? o.plateau.filter(g => typeof g === 'string') : [];   // v3.11: skill groups where the coach already noticed he stopped growing
      this.tag = POS_ORDER[o.tag] !== undefined ? o.tag : (o.archetype ? null : (POS_ORDER[o.position] !== undefined ? o.position : null));   // v3.0 coach's assignment
      this.absentToday = o.absentToday || null;
      // v3.18: the Notebook's clues [{ date, source 'match'|'training' (v3.20: 'voice'), ref, signal|null, textKey, seen }] + matches his current role has played
      this.clues = Array.isArray(o.clues) ? o.clues.filter(c => c && typeof c.textKey === 'string').map(c => ({ ...c, signal: CLUE_SIGNALS[c.signal] ? c.signal : null })).slice(-CLUES.MAX_PER_KID) : [];
      this.yardDone = !!o.yardDone;   // v3.23: his yard notes were turned into clues (once)
      this.yardNotes = Array.isArray(o.yardNotes) ? o.yardNotes.filter(k => typeof k === 'string') : null;   // v3.24: what the coach saw in the yard match (null = an older save → DraftView.notes)
      this.lessonClues = Math.max(0, Math.round(o.lessonClues || 0));   // v3.16: lesson clues given (alternates archetype ↔ leadership)
      this.outOfPositionMatches = Math.max(0, Math.round(o.outOfPositionMatches || 0));   // v3.6: straight league matches outside his hidden archetype
      this.positionHintCooldown = Math.max(0, Math.round(o.positionHintCooldown || 0));   // v3.6: matches before he may ask again
      this.teamId = o.teamId || 'player_team';   // v3.1: 'player_team' | 'free_agent' | 'rival_N'   // v2.6: didn't turn up at the locker room today ('exhausted' | 'skipped'); cleared every morning                                         // v2.3: who was promised his start ('dad' | 'pool')
    }
    this.face = PortraitGenerator.valid(face) ? face : PortraitGenerator.hashFace(id + name);
    // v3.25 BONDS: hidden yard / school (lazy: kidRoots), twin link; academy kids also keep praise dates, the coach's bond notes, talks
    if (Number.isInteger(o.yard)) this.yard = o.yard;
    if (Number.isInteger(o.school)) this.school = o.school;
    if (typeof o.twinId === 'string') this.twinId = o.twinId;
    if (['school', 'garages', 'market'].includes(o.campFrom)) this.campFrom = o.campFrom;   // v3.31.1: the map place he came to the camp from
    if (tags) {
      if (Array.isArray(o.praiseLog)) this.praiseLog = o.praiseLog.filter(d => typeof d === 'string');
      if (Array.isArray(o.bondNotes)) this.bondNotes = o.bondNotes.filter(n => n && typeof n.band === 'string' && typeof n.source === 'string');
      if (o.talk && typeof o.talk === 'object') this.talk = { ...o.talk, asked: { ...(o.talk.asked || {}) } };
      if (o.faceMark && typeof o.faceMark.until === 'string') this.faceMark = { kind: o.faceMark.kind, until: o.faceMark.until };   // v3.27: a bruise / split lip
    }
    // ---- v1.8 attribute groups (HIDDEN — never rendered outside DEBUG.EXE) ----
    const fresh = SKILL_KEYS.every(g => AttrGen.validGroup(o[g], g)) && AttrGen.validGroup(o.psych, 'psych') ? null
      : o.attrs ? AttrGen.fromLegacy(position, o.attrs, id + name + '#v18', o.age)
      : AttrGen.roll(position, seeded(id + name + '#v18'), 0, o.age);
    const src = fresh || o;
    for (const g of [...SKILL_KEYS, 'psych']) this[g] = { ...src[g] };
    const b = o.bio && Number.isInteger(o.bio.age) ? o.bio : (fresh?.bio || AttrGen.bio(position, seeded(id + name + '#bio'), o.age, this.physical));
    this.bio = { ...b };
    // v3.7: HIDDEN captain trait ('leader' | 'anxious' | 'normal') — seeded from id + name + psych, so old saves,
    // AI rosters and the free-agent pool all migrate to the same value on every load (never Math.random)
    // v3.8: HIDDEN leadership 1–20 is the source of truth (captainTrait is derived). Saves without it get a seeded value
    // inside the range of their stored v3.7 trait (or of a freshly rolled one), so every trait stays what it was.
    this.leadership = Number.isFinite(o.leadership) ? clamp(Math.round(o.leadership), 1, 20)
      : Player.rollLeadership(id, name, CAPTAIN_TRAITS.includes(o.captainTrait) ? o.captainTrait : Player.rollCaptainTrait(id, name, this.psych));
    // v3.15: HIDDEN family wealth — seeded by the id only (no link to any skill), so old saves / AI rosters / the free-agent pool
    // get the same value on every load; a saved valid value is kept. Only DEBUG.EXE shows it.
    this.wealth = WEALTH.KEYS.includes(o.wealth) ? o.wealth : Player.rollWealth(id);
    if (tags) {
      this.captainReactionCooldown = Math.max(0, Math.round(o.captainReactionCooldown || 0));   // v3.8: days before an armband change moves his morale again
      this.benchStreak = Math.max(0, Math.round(o.benchStreak || 0));                           // v3.8: straight league matches fit but unused
      this.promisedPitchTime = !!o.promisedPitchTime;                                            // v3.8: the coach promised the captain he plays next match
      this.capPressure = Math.max(0, Math.round(o.capPressure || 0));                            // v3.8: "a captain never quits" — higher breakdown risk next match
    }
    const d = o.dyn || {};
    const r = seeded(id + name + '#dyn');
    this.dyn = { condition: clamp(Math.round(d.condition ?? o.energy ?? 100), 0, 100),
      sharpness: clamp(Math.round(d.sharpness ?? rndR(r, 55, 75)), 0, 100),
      morale: clamp(Math.round(d.morale ?? rndR(r, 55, 75)), 0, 100) };
    // v3.12: potential = growth room 1–10, `gains` = points each skill already gained in training.
    // Older saves (no `gains`) stored a ceiling (v3.11: 1–20, before: PA 1–100) → room = ceiling − overall (≥ 2).
    const newRoom = !!fresh || (o.gains && typeof o.gains === 'object');
    this.gains = newRoom && !fresh ? Object.fromEntries(Object.entries(o.gains).filter(([, n]) => Number.isFinite(n) && n > 0)) : {};
    { const v = src.psych.potential;
      this.psych.potential = !Number.isFinite(v) ? GROWTH.DEFAULT : newRoom ? clamp(Math.round(v), GROWTH.MIN, GROWTH.MAX) : roomFromCeiling(v, this.overall); }
    this.refreshPortrait();
  }
  /** v3.19: role ids (v3.18 name; undefined for opponents / world kids = "not an academy kid"). Setting it = v3.18 single roles at MIGRATE_LEVEL. */
  get tags() { return this.roles ? this.roles.map(r => r.id) : undefined; }
  set tags(v) { if (Array.isArray(v)) this.roles = Player.cleanRoles({}, v); }
  roleLevel(id) { return this.roles?.find(r => r.id === id)?.level || 0; }
  /** v3.19: saved roles → valid list. Missing → the old single role (`tags`) at ROLES.MIGRATE_LEVEL, its v3.18 roleMatches kept. */
  static cleanRoles(o, tags) {
    const src = Array.isArray(o.roles) ? o.roles
      : (Array.isArray(tags) ? tags : []).filter(id => ROLE_BY_ID[id]).slice(0, 1).map(id => ({ id, level: ROLES.MIGRATE_LEVEL, m: o.roleMatches || 0 }));
    const out = [];
    for (const r of src) {
      if (!r || !ROLE_BY_ID[r.id] || out.length >= ROLES.SLOTS || out.some(x => x.id === r.id || roleClash(x.id, r.id))) continue;
      out.push({ id: r.id, level: clamp(Math.round(r.level) || 1, 1, ROLES.LEVELS), m: Math.max(0, Math.round(r.m || 0)) });
    }
    return out;
  }
  /** v3.0: what the UI calls the position — the coach's tag for academy kids, the (scouted) role for opponents. */
  get position() { return this.tags ? this.tag : this.archetype; }
  /** v3.0: the keeper kit follows the coach's tag (academy) or the role (opponents). */
  refreshPortrait() { this.portraitSvg = PortraitGenerator.svg(this.face, this.position === 'GK' ? 'gk' : this.tags ? 'home' : 'away', this.faceMark?.kind || null); }
  get surname() { return this.name.split(' ').slice(-1)[0]; }
  get age() { return this.bio.age; }
  /** `energy` is the old name of dyn.condition — kept so every v1.1–v1.7 system keeps working. */
  get energy() { return this.dyn.condition; }
  set energy(v) { this.dyn.condition = v; }
  get sharp() { return this.dyn.sharpness >= SHARPNESS.RUSTY; }
  /** Raw skill with the sharpness rule applied: technical skills −2 when match tone < 50%. */
  skill(k) {
    const v = this.physical[k] ?? this.technical[k] ?? this.tactical[k] ?? this.psych[k] ?? 10;
    return TECH.has(k) && !this.sharp ? Math.max(1, v - SHARPNESS.RUSTY_PEN) : v;
  }
  /** Weighted engine composite (1–20 scale), e.g. rating('Pass') = (passing + vision) / 2. */
  rating(key) {
    const w = COMPOSITE[key]; let sum = 0, n = 0;
    for (const k in w) { sum += this.skill(k) * w[k]; n += w[k]; }
    return sum / n;
  }
  /** v1.9: hidden overall (1–20) = average of the engine composites that matter for his position. */
  get overall() {
    const keys = { GK: ['Save', 'Save', 'Pass'], DEF: ['Tackle', 'Mark', 'Pass', 'Speed'], MID: ['Pass', 'Dribble', 'Mark', 'Speed'], FWD: ['Shoot', 'Dribble', 'Speed', 'Pass'] }[this.archetype] || ['Pass'];
    return keys.reduce((a, k) => a + this.rating(k), 0) / keys.length;
  }
  hasFlag(f) { return !!this.flags?.includes(f); }
  /** v2.2: can he be picked for the XI / come on as a sub? (AI kids are always available) */
  get available() { return !this.unavailableReason; }
  get unavailableReason() { return this.injuryDays > 0 ? 'inj' : this.suspensionMatches > 0 ? 'sus' : this.awayDays > 0 ? 'home' : this.absentToday ? 'absent' : this.hasFlag('Benched') ? 'deal' : null; }
  /** Morale swing on every roll: ±2 at the extremes, amplified by passion (0.6×–1.5×). */
  get moodBonus() { return clamp((this.dyn.morale - 50) / 25 * (0.55 + this.psych.passion / 20), -2.5, 2.5); }
  /** The SVG is rebuilt from `face` on load, so saves only keep the 7 indices. */
  toJSON() { const { portraitSvg, ...o } = this; return { ...o, captainTrait: this.captainTrait }; }   // v3.8: trait kept for older readers
  /** v3.8: the captain trait is derived from hidden leadership (≥ 14 leader, ≤ 7 anxious). Setting a trait moves leadership into its range. */
  get captainTrait() { return leadershipTrait(this.leadership); }
  set captainTrait(t) { if (CAPTAIN_TRAITS.includes(t) && t !== this.captainTrait) this.leadership = Player.rollLeadership(this.id, this.name, t); }
  /** v3.8: deterministic leadership inside the trait's band (seeded by id + name, never Math.random). */
  static rollLeadership(id, name, trait = 'normal') {
    const [lo, hi] = LEADERSHIP_RANGE[trait] || LEADERSHIP_RANGE.normal;
    return lo + Math.floor(seeded(String(id) + '|' + String(name) + '#lead')() * (hi - lo + 1));
  }

  /** v3.7: deterministic hidden captain trait, loosely tied to psychology (see CAPTAIN in 00-utils-data.js).
      High composure + passion/discipline → leader more likely; low composure → anxious more likely; the rest normal. */
  /** v3.15: 'rich' | 'middle' | 'poor' (WEALTH.SHARE 20 / 60 / 20 %), seeded('wealth' + id). */
  static rollWealth(id) {
    let x = seeded('wealth' + id)();
    for (let i = 0; i < WEALTH.KEYS.length; i++) if ((x -= WEALTH.SHARE[i]) < 0) return WEALTH.KEYS[i];
    return WEALTH.KEYS[WEALTH.KEYS.length - 1];
  }
  static rollCaptainTrait(id, name, psych = {}) {
    const C = CAPTAIN, comp = psych.composure ?? 10, drive = ((psych.passion ?? 10) + (psych.discipline ?? 10)) / 2;
    const lead = clamp(C.LEAD_BASE + (comp - 10) * C.LEAD_COMP + (drive - 10) * C.LEAD_DRIVE, C.TRAIT_MIN, C.TRAIT_MAX);
    const anx = clamp(C.ANX_BASE + (10 - comp) * C.ANX_COMP, C.TRAIT_MIN, C.TRAIT_MAX);
    const u = seeded(String(id) + '|' + String(name) + '#cap')();
    return u < lead ? 'leader' : u < Math.min(0.97, lead + anx) ? 'anxious' : 'normal';
  }

  static generate(id, position, usedSurnames, mod = 0, withTags = false, number = 0) {
    let last; let guard = 0;
    do { last = pick(LAST); } while (usedSurnames.has(last) && guard++ < 200);
    usedSurnames.add(last);
    const a = AttrGen.roll(position, Math.random, mod);
    return new Player({ id, name: `${pick(FIRST)} ${last}`, archetype: position, number, tags: withTags ? [] : undefined, face: PortraitGenerator.roll(),
      ...a, gains: {}, dyn: { condition: 100, sharpness: rnd(55, 75), morale: rnd(55, 75) } });   // v3.12: gains = new-scale room
  }
}
