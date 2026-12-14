/* =========================================================
   v3.34 "Rehearsal" — CASTING: story roles handed out once a season (spec claude/spec-v3.34-repeticiya.md §2 part 5).
   The roles are data: STORY_SCHEMA.roles (05d) — id, label, req (conditions on $kid), fallback 'any' | 'none'.
   StoryCasting.cast() is pure (kids + roles + seed + a req test in, { roleId: kidId | null } out).
   Runtime (GameState mixin, below):
     castRolesDue() — every morning before time.date: once the squad is final (no squad phase over, the camp registered) and this
       season has no roles yet (old saves included) → castRoles(). state.story.roles = { roleId: kidId | null }, rolesSeason.
     orphanRoles(p) — a kid left: his role → null (orphaned), one quiet diary line; rules with role:<id> then skip (empty slot).
   No RNG draws from the game's streams (seeded by world + season + role id).
   ========================================================= */
const StoryCasting = {
  /** { roleId: kidId | null }. kids = ids; test(roleDef, kidId) → does the kid meet req. Schema order; one kid — one role. */
  cast(kids, roles, seed, test) {
    const out = {}, taken = new Set(), pool = [...kids].sort();
    for (const r of roles || []) {
      const free = pool.filter(id => !taken.has(id));
      let cand = free.filter(id => test(r, id));
      if (!cand.length && r.fallback === 'any') cand = free;
      if (!cand.length) { out[r.id] = null; continue; }
      const id = cand[Math.floor(seeded('role#' + seed + '#' + r.id)() * cand.length)];
      out[r.id] = id; taken.add(id);
    }
    return out;
  },
};

if (typeof GameState !== 'undefined') {
  const CastingMixin = {
    /** The seed of this season's casting: the world (same as the camp / poster streams) + the season. */
    seasonSeed() { return GameState.worldSeedOf(this.globalPlayers || this.squad) + '#' + this.season; },
    /** Does a kid meet a role's requirements (the rules' condition language, the kid = $kid). */
    storyRoleFits(role, kidId) {
      const req = role?.req;
      if (!req || (Array.isArray(req) && !req.length)) return true;
      return typeof StoryRules !== 'undefined' ? !!StoryRules.test(this, req, { kid: kidId }) : true;
    },
    /** Hand out this season's roles (force = DEBUG "Recast roles"). Returns state.story.roles. */
    castRoles() {
      const st = this.story || (this.story = GameState.freshStory());
      st.roles = StoryCasting.cast(this.squad.map(p => p.id), STORY_SCHEMA.roles, this.seasonSeed(), (r, id) => this.storyRoleFits(r, id));
      st.rolesSeason = this.season;
      this._facts = null;
      return st.roles;
    },
    /** The squad is final and this season is not cast yet → cast. Never throws into gameplay. */
    castRolesDue() {
      try {
        const st = this.story || (this.story = GameState.freshStory());
        if (this.noSquad || this.camp?.open || !this.squad.length || st.rolesSeason === this.season) return false;
        this.castRoles();
        return true;
      } catch (err) { console.warn('casting', err); return false; }
    },
    /** A kid left: his role is orphaned (null) — one quiet diary line, no other effect. */
    orphanRoles(p) {
      const st = this.story;
      if (!st?.roles || !p) return [];
      const lost = Object.keys(st.roles).filter(r => st.roles[r] === p.id);
      for (const r of lost) st.roles[r] = null;
      if (lost.length && this.calendar?.date) this.addDiary({ date: this.calendar.date, key: 'cast.orphan', vars: { k: { name: p.name } }, cls: 'ev' });
      return lost;
    },
    /** The kid's role id or null (fact kid.role → 'none'). */
    roleOf(kidId) {
      const r = this.story?.roles || {};
      return Object.keys(r).find(x => r[x] === kidId) || null;
    },
  };
  for (const k of Object.keys(CastingMixin)) GameState.prototype[k] = CastingMixin[k];
  GameState.KID_FACT_GET['kid.role'] = (s, p) => s.roleOf(p.id) || 'none';
}
