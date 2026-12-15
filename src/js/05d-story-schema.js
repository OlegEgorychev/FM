/* =========================================================
   v3.32 "Chronicle" — STORY_SCHEMA: the single source of truth for story rules (design: claude/design-v3.32-v3.34-redaktor.md).
   Pure data (no functions) so `node tools/schema.js` can dump it to JSON for tools/story-editor.html.
   - triggers: the signals the game sends (story.signal(type, ctx)); `ctx` = the context vars a trigger brings ($kid, $opp …),
     `params` = what the editor asks for (a date, a window, a scale).
   - facts: the flat summary GameState.facts() returns. type: number (min / max) | bool | enum (options) | date (ISO string).
     scope: 'game' (facts()), 'kid' (factOf(kidId, key)), 'pair' (pairFact(a, b, key)).
   - families: open-ended history facts (flag.<name>, count.<name>, rule.<id>.fired …), resolved by fact(key).
   - ops: the condition operators allowed per fact type.
   - effects: the v1 effect catalog with its limits (a rule cannot push the economy further; stronger = code, on purpose).
   - npcs: adults for labels (dialogue casting comes in v3.33).
   - roles (v3.34): story roles handed out at the season start (selector role:<id>, fact kid.role).
   Labels are for the editor and DEBUG.EXE (developer tools), EN + RU.
   ========================================================= */
const STORY_SCHEMA = {
  version: 1,
  triggers: [
    { id: 'time.date', group: 'time', label: { en: 'On a date (morning)', ru: 'В выбранный день (утро)' }, params: [{ id: 'date', type: 'date' }], ctx: [] },
    { id: 'time.window', group: 'time', label: { en: 'Every morning in a window', ru: 'Каждое утро в окне' },
      params: [{ id: 'from', type: 'date' }, { id: 'to', type: 'date' }], ctx: ['$daysLeft', '$fallback'] },
    { id: 'time.week', group: 'time', label: { en: 'Monday', ru: 'Понедельник' }, params: [], ctx: ['$week'] },
    { id: 'time.month', group: 'time', label: { en: '1st of the month (after KASSA)', ru: '1-е число (после KASSA)' }, params: [], ctx: ['$month'] },
    { id: 'match.end', group: 'match', label: { en: 'After a match', ru: 'После матча' }, params: [],
      ctx: ['$opp', '$gf', '$ga', '$res', '$margin', '$md', '$venue', '$scorers', '$motm', '$friendly'] },
    { id: 'kid.injury', group: 'kid', label: { en: 'A kid got injured', ru: 'Ребёнок травмирован' }, params: [], ctx: ['$kid', '$days'] },
    { id: 'kid.return', group: 'kid', label: { en: 'A kid is back from injury', ru: 'Вернулся после травмы' }, params: [], ctx: ['$kid', '$daysOut'] },
    { id: 'kid.bench', group: 'kid', label: { en: 'Bench streak reached the threshold', ru: 'Серия скамейки достигла порога' }, params: [], ctx: ['$kid', '$streak'] },
    { id: 'kid.leave', group: 'kid', label: { en: 'A kid left', ru: 'Ребёнок ушёл' }, params: [], ctx: ['$kid', '$why'] },
    { id: 'kid.join', group: 'kid', label: { en: 'A newcomer joined', ru: 'Пришёл новичок' }, params: [], ctx: ['$kid'] },
    { id: 'pair.clash', group: 'pair', label: { en: 'A clash', ru: 'Стычка' }, params: [], ctx: ['$a', '$b', '$cause'] },
    { id: 'pair.fight', group: 'pair', label: { en: 'A fight', ru: 'Драка' }, params: [], ctx: ['$a', '$b', '$cause'] },
    { id: 'pair.band', group: 'pair', label: { en: 'A pair moved to a new bond band', ru: 'Пара перешла в новую полосу связи' }, params: [], ctx: ['$a', '$b', '$band'] },
    { id: 'captain.change', group: 'team', label: { en: 'New captain', ru: 'Новый капитан' }, params: [], ctx: ['$kid', '$prev'] },
    { id: 'rep.change', group: 'team', label: { en: 'A scale changed', ru: 'Изменилась шкала' },
      params: [{ id: 'scale', type: 'enum', options: ['board', 'parents', 'squad'] }], ctx: ['$scale', '$from', '$to'] },
    { id: 'money.kassa', group: 'money', label: { en: 'KASSA closed', ru: 'Закрыта KASSA' }, params: [], ctx: ['$balance', '$level'] },
    { id: 'event.choice', group: 'story', label: { en: 'The coach answered an event', ru: 'Тренер ответил на событие' },
      params: [{ id: 'event', type: 'string' }], ctx: ['$event', '$choice', '$kid'] },   // v3.33: any event (old ones and sr:<rule> dialogues)
    { id: 'rule.done', group: 'story', label: { en: 'Another rule played', ru: 'Сыграло другое правило' }, params: [{ id: 'rule', type: 'rule' }], ctx: ['$rule', '$choice'] },
    { id: 'story.found', group: 'story', label: { en: 'A story was found in the chronicle', ru: 'В хронике найдена история' },
      params: [{ id: 'story', type: 'enum', options: ['benchToHero', 'comeback', 'slumpBreak', 'enemiesToFriends', 'newKidScores', 'captainFirstWin'] }],
      ctx: ['$story', '$kid', '$b'] },   // v3.34 SIFT (Monday + after the last league match)
    { id: 'rule.scheduled', group: 'story', label: { en: 'Scheduled run (effect "in N days")', ru: 'Отложенный запуск (эффект «через N дней»)' }, params: [], ctx: ['(source rule context)'] },
  ],
  facts: [
    // time
    { id: 'date', group: 'time', scope: 'game', type: 'date', label: { en: 'Date', ru: 'Дата' } },
    { id: 'weekday', group: 'time', scope: 'game', type: 'enum', options: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], label: { en: 'Weekday', ru: 'День недели' } },
    { id: 'month', group: 'time', scope: 'game', type: 'number', min: 1, max: 12, label: { en: 'Month', ru: 'Месяц' } },
    { id: 'phase', group: 'time', scope: 'game', type: 'enum', options: ['preseason', 'league', 'break'], label: { en: 'Season phase', ru: 'Фаза сезона' } },
    { id: 'md', group: 'time', scope: 'game', type: 'number', min: 0, max: 18, label: { en: 'League matches played', ru: 'Сыграно туров' } },
    { id: 'act', group: 'time', scope: 'game', type: 'number', min: 1, max: 4, label: { en: 'Act', ru: 'Акт' } },
    // v3.34 art pick (also usable in rules): the season by month, the part of the day (from the trigger or a cutscene frame)
    { id: 'time.season', group: 'time', scope: 'game', type: 'enum', options: ['summer', 'autumn', 'winter', 'spring'], label: { en: 'Season of the year', ru: 'Время года' } },
    { id: 'time.daypart', group: 'time', scope: 'game', type: 'enum', options: ['morning', 'day', 'evening', 'night'], label: { en: 'Part of the day', ru: 'Время суток' } },
    // v3.34 world: today's weather (the morning briefing) and the team's "weather" (Squad + average morale)
    { id: 'world.weather', group: 'world', scope: 'game', type: 'enum', options: ['heavyRain', 'rain', 'drizzle', 'overcast', 'fog', 'wind', 'clearCold', 'snow', 'sun'], label: { en: 'Weather today', ru: 'Погода сегодня' } },
    { id: 'team.mood', group: 'world', scope: 'game', type: 'enum', options: ['sunny', 'cloudy', 'stormy'], label: { en: 'Team mood', ru: 'Настроение команды' } },
    // table and form (league matches only)
    { id: 'table.pos', group: 'form', scope: 'game', type: 'number', min: 1, max: 10, label: { en: 'Table position', ru: 'Место в таблице' } },
    { id: 'form.winStreak', group: 'form', scope: 'game', type: 'number', min: 0, max: 18, label: { en: 'Wins in a row', ru: 'Побед подряд' } },
    { id: 'form.lossStreak', group: 'form', scope: 'game', type: 'number', min: 0, max: 18, label: { en: 'Losses in a row', ru: 'Поражений подряд' } },
    { id: 'form.unbeaten', group: 'form', scope: 'game', type: 'number', min: 0, max: 18, label: { en: 'Unbeaten run', ru: 'Без поражений подряд' } },
    { id: 'form.lossesLast4', group: 'form', scope: 'game', type: 'number', min: 0, max: 4, label: { en: 'Losses in the last 4', ru: 'Поражений за 4 тура' } },
    { id: 'form.goalsFor', group: 'form', scope: 'game', type: 'number', min: 0, max: 200, label: { en: 'Goals scored (season)', ru: 'Забито за сезон' } },
    { id: 'form.goalsAgainst', group: 'form', scope: 'game', type: 'number', min: 0, max: 200, label: { en: 'Goals conceded (season)', ru: 'Пропущено за сезон' } },
    // scales
    { id: 'rep.board', group: 'scales', scope: 'game', type: 'number', min: 0, max: 100, label: { en: 'Board trust', ru: 'Доверие Совета' } },
    { id: 'rep.parents', group: 'scales', scope: 'game', type: 'number', min: 0, max: 100, label: { en: 'Parents', ru: 'Родители' } },
    { id: 'rep.squad', group: 'scales', scope: 'game', type: 'number', min: 0, max: 100, label: { en: 'Squad', ru: 'Команда' } },
    { id: 'budget', group: 'scales', scope: 'game', type: 'number', min: -5000, max: 20000, label: { en: 'Academy money ($)', ru: 'Касса академии ($)' } },
    { id: 'ap', group: 'scales', scope: 'game', type: 'number', min: 0, max: 7, label: { en: 'Action points left this week', ru: 'Осталось ОД на неделю' } },
    // squad
    { id: 'squad.size', group: 'squad', scope: 'game', type: 'number', min: 0, max: 30, label: { en: 'Squad size', ru: 'Размер состава' } },
    { id: 'squad.injured', group: 'squad', scope: 'game', type: 'number', min: 0, max: 30, label: { en: 'Injured kids', ru: 'Травмированных' } },
    { id: 'squad.avgMorale', group: 'squad', scope: 'game', type: 'number', min: 0, max: 100, label: { en: 'Average morale', ru: 'Средняя мораль' } },
    { id: 'squad.minMorale', group: 'squad', scope: 'game', type: 'number', min: 0, max: 100, label: { en: 'Lowest morale', ru: 'Минимальная мораль' } },
    { id: 'squad.benchedLong', group: 'squad', scope: 'game', type: 'number', min: 0, max: 30, label: { en: 'On the bench ≥ 3 matches', ru: 'На скамейке ≥ 3 тура' } },
    // one kid (via the trigger's $kid or, from v3.33, a cast slot)
    { id: 'kid.morale', group: 'kid', scope: 'kid', type: 'number', min: 0, max: 100, label: { en: 'Morale', ru: 'Мораль' } },
    { id: 'kid.injured', group: 'kid', scope: 'kid', type: 'bool', label: { en: 'Injured', ru: 'Травмирован' } },
    { id: 'kid.inXI', group: 'kid', scope: 'kid', type: 'bool', label: { en: 'In the starting XI', ru: 'В стартовом составе' } },
    { id: 'kid.benchStreak', group: 'kid', scope: 'kid', type: 'number', min: 0, max: 99, label: { en: 'Bench streak', ru: 'Серия скамейки' } },
    { id: 'kid.goalsSeason', group: 'kid', scope: 'kid', type: 'number', min: 0, max: 100, label: { en: 'Goals this season', ru: 'Голов за сезон' } },
    { id: 'kid.wealth', group: 'kid', scope: 'kid', type: 'enum', options: ['rich', 'middle', 'poor'], label: { en: 'Family wealth (band)', ru: 'Достаток семьи (полоса)' } },
    { id: 'kid.isCaptain', group: 'kid', scope: 'kid', type: 'bool', label: { en: 'Captain', ru: 'Капитан' } },
    { id: 'kid.injuriesSeason', group: 'kid', scope: 'kid', type: 'number', min: 0, max: 20, label: { en: 'Injuries this season', ru: 'Травм за сезон' } },   // v3.33
    // v3.34 CASTING: the story role the kid got this season ('none' = no role); options = STORY_SCHEMA.roles ids
    { id: 'kid.role', group: 'kid', scope: 'kid', type: 'enum', options: ['none', 'poorHome', 'wellOff', 'wildcard'], label: { en: 'Story role', ru: 'Сюжетная роль' } },
    // v3.34 SIFT: this season's stories the kid is in (one fact per kid pattern of STORY_SCHEMA.sift)
    { id: 'kid.story.benchToHero', group: 'kid', scope: 'kid', type: 'bool', label: { en: 'Story: from the bench to a goal', ru: 'История: со скамейки — в голы' } },
    { id: 'kid.story.comeback', group: 'kid', scope: 'kid', type: 'bool', label: { en: 'Story: back from injury and scored', ru: 'История: вернулся после травмы и забил' } },
    { id: 'kid.story.enemiesToFriends', group: 'kid', scope: 'kid', type: 'bool', label: { en: 'Story: enemies became friends', ru: 'История: из врагов в друзья' } },
    { id: 'kid.story.newKidScores', group: 'kid', scope: 'kid', type: 'bool', label: { en: 'Story: the new kid scored', ru: 'История: новичок забил' } },
    { id: 'kid.story.captainFirstWin', group: 'kid', scope: 'kid', type: 'bool', label: { en: "Story: the captain's first win", ru: 'История: первая победа капитана' } },
    // a pair (via $a / $b)
    { id: 'pair.band', group: 'pair', scope: 'pair', type: 'enum', options: ['best', 'mates', 'neutral', 'cold', 'war'], label: { en: 'Bond band', ru: 'Полоса связи' } },
    { id: 'pair.cause', group: 'pair', scope: 'pair', type: 'enum', options: ['none', 'position', 'grudge', 'blame', 'envy', 'temper', 'unfair'], label: { en: 'Cause of the conflict', ru: 'Причина конфликта' } },
    { id: 'pair.clashes', group: 'pair', scope: 'pair', type: 'number', min: 0, max: 50, label: { en: 'Clashes this season', ru: 'Стычек за сезон' } },
  ],
  families: [
    { prefix: 'flag.', suffix: '', type: 'bool', label: { en: 'Flag', ru: 'Флаг' } },
    { prefix: 'count.', suffix: '', type: 'number', min: -999, max: 999, label: { en: 'Counter', ru: 'Счётчик' } },
    { prefix: 'rule.', suffix: '.fired', type: 'number', min: 0, max: 999, label: { en: 'Times a rule played', ru: 'Сколько раз сыграло правило' } },
    { prefix: 'rule.', suffix: '.daysAgo', type: 'number', min: -1, max: 9999, label: { en: 'Days since a rule played (−1 = never)', ru: 'Дней с последнего срабатывания (−1 = никогда)' } },
    { prefix: 'said.', suffix: '', type: 'bool', label: { en: 'Line already said', ru: 'Реплика уже звучала' } },
  ],
  ops: {
    number: ['=', '!=', '<', '<=', '>', '>='],
    bool: ['is', 'not'],
    enum: ['=', '!=', 'in'],
    date: ['=', '!=', '<', '<=', '>', '>='],
  },
  effects: [
    { id: 'flag', label: { en: 'Set / clear a flag', ru: 'Поставить / снять флаг' }, params: [{ id: 'name', type: 'string' }, { id: 'on', type: 'bool' }] },
    { id: 'count', label: { en: 'Counter ±', ru: 'Счётчик ±' }, params: [{ id: 'name', type: 'string' }, { id: 'by', type: 'number' }] },
    { id: 'morale', label: { en: 'Morale ±', ru: 'Мораль ±' }, params: [{ id: 'who', type: 'enum', options: ['$kid', 'all'] }, { id: 'by', type: 'number' }],
      limit: { kid: 20, all: 10 } },
    { id: 'bond', label: { en: 'Bond ±', ru: 'Связь ±' }, params: [{ id: 'a', type: 'slot' }, { id: 'b', type: 'slot' }, { id: 'by', type: 'number' }], limit: { abs: 20 } },
    { id: 'rep', label: { en: 'Scale ±', ru: 'Шкала ±' }, params: [{ id: 'scale', type: 'enum', options: ['board', 'parents', 'squad'] }, { id: 'by', type: 'number' }], limit: { abs: 15 } },
    { id: 'money', label: { en: 'Academy money ±', ru: 'Касса академии ±' }, params: [{ id: 'by', type: 'number' }], limit: { abs: 300 } },
    { id: 'schedule', label: { en: 'Run a rule in N days', ru: 'Запустить правило через N дней' }, params: [{ id: 'rule', type: 'rule' }, { id: 'days', type: 'number' }], limit: { min: 1 } },
    { id: 'gameOver', label: { en: 'Game over (ending)', ru: 'Конец игры (концовка)' }, params: [{ id: 'ending', type: 'string' }], limit: { only: 'cutscene' } },
  ],
  /* v3.33: who fills a cast slot. arg: 'slot' = another slot's name, 'fact' = a kid fact id (number), 'npc' = an npcs id.
     ctx = the trigger must bring that var (else the slot is empty). kind: what the slot holds (kid id / adult). */
  selectors: [
    { id: '$kid', arg: null, kind: 'kid', ctx: '$kid', label: { en: 'The kid from the trigger', ru: 'Ребёнок из триггера' } },
    { id: '$a', arg: null, kind: 'kid', ctx: '$a', label: { en: 'Kid A of the pair', ru: 'Ребёнок A из пары' } },
    { id: '$b', arg: null, kind: 'kid', ctx: '$b', label: { en: 'Kid B of the pair', ru: 'Ребёнок B из пары' } },
    { id: '$motm', arg: null, kind: 'kid', ctx: '$motm', label: { en: 'Man of the match', ru: 'Лучший игрок матча' } },
    { id: '$prev', arg: null, kind: 'kid', ctx: '$prev', label: { en: 'The previous captain', ru: 'Прежний капитан' } },
    { id: '$scorers[0]', arg: null, kind: 'kid', ctx: '$scorers', label: { en: 'The first scorer', ru: 'Автор первого гола' } },
    { id: 'captain', arg: null, kind: 'kid', label: { en: 'The captain', ru: 'Капитан' } },
    { id: 'role', arg: 'role', kind: 'kid', label: { en: 'The kid with a story role', ru: 'Ребёнок с сюжетной ролью' } },   // v3.34 CASTING
    { id: 'npc', arg: 'npc', kind: 'adult', label: { en: 'An adult (NPC)', ru: 'Взрослый (NPC)' } },
    { id: 'parent', arg: 'slot', kind: 'adult', label: { en: "A kid's parent", ru: 'Родитель ребёнка' } },
    { id: 'query:bestFriend', arg: 'slot', kind: 'kid', label: { en: 'Best friend of…', ru: 'Лучший друг…' } },
    { id: 'query:enemy', arg: 'slot', kind: 'kid', label: { en: 'Worst bond of…', ru: 'Худшие отношения у…' } },
    { id: 'query:top', arg: 'fact', kind: 'kid', label: { en: 'Highest by a kid fact', ru: 'Лучший по факту' } },
    { id: 'query:bottom', arg: 'fact', kind: 'kid', label: { en: 'Lowest by a kid fact', ru: 'Худший по факту' } },
    { id: 'query:witness', arg: null, kind: 'kid', label: { en: 'Someone who is here today', ru: 'Кто-то из пришедших сегодня' } },
  ],
  /* slot filters (kid slots); different slots are always different kids */
  slotFilters: [
    { id: 'present', label: { en: 'here today', ru: 'сегодня на месте' } },
    { id: 'fit', label: { en: 'not injured', ru: 'не травмирован' } },
  ],
  /* v3.34 SIFT — story patterns over the chronicle (data, matched by StorySift in 05h-sift.js). A pattern = ordered steps; a step matches
     one chronicle entry: t (type or list), bind { var: field } (first time: binds; later: the entry must belong to that kid / pair),
     pair [varA, varB] (the entry's a / b = that pair, any order), eq { field: value }, in { field: [values] }, gte { field: n },
     has { arrayField: var } (e.g. the kid is among $scorers), not { field: value } (skipped entirely, e.g. friendlies),
     within N (days after the previous step), first (only the next such entry counts), run N (N such entries in a row).
     who = the vars that name the kids of the story ([] = the team). */
  sift: [
    { id: 'benchToHero', label: { en: 'Bench → goal', ru: 'Скамейка → гол' }, who: ['k'], steps: [
      { t: 'kid.bench', bind: { k: 'kid' } },
      { t: 'match.end', has: { scorers: 'k' }, within: 14 }] },
    { id: 'comeback', label: { en: 'Injury → back → goal', ru: 'Травма → возвращение → гол' }, who: ['k'], steps: [
      { t: 'kid.injury', bind: { k: 'kid' }, gte: { days: 14 } },
      { t: 'kid.return', bind: { k: 'kid' }, first: true },
      { t: 'match.end', has: { scorers: 'k' }, within: 21 }] },
    { id: 'slumpBreak', label: { en: '3 losses in a row → a win', ru: '3 поражения подряд → победа' }, who: [], steps: [
      { t: 'match.end', not: { friendly: true }, eq: { res: 'L' }, run: 3 },
      { t: 'match.end', not: { friendly: true }, eq: { res: 'W' }, first: true }] },
    { id: 'enemiesToFriends', label: { en: 'Clash → mates', ru: 'Стычка → приятели' }, who: ['a', 'b'], steps: [
      { t: ['pair.clash', 'pair.fight'], bind: { a: 'a', b: 'b' } },
      { t: 'pair.band', pair: ['a', 'b'], in: { band: ['mates', 'best'] }, within: 45 }] },
    { id: 'newKidScores', label: { en: 'Newcomer → goal', ru: 'Новичок → гол' }, who: ['k'], steps: [
      { t: 'kid.join', bind: { k: 'kid' }, not: { back: true } },
      { t: 'match.end', has: { scorers: 'k' }, within: 30 }] },
    { id: 'captainFirstWin', label: { en: 'New captain → win next match', ru: 'Новый капитан → победа в следующем матче' }, who: ['k'], steps: [
      { t: 'captain.change', bind: { k: 'kid' } },
      { t: 'match.end', eq: { res: 'W' }, first: true }] },
  ],
  /* v3.34 CASTING — story roles, handed out once a season (StoryCasting in 05i-casting.js). A role = id, label, req (conditions on the
     kid, the rules' language, the kid is $kid: { f: 'kid.wealth', of: '$kid', op: '=', v: 'poor' }), fallback: 'any' (nobody fits →
     any kid without a role) | 'none' (the role stays empty). Schema order = casting order. One kid — one role.
     v3.34: STUBS (the mechanism only) — the real roles and their requirements come with "Moving In" (v3.35). */
  roles: [
    { id: 'poorHome', stub: true, label: { en: 'Stub: a kid from a hard-up family', ru: 'Заглушка: ребёнок из бедной семьи' }, fallback: 'none',
      req: [{ f: 'kid.wealth', of: '$kid', op: '=', v: 'poor' }] },
    { id: 'wellOff', stub: true, label: { en: 'Stub: a kid from a well-off family', ru: 'Заглушка: ребёнок из обеспеченной семьи' }, fallback: 'any',
      req: [{ f: 'kid.wealth', of: '$kid', op: '!=', v: 'poor' }] },
    { id: 'wildcard', stub: true, label: { en: 'Stub: anyone', ru: 'Заглушка: кто угодно' }, fallback: 'none', req: [] },
  ],
  npcs: [
    { id: 'bailey', name: { en: 'Mr Bailey', ru: 'мистер Бейли' } },
    { id: 'maggie', name: { en: 'Maggie', ru: 'Мэгги' } },
    { id: 'fletcher', name: { en: 'Fletcher', ru: 'Флетчер' } },
    { id: 'bernie', name: { en: 'Bernie', ru: 'Берни' } },
    { id: 'duffy', name: { en: 'Mrs Duffy', ru: 'миссис Даффи' } },
  ],
};
