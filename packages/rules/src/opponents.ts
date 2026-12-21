// Weekly opponents (GAME_DESIGN §8): a real small town and a nickname for putting things
// off, starting with the same letter (the Pontiac Procrastinators, the Litchfield Last
// Minutemen). Deterministic from a seed; the server stores the name, seed and colors on the
// series, and passes the names already played so a town doesn't come round again until
// every one has been played.

import { convertedSeason, RACE_MARKS_FROM_SERIES, REGULAR_SERIES, seasonFormat, type PlayoffsFrom } from './playoffs';

/** Small towns and small cities, by first letter. Each appears once. */
const TOWNS: Record<string, readonly string[]> = {
  A: ['Alpena', 'Ashtabula', 'Abilene', 'Ames', 'Athens', 'Antigo'],
  B: ['Bemidji', 'Bozeman', 'Bangor', 'Beloit', 'Brainerd', 'Buckhannon'],
  C: ['Chillicothe', 'Cheboygan', 'Crookston', 'Clarksdale', 'Cody', 'Cortland'],
  D: ['Dubuque', 'Decorah', 'Dothan', 'Dillon', 'Defiance', 'Dodge City'],
  E: ['Elkhart', 'Escanaba', 'Emporia', 'Eureka', 'Elko', 'Effingham'],
  F: ['Frostburg', 'Fairbanks', 'Flagstaff', 'Fond du Lac', 'Fremont', 'Findlay'],
  G: ['Galena', 'Gillette', 'Gatlinburg', 'Grinnell', 'Glasgow', 'Gunnison'],
  H: ['Hibbing', 'Hannibal', 'Hays', 'Houghton', 'Hazard', 'Hood River'],
  I: ['Ishpeming', 'Ithaca', 'Iola', 'Ironwood', 'Independence', 'Idaho Falls'],
  J: ['Joplin', 'Jasper', 'Juneau', 'Jamestown', 'Jackson Hole', 'Janesville'],
  K: ['Kalamazoo', 'Keokuk', 'Kenosha', 'Kearney', 'Ketchikan', 'Kokomo'],
  L: ['Litchfield', 'Lincoln', 'Laramie', 'Lodi', 'Lake Placid', 'Leadville'],
  M: ['Muncie', 'Mankato', 'Marquette', 'Moab', 'Minot', 'Mount Airy'],
  N: ['Natchez', 'Nacogdoches', 'Newport', 'Nome', 'Norwalk', 'New Ulm'],
  O: ['Oshkosh', 'Ottumwa', 'Oneonta', 'Ouray', 'Oxford', 'Ogallala'],
  P: ['Pontiac', 'Paducah', 'Peoria', 'Petoskey', 'Pocatello', 'Pella'],
  Q: ['Quincy', 'Quitman', 'Quakertown'],
  R: ['Rapid City', 'Red Wing', 'Rolla', 'Roswell', 'Rhinelander', 'Rexburg'],
  S: ['Sheboygan', 'Sandusky', 'Saginaw', 'Sedona', 'Stillwater', 'Spearfish'],
  T: ['Tupelo', 'Traverse City', 'Truckee', 'Taos', 'Tomah', 'Tillamook'],
  W: ['Wausau', 'Walla Walla', 'Winona', 'Wapakoneta', 'Wichita Falls', 'Woodstock'],
  Y: ['Ypsilanti', 'Yankton', 'Yreka', 'Yakima', 'Yuma'],
};

/** Nicknames for putting things off, by first letter (to match the town). */
const NICKNAMES: Record<string, readonly string[]> = {
  A: ['Afternooners', 'Armchairs', 'Alarm Snoozers', 'Also-Rans'],
  B: ['Backloggers', 'Bingers', 'Blanket Hogs', 'Bedbugs'],
  C: ['Couch Potatoes', 'Catnappers', 'Cancellers', 'Crammers'],
  D: ['Dawdlers', 'Daydreamers', 'Deadline Dodgers', 'Doomscrollers'],
  E: ['Excuse Makers', 'Eleventh Hours', 'Extensions', 'Easy Chairs'],
  F: ['Foot Draggers', 'Fritterers', 'Forgetters', 'Fence Sitters'],
  G: ['Goof-Offs', 'Groggies', 'Get-Arounders', 'Grumblers'],
  H: ['Hibernators', 'Hesitators', 'Homebodies', 'Hammocks'],
  I: ['Idlers', 'Idle Hands', 'Indecisives', 'In-a-Minutes'],
  J: ['Just-a-Minutes', 'Jammies', 'Junk Drawers', 'Jet Laggers'],
  K: ['Kickbacks', 'Kick-the-Cans', 'Kettle Watchers', 'Kill-Times'],
  L: ['Last Minutemen', 'Lazies', 'Loafers', 'Loungers', 'Layabouts', 'Latecomers'],
  M: ['Mañanas', 'Meanderers', 'Moseyers', 'Mopers'],
  N: ['Nappers', 'Nightcaps', 'Not-Todays', 'Nodders'],
  O: ['Oversleepers', 'Old Habits', 'Off-Days', 'Ottomans'],
  P: ['Procrastinators', 'Pajamas', 'Ponderers', 'Putter-Offers'],
  Q: ['Quiet Quitters', 'Quick Breaks', 'Quilts'],
  R: ['Reschedulers', 'Recliners', 'Remotes', 'Rerunners'],
  S: ['Slackers', 'Sloths', 'Snoozers', 'Sleepyheads', 'Stallers', 'Scrollers'],
  T: ['Tomorrowers', 'Time Wasters', 'Tardies', 'Turtles'],
  W: ['Wafflers', 'Wait-and-Sees', 'Wanderers', 'Whenevers'],
  Y: ['Yawners', 'Yesterdays', 'Yeah-Laters', 'Yo-Yos'],
};

/**
 * The longest a new team's name may be, so it fits a standings row. Existing teams keep
 * their names, whatever their length: names never change once given.
 */
export const TEAM_NAME_MAX = 23;

/** Every town, in a fixed order. */
export const OPPONENT_TOWNS: readonly string[] = Object.values(TOWNS).flat();

/** [primary, secondary] pairs chosen for contrast on light and dark backgrounds. */
const COLOR_PAIRS = [
  ['#1D3557', '#F1C453'],
  ['#7B2D26', '#F4E9D8'],
  ['#2B2D42', '#EF233C'],
  ['#264653', '#E9C46A'],
  ['#3D405B', '#F2CC8F'],
  ['#5F0F40', '#FB8B24'],
  ['#0B3954', '#BFD7EA'],
  ['#283618', '#DDA15E'],
  ['#4A4E69', '#C9ADA7'],
  ['#3A0CA3', '#F72585'],
  ['#006D77', '#FFDDD2'],
  ['#432818', '#FFE6A7'],
  ['#14213D', '#FCA311'],
  ['#9D0208', '#FFBA08'],
  ['#1B4332', '#B7E4C7'],
  ['#3C096C', '#E0AAFF'],
  ['#023E8A', '#90E0EF'],
  ['#6A040F', '#E9D8A6'],
  ['#2F3E46', '#CAD2C5'],
  ['#7F4F24', '#EDE0D4'],
  ['#0F4C5C', '#FB8B24'],
  ['#22223B', '#9A8C98'],
  ['#540B0E', '#FFF3B0'],
  ['#005F73', '#EE9B00'],
  ['#3D0C02', '#F0A202'],
  ['#1A535C', '#FFE66D'],
  ['#2D3142', '#EF8354'],
  ['#4F000B', '#FF7F51'],
  ['#081C15', '#95D5B2'],
  ['#370617', '#F48C06'],
] as const;

export interface Opponent {
  seed: number;
  city: string;
  mascot: string;
  name: string;
  colors: readonly [string, string];
  /** Up to three letters for the badge, e.g. "LLM". */
  abbreviation: string;
}

/** FNV-1a 32-bit hash, for turning `${userId}:${season}:${series}` into a seed. */
export function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(list: readonly T[], random: () => number): T {
  return list[Math.floor(random() * list.length)] as T;
}

/** Up to three letters for a badge, from a team name: "Litchfield Last Minutemen" → "LLM". */
export function opponentAbbreviation(name: string): string {
  return name
    .split(/\s+/)
    .filter((word) => /^\p{L}/u.test(word))
    .map((word) => word[0]!.toUpperCase())
    .join('')
    .slice(0, 3);
}

/** The town a team name starts with, if it's one of ours (null for the old names). */
export function opponentTown(name: string): string | null {
  return OPPONENT_TOWNS.find((town) => name === town || name.startsWith(`${town} `)) ?? null;
}

/**
 * The opponent for `seed`. Towns in `played` (team names already faced) are skipped until
 * every town has been played, so no town comes round twice before then.
 */
export function generateOpponent(seed: number, played: Iterable<string> = []): Opponent {
  const random = mulberry32(seed);
  const used = new Set<string>();
  for (const name of played) {
    const town = opponentTown(name);
    if (town) used.add(town);
  }
  const fresh = OPPONENT_TOWNS.filter((town) => !used.has(town));
  const city = pick(fresh.length > 0 ? fresh : OPPONENT_TOWNS, random);
  const mascot = pick(NICKNAMES[city[0]!.toUpperCase()]!, random);
  const colors = pick(COLOR_PAIRS, random);
  const name = `${city} ${mascot}`;
  return { seed: seed >>> 0, city, mascot, name, colors, abbreviation: opponentAbbreviation(name) };
}

// ── Leagues (v1.3) ──────────────────────────────────────────────────────────
//
// Each player has their own league of 29 teams; they're the 30th. The hierarchy is league,
// conferences, divisions, teams: every season the 30 are dealt into two conferences of three
// five-team divisions, like MLB, and every team plays 84 games. The player's 12 series:
// their 4 division rivals, 5 teams from the rest of their conference and 3 from the other
// conference (MLB's balanced schedule, scaled), choosing teams they haven't faced in longest
// first. The other teams play a schedule by the same rules (leagueRounds), their results
// drawn from a strength each team gets for the season, so the standings are a real race.
// No playoffs: titles go to the best regular-season record.

/** Teams in a player's league besides them. */
export const LEAGUE_SIZE = 29;
/** The player's id in a season's tables (teams 0–28 are their league's). */
export const YOU = 29;
export const TEAM_COUNT = 30;
export const DIVISION_SIZE = 5;
/** The player's series each season, by tier. */
export const SCHEDULE_TIERS = { division: 4, regular: 5, irregular: 3 } as const;
export type OpponentTier = keyof typeof SCHEDULE_TIERS;

/** The two conferences and their divisions, as shown in standings. */
export const CONFERENCE_NAMES = ['Early Bird Conference', 'Night Owl Conference'] as const;
/** Short forms for the division names: "EBC Central". */
export const CONFERENCE_ABBREVIATIONS = ['EBC', 'NOC'] as const;
export const DIVISION_NAMES = ['East', 'Central', 'West'] as const;

export interface LeagueTeam {
  /** 0–28: the team's place in the player's league. */
  slot: number;
  seed: number;
  city: string;
  mascot: string;
  name: string;
  colors: readonly [string, string];
}

export function shuffle<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The seed a player's league and seasons are drawn from. */
export function leagueSeedFor(userId: string): number {
  return hashSeed(`league:${userId}`);
}

/**
 * A player's league: 29 teams, every town and nickname different, each in its own colors.
 * Drawn once (the server stores it).
 */
export function generateLeague(seed: number): LeagueTeam[] {
  const random = mulberry32(seed);
  const towns = shuffle(OPPONENT_TOWNS, random);
  const colors = shuffle(COLOR_PAIRS, random);
  const usedNicknames = new Set<string>();
  const teams: LeagueTeam[] = [];
  for (const city of towns) {
    if (teams.length === LEAGUE_SIZE) break;
    const options = (NICKNAMES[city[0]!.toUpperCase()] ?? []).filter(
      (n) => !usedNicknames.has(n) && `${city} ${n}`.length <= TEAM_NAME_MAX,
    );
    if (options.length === 0) continue;
    const mascot = pick(options, random);
    usedNicknames.add(mascot);
    teams.push({
      slot: teams.length,
      seed: Math.floor(random() * 4294967296) >>> 0,
      city,
      mascot,
      name: `${city} ${mascot}`,
      colors: colors[teams.length % colors.length]!,
    });
  }
  return teams;
}

/** A team name that's too long, or uses a nickname that's been retired. */
export function teamNameNeedsReplacing(name: string): boolean {
  if (name.length > TEAM_NAME_MAX) return true;
  const town = OPPONENT_TOWNS.find((t) => name.startsWith(`${t} `));
  const mascot = town ? name.slice(town.length + 1) : null;
  return mascot === null || !(NICKNAMES[town![0]!.toUpperCase()] ?? []).includes(mascot);
}

/**
 * A new name for one team in a league: a town and nickname no other team in it uses, that
 * fits TEAM_NAME_MAX. Same first letter as ever.
 */
export function replacementTeamName(others: readonly string[], seed: number): string {
  const random = mulberry32(seed);
  const usedTowns = new Set<string>();
  const usedNicknames = new Set<string>();
  for (const name of others) {
    const town = OPPONENT_TOWNS.find((t) => name.startsWith(`${t} `));
    if (!town) continue;
    usedTowns.add(town);
    usedNicknames.add(name.slice(town.length + 1));
  }
  for (const city of shuffle(OPPONENT_TOWNS, random)) {
    if (usedTowns.has(city)) continue;
    const options = (NICKNAMES[city[0]!.toUpperCase()] ?? []).filter(
      (n) => !usedNicknames.has(n) && `${city} ${n}`.length <= TEAM_NAME_MAX,
    );
    if (options.length > 0) return `${city} ${pick(options, random)}`;
  }
  return pick(OPPONENT_TOWNS.filter((t) => !usedTowns.has(t)), random);
}

/** A season's alignment: six divisions of five team ids (0–2 one league, 3–5 the other). */
export interface SeasonAlignment {
  divisions: number[][];
  divisionOf: (team: number) => number;
  conferenceOf: (team: number) => 0 | 1;
}

/** The season's two conferences and six divisions, dealt again every season. */
export function seasonAlignment(leagueSeed: number, seasonNumber: number): SeasonAlignment {
  const random = mulberry32(hashSeed(`${leagueSeed}:align:${seasonNumber}`));
  const ids = shuffle(
    Array.from({ length: TEAM_COUNT }, (_, i) => i),
    random,
  );
  const divisions = Array.from({ length: 6 }, (_, d) => ids.slice(d * DIVISION_SIZE, (d + 1) * DIVISION_SIZE));
  const division = new Map<number, number>();
  divisions.forEach((teams, d) => teams.forEach((t) => division.set(t, d)));
  return {
    divisions,
    divisionOf: (team) => division.get(team)!,
    conferenceOf: (team) => (division.get(team)! < 3 ? 0 : 1),
  };
}

export interface ScheduledOpponent {
  slot: number;
  tier: OpponentTier;
}

const scheduleCache = new Map<string, { list: ScheduledOpponent[]; lastSeen: Map<number, number> }>();

/** A 2.0 season's regular-season series, by tier (GAME_DESIGN §8a). */
export const PLAYOFF_SCHEDULE_TIERS = { division: 4, regular: 3, irregular: 2 } as const;

const fromKey = (from: PlayoffsFrom) => (from === null ? '-' : `${from.season}.${from.fromSeries}`);

/**
 * The player's regular-season opponents for a season, in order (12 for a 1.x season, 9
 * for a 2.0 one), and when each team was last faced (season number) by the end of it.
 * Teams faced longest ago (or never) are chosen first, so every team comes round within
 * about a year. A season that converted to 2.0 part-way keeps the series it had played
 * and draws the rest.
 */
function seasonPlan(
  leagueSeed: number,
  seasonNumber: number,
  from: PlayoffsFrom,
): { list: ScheduledOpponent[]; lastSeen: Map<number, number> } {
  const key = `${leagueSeed}:${seasonNumber}:${fromKey(from)}`;
  const cached = scheduleCache.get(key);
  if (cached) return cached;
  const before = seasonNumber > 1 ? seasonPlan(leagueSeed, seasonNumber - 1, from) : { list: [], lastSeen: new Map<number, number>() };
  const random = mulberry32(hashSeed(`${leagueSeed}:schedule:${seasonNumber}`));
  const align = seasonAlignment(leagueSeed, seasonNumber);
  const mine = align.divisionOf(YOU);
  const myConference = align.conferenceOf(YOU);
  const others = Array.from({ length: LEAGUE_SIZE }, (_, i) => i);
  const rivals = align.divisions[mine]!.filter((t) => t !== YOU);
  const conferenceTeams = others.filter((t) => align.conferenceOf(t) === myConference && align.divisionOf(t) !== mine);
  const otherConference = others.filter((t) => align.conferenceOf(t) !== myConference);
  const staleFirst = (teams: number[], count: number) =>
    shuffle(teams, random)
      .sort((a, b) => (before.lastSeen.get(a) ?? 0) - (before.lastSeen.get(b) ?? 0))
      .slice(0, count);
  const tiered = (tiers: { division: number; regular: number; irregular: number }) =>
    shuffle(
      [
        ...rivals.map((slot) => ({ slot, tier: 'division' as const })),
        ...staleFirst(conferenceTeams, tiers.regular).map((slot) => ({ slot, tier: 'regular' as const })),
        ...staleFirst(otherConference, tiers.irregular).map((slot) => ({ slot, tier: 'irregular' as const })),
      ],
      random,
    );

  let list: ScheduledOpponent[];
  if (seasonFormat(from, seasonNumber) === 'classic') {
    list = tiered(SCHEDULE_TIERS);
    avoidOpeningWithLastOpponent(list, before.list);
  } else if (!convertedSeason(from, seasonNumber)) {
    list = tiered(PLAYOFF_SCHEDULE_TIERS);
    avoidOpeningWithLastOpponent(list, before.list);
  } else {
    // Converted part-way: the 1.x series already played stay exactly as they were (the
    // same draw a 1.x season makes); the rest of the 9 are drawn toward 2.0's tiers.
    const classic = tiered(SCHEDULE_TIERS);
    avoidOpeningWithLastOpponent(classic, before.list);
    const kept = classic.slice(0, from!.fromSeries - 1);
    const played = new Set(kept.map((x) => x.slot));
    const count = (tier: OpponentTier) => kept.filter((x) => x.tier === tier).length;
    let slots = Math.max(0, REGULAR_SERIES - kept.length);
    const drawn: ScheduledOpponent[] = [];
    const take = (teams: number[], n: number, tier: OpponentTier) => {
      const fresh = staleFirst(
        teams.filter((t) => !played.has(t)),
        Math.min(slots, Math.max(0, n)),
      );
      for (const slot of fresh) {
        drawn.push({ slot, tier });
        played.add(slot);
        slots--;
      }
    };
    take(rivals, rivals.length, 'division');
    take(conferenceTeams, PLAYOFF_SCHEDULE_TIERS.regular - count('regular'), 'regular');
    take(otherConference, PLAYOFF_SCHEDULE_TIERS.irregular - count('irregular'), 'irregular');
    take(conferenceTeams, slots, 'regular');
    take(otherConference, slots, 'irregular');
    list = [...kept, ...shuffle(drawn, random)];
  }

  const lastSeen = new Map(before.lastSeen);
  for (const x of list) lastSeen.set(x.slot, seasonNumber);
  const plan = { list, lastSeen };
  if (scheduleCache.size > 2000) scheduleCache.clear();
  scheduleCache.set(key, plan);
  return plan;
}

/** Not the team that closed last season's regular season. */
function avoidOpeningWithLastOpponent(list: ScheduledOpponent[], previous: readonly ScheduledOpponent[]): void {
  const last = previous.at(-1)?.slot;
  if (last !== undefined && list[0]!.slot === last) {
    const swap = list.findIndex((x) => x.slot !== last);
    [list[0], list[swap]] = [list[swap]!, list[0]!];
  }
}

/** The player's regular-season opponents for a season: Series 1–12 (1.x) or 1–9 (2.0). */
export function seasonSchedule(leagueSeed: number, seasonNumber: number, from: PlayoffsFrom = null): ScheduledOpponent[] {
  return seasonPlan(leagueSeed, seasonNumber, from).list;
}

/**
 * Which league team a regular-season series is against (`seriesNumber` 1–12, or 1–9 in a
 * 2.0 season; a 2.0 season's playoff weeks come from `postseasonOpponent`). A Head Start
 * week (series 0) gets a team from the other conference that isn't on the season's schedule.
 */
export function scheduledOpponent(leagueSeed: number, seasonNumber: number, seriesNumber: number, from: PlayoffsFrom = null): ScheduledOpponent {
  const list = seasonSchedule(leagueSeed, seasonNumber, from);
  if (seriesNumber > list.length) {
    throw new RangeError(`Series ${seriesNumber} of season ${seasonNumber} is a playoff week: use postseasonOpponent`);
  }
  if (seriesNumber >= 1) return list[seriesNumber - 1]!;
  const align = seasonAlignment(leagueSeed, seasonNumber);
  const onSchedule = new Set(list.map((x) => x.slot));
  const slot = Array.from({ length: LEAGUE_SIZE }, (_, i) => i).find(
    (t) => align.conferenceOf(t) !== align.conferenceOf(YOU) && !onSchedule.has(t),
  )!;
  return { slot, tier: 'irregular' };
}

// ── The whole league's schedule ─────────────────────────────────────────────

const roundsCache = new Map<string, number[][] | null>();

/**
 * Every team's opponent, week by week, for a season: `rounds[week][team]` is who `team`
 * plays that week. Every team follows the player's rules (GAME_DESIGN §8): its 4 division
 * rivals once each, then the season's share of teams from the rest of its conference and
 * from the other conference (5 and 3 in 1.x, 3 and 2 in 2.0), never the same team twice,
 * and the player's own schedule exactly as drawn.
 *
 * One team in each conference plays one game off that split. A conference has 15 teams,
 * so every week an odd number of them play the other conference, and over the season the
 * total has to match the number of weeks (odd or even): in 1.x that team plays 6 and 2, in
 * 2.0 it plays 2 and 3. Division games stay exact for everyone.
 *
 * A season that converted to 2.0 part-way keeps the weeks it had already played as they
 * were; the rest are drawn without repeats, division games first.
 *
 * Built a week at a time with a little backtracking, from a seed, so it's the same every
 * time; null only if no schedule is found (the standings then fall back to random pairs).
 */
export function leagueRounds(leagueSeed: number, seasonNumber: number, from: PlayoffsFrom = null): number[][] | null {
  const playoffs = seasonFormat(from, seasonNumber) === 'playoffs';
  // Before 2.0 a season's rounds don't depend on when 2.0 arrives.
  const key = `${leagueSeed}:${seasonNumber}:${playoffs ? fromKey(from) : '-'}`;
  if (roundsCache.has(key)) return roundsCache.get(key)!;
  const schedule = seasonSchedule(leagueSeed, seasonNumber, from);
  const align = seasonAlignment(leagueSeed, seasonNumber);
  const tierOf = (a: number, b: number) =>
    align.divisionOf(a) === align.divisionOf(b) ? 0 : align.conferenceOf(a) === align.conferenceOf(b) ? 1 : 2;
  let found: number[][] | null = null;
  if (convertedSeason(from, seasonNumber)) {
    const before = leagueRounds(leagueSeed, seasonNumber, null)?.slice(0, from!.fromSeries - 1) ?? null;
    if (before) {
      // What each team still owes toward 2.0's split, after the weeks already played.
      const quotas = Array.from({ length: TEAM_COUNT }, () => [
        PLAYOFF_SCHEDULE_TIERS.division,
        PLAYOFF_SCHEDULE_TIERS.regular,
        PLAYOFF_SCHEDULE_TIERS.irregular,
      ]);
      for (const round of before) round.forEach((b, a) => quotas[a]![tierOf(a, b)]!--);
      for (let attempt = 0; attempt < 40 && found === null; attempt++) {
        const random = mulberry32(hashSeed(`${leagueSeed}:rounds:${seasonNumber}:${fromKey(from)}:${attempt}`));
        found = drawRounds(random, schedule, quotas, tierOf, before);
      }
    }
  } else {
    const tiers = playoffs ? PLAYOFF_SCHEDULE_TIERS : SCHEDULE_TIERS;
    const quota = [tiers.division, tiers.regular, tiers.irregular];
    // 1.x: one more conference game for the odd team; 2.0: one more against the other conference.
    const shift = quota[2]! % 2 === schedule.length % 2 ? 0 : playoffs ? 1 : -1;
    for (let attempt = 0; attempt < 40 && found === null; attempt++) {
      const random = mulberry32(hashSeed(`${leagueSeed}:rounds:${seasonNumber}${playoffs ? ':2.0' : ''}:${attempt}`));
      const quotas = Array.from({ length: TEAM_COUNT }, () => [...quota]);
      for (const conference of [0, 1]) {
        const teams = Array.from({ length: LEAGUE_SIZE }, (_, t) => t).filter((t) => align.conferenceOf(t) === conference);
        const odd = teams[Math.floor(random() * teams.length)]!;
        quotas[odd]![1]! -= shift;
        quotas[odd]![2]! += shift;
      }
      found = drawRounds(random, schedule, quotas, tierOf);
    }
  }
  if (roundsCache.size > 500) roundsCache.clear();
  roundsCache.set(key, found);
  return found;
}

function drawRounds(
  random: () => number,
  schedule: readonly ScheduledOpponent[],
  quotas: readonly (readonly number[])[],
  tierOf: (a: number, b: number) => number,
  played: readonly number[][] = [],
): number[][] | null {
  const need = quotas.map((q) => [...q]);
  const met = new Set<number>();
  const pairKey = (a: number, b: number) => (a < b ? a * TEAM_COUNT + b : b * TEAM_COUNT + a);
  for (const round of played) round.forEach((b, a) => met.add(pairKey(a, b)));
  // After weeks already played the quotas can't all be met exactly: they only order the
  // choices, and the one rule is no repeats.
  const exact = played.length === 0;
  const allowed = (a: number, b: number) => {
    const tier = tierOf(a, b);
    return !met.has(pairKey(a, b)) && (!exact || (need[a]![tier]! > 0 && need[b]![tier]! > 0));
  };
  const pair = (partner: number[], a: number, b: number, on: boolean) => {
    const tier = tierOf(a, b);
    need[a]![tier]! += on ? -1 : 1;
    need[b]![tier]! += on ? -1 : 1;
    if (on) met.add(pairKey(a, b));
    else met.delete(pairKey(a, b));
    partner[a] = on ? b : -1;
    partner[b] = on ? a : -1;
  };
  const rounds: number[][] = played.map((round) => [...round]);
  for (let week = played.length; week < schedule.length; week++) {
    const partner = new Array<number>(TEAM_COUNT).fill(-1);
    const opponent = schedule[week]!.slot;
    if (!allowed(YOU, opponent)) return null;
    pair(partner, YOU, opponent, true);
    let budget = 600;
    // Pair the most constrained team first, with the partner whose shared need is greatest.
    const solve = (free: number[]): boolean => {
      if (free.length === 0) return true;
      if (--budget < 0) return false;
      let team = -1;
      let options: number[] | null = null;
      for (const t of free) {
        const opts = free.filter((u) => u !== t && allowed(t, u));
        if (options === null || opts.length < options.length) {
          team = t;
          options = opts;
          if (opts.length === 0) return false;
        }
      }
      // Division games first when they're due: a five-team division can only fit two of
      // its games into a week, so they can't all be left to the end.
      const left = schedule.length - week;
      const urgency = (u: number) => {
        const tier = tierOf(team, u);
        return ((need[team]![tier]! + need[u]![tier]!) / left) * (tier === 0 ? 3 : 1);
      };
      const ordered = shuffle(options!, random).sort((x, y) => urgency(y) - urgency(x));
      for (const u of ordered) {
        pair(partner, team, u, true);
        if (solve(free.filter((t) => t !== team && t !== u))) return true;
        pair(partner, team, u, false);
      }
      return false;
    };
    const free = Array.from({ length: TEAM_COUNT }, (_, t) => t).filter((t) => t !== YOU && t !== opponent);
    if (!solve(free)) return null;
    rounds.push(partner);
  }
  return rounds;
}

// ── Standings ───────────────────────────────────────────────────────────────

/** One of the player's games, as standings count it. */
export interface StandingsGame {
  /** 1–12. */
  seriesNumber: number;
  /** 1–7. */
  gameNumber: number;
  /** null: not decided (not played yet, or a no-decision). */
  result: 'W' | 'L' | null;
  /** Runs for minus runs against. */
  margin: number;
}

/** The race as standings mark it from week 6 of a 2.0 season (GAME_DESIGN §8a). */
export type RaceMark = 'x' | 'y' | 'z' | 'e';

export interface StandingsRow {
  team: number;
  wins: number;
  losses: number;
  divWins: number;
  divLosses: number;
  conferenceWins: number;
  conferenceLosses: number;
  runDiff: number;
  /** Behind the leader of the table it's shown in. */
  gamesBack: number;
  /**
   * 2.0 seasons, from week 6: z clinched Top Seed, y clinched the division, x clinched a
   * playoff spot, e eliminated. null otherwise.
   */
  mark: RaceMark | null;
}

export interface SeasonStandings {
  alignment: SeasonAlignment;
  /** Each division's rows, best first. */
  divisions: StandingsRow[][];
  /** Each conference's 15 rows, best first. */
  conferences: StandingsRow[][];
  /** Every regular-season game is in (84 a team in 1.x, 63 in 2.0). */
  complete: boolean;
  /** All 30 teams, best first: the league title race. */
  league: StandingsRow[];
  /**
   * Once complete: whether the player finished first in their division / conference
   * (Top Seed) / league (Best Record).
   */
  titles: { division: boolean; conference: boolean; league: boolean } | null;
  /** Regular-season games a team plays: 84 (1.x) or 63 (2.0). */
  gamesPerTeam: number;
}

/** A Head Start runs from sign-up to the Sunday before Opening Day: at most six days. */
const MAX_HEAD_START_DAYS = 6;

/** Each team's strength for a 1.x season (about .350–.650; a few run hot). */
function strengths(leagueSeed: number, seasonNumber: number): number[] {
  const random = mulberry32(hashSeed(`${leagueSeed}:strength:${seasonNumber}`));
  return Array.from({ length: TEAM_COUNT }, () => {
    const base = 0.5 + (random() + random() - 1) * 0.15;
    return random() < 0.12 ? Math.min(0.68, base + 0.08) : base;
  });
}

/**
 * The steady league (2.0 seasons that start on 2.0, GAME_DESIGN §8a): strengths about
 * .380–.620, steadier weeks, small hot and cold weeks, and strengths drifting back toward
 * .500 in the second half. The same for every team; none of it looks at the player.
 */
export const STEADY_LEAGUE = {
  spread: 0.12,
  /** How far a week's result sits from its expected split, against pure chance (1). */
  steadiness: 0.6,
  /** Standard deviation of a team's weekly lift or dip. */
  form: 0.04,
  /** From this week (0-based), strengths keep this share of their distance from .500. */
  settleFromWeek: 4,
  settleTo: 0.6,
} as const;

function steadyStrengths(leagueSeed: number, seasonNumber: number): number[] {
  const random = mulberry32(hashSeed(`${leagueSeed}:steady-strength:${seasonNumber}`));
  return Array.from({ length: TEAM_COUNT }, () => 0.5 + (random() + random() - 1) * STEADY_LEAGUE.spread);
}

/** Each team's strength for a season: the steady league for seasons begun on 2.0. */
export function teamStrengths(leagueSeed: number, seasonNumber: number, from: PlayoffsFrom = null): number[] {
  const steady = seasonFormat(from, seasonNumber) === 'playoffs' && !convertedSeason(from, seasonNumber);
  return steady ? steadyStrengths(leagueSeed, seasonNumber) : strengths(leagueSeed, seasonNumber);
}

/** A normally distributed draw (Box–Muller). */
function gauss(random: () => number): number {
  return Math.sqrt(-2 * Math.log(random() + 1e-12)) * Math.cos(2 * Math.PI * random());
}

/** Chance that a team of strength a beats one of strength b (log5). */
export function log5(a: number, b: number): number {
  return (a * (1 - b)) / (a * (1 - b) + b * (1 - a));
}

const pct = (w: number, l: number) => (w + l === 0 ? 0 : w / (w + l));

/** Best first: overall record, then division, then conference, then run differential. */
function orderRows(list: StandingsRow[]): StandingsRow[] {
  return [...list].sort(
    (x, y) =>
      pct(y.wins, y.losses) - pct(x.wins, x.losses) ||
      pct(y.divWins, y.divLosses) - pct(x.divWins, x.divLosses) ||
      pct(y.conferenceWins, y.conferenceLosses) - pct(x.conferenceWins, x.conferenceLosses) ||
      y.runDiff - x.runDiff ||
      x.team - y.team,
  );
}

/**
 * A season's standings so far. `daysSettled` is how many of the regular season's days from
 * Opening Day have gone final (0–84 in 1.x, 0–63 in 2.0): the other teams' games through
 * then count, and the player's decided games. A 2.0 season's standings are the regular
 * season only. `headStartSettled` (0–6) is how many Head Start days before Opening Day have
 * gone final: the player's Head Start games count, and every other team plays the same
 * number of make-up games against the other conference, so every team has played as many
 * games and the division and conference records are untouched.
 * Titles: best record in the division, in the conference, and across the whole league.
 * Ties: overall record, then record in the division, then in the conference, then run
 * differential (no head-to-head).
 */
export function seasonStandings(
  leagueSeed: number,
  seasonNumber: number,
  games: readonly StandingsGame[],
  daysSettled: number,
  headStartSettled = 0,
  from: PlayoffsFrom = null,
): SeasonStandings {
  const alignment = seasonAlignment(leagueSeed, seasonNumber);
  const schedule = seasonSchedule(leagueSeed, seasonNumber, from);
  const playoffs = seasonFormat(from, seasonNumber) === 'playoffs';
  // A season that converted part-way keeps the league it started with: changing it would
  // rewrite records already shown. The steady league starts with seasons begun on 2.0.
  const steady = playoffs && !convertedSeason(from, seasonNumber);
  const weeks = schedule.length;
  const gamesPerTeam = weeks * 7;
  const strength = steady ? steadyStrengths(leagueSeed, seasonNumber) : strengths(leagueSeed, seasonNumber);
  const rows: StandingsRow[] = Array.from({ length: TEAM_COUNT }, (_, team) => ({
    team,
    wins: 0,
    losses: 0,
    divWins: 0,
    divLosses: 0,
    conferenceWins: 0,
    conferenceLosses: 0,
    runDiff: 0,
    gamesBack: 0,
    mark: null,
  }));
  const record = (winner: number, loser: number, margin: number) => {
    const w = rows[winner]!;
    const l = rows[loser]!;
    w.wins++;
    l.losses++;
    w.runDiff += margin;
    l.runDiff -= margin;
    if (alignment.divisionOf(winner) === alignment.divisionOf(loser)) {
      w.divWins++;
      l.divLosses++;
    }
    if (alignment.conferenceOf(winner) === alignment.conferenceOf(loser)) {
      w.conferenceWins++;
      l.conferenceLosses++;
    }
  };

  // The player's games, as played (a Head Start's against its own team).
  const headStartOpponent = scheduledOpponent(leagueSeed, seasonNumber, 0, from).slot;
  const regular = games.filter((g) => g.seriesNumber >= 1 && g.seriesNumber <= weeks);
  for (const g of games) {
    if (g.seriesNumber < 0 || g.seriesNumber > weeks) continue;
    const opponent = g.seriesNumber === 0 ? headStartOpponent : schedule[g.seriesNumber - 1]?.slot;
    if (opponent === undefined || g.result === null) continue;
    if (g.result === 'W') record(YOU, opponent, Math.max(1, g.margin));
    else record(opponent, YOU, Math.max(1, -g.margin));
  }

  // Everyone else's make-up games for the player's Head Start: each team against one from the
  // other conference (14 and 14 once the player and their Head Start team are out).
  const madeUp = Math.max(0, Math.min(MAX_HEAD_START_DAYS, headStartSettled));
  if (madeUp > 0) {
    const random = mulberry32(hashSeed(`${leagueSeed}:makeup:${seasonNumber}`));
    const free = (conference: number) =>
      shuffle(
        Array.from({ length: TEAM_COUNT }, (_, t) => t).filter(
          (t) => t !== YOU && t !== headStartOpponent && alignment.conferenceOf(t) === conference,
        ),
        random,
      );
    const [left, right] = [free(0), free(1)];
    for (let i = 0; i < Math.min(left.length, right.length); i++) {
      const a = left[i]!;
      const b = right[i]!;
      const pA = log5(strength[a]!, strength[b]!);
      for (let game = 0; game < MAX_HEAD_START_DAYS; game++) {
        const roll = random();
        const margin = 1 + Math.floor(random() * 5);
        if (game >= madeUp) continue;
        if (roll < pA) record(a, b, margin);
        else record(b, a, margin);
      }
    }
  }

  // Everyone else, a week at a time: seven games against the week's opponent, the one the
  // league schedule gives it (random pairs only if no schedule could be drawn).
  const days = Math.max(0, Math.min(gamesPerTeam, daysSettled));
  const rounds = leagueRounds(leagueSeed, seasonNumber, from);
  for (let week = 0; week < weeks; week++) {
    const busy = new Set([YOU, schedule[week]!.slot]);
    const partner = rounds?.[week];
    const pairUp = (random: () => number) =>
      partner
        ? Array.from({ length: TEAM_COUNT }, (_, i) => i)
            .filter((t) => !busy.has(t) && partner[t]! > t)
            .flatMap((t) => [t, partner[t]!])
        : shuffle(
            Array.from({ length: TEAM_COUNT }, (_, i) => i).filter((t) => !busy.has(t)),
            random,
          );
    if (!steady) {
      const random = mulberry32(hashSeed(`${leagueSeed}:week:${seasonNumber}:${week}`));
      const free = pairUp(random);
      for (let i = 0; i + 1 < free.length; i += 2) {
        const a = free[i]!;
        const b = free[i + 1]!;
        const pA = log5(strength[a]!, strength[b]!);
        for (let game = 0; game < 7; game++) {
          const roll = random();
          const margin = 1 + Math.floor(random() * 5);
          if (week * 7 + game >= days) continue;
          if (roll < pA) record(a, b, margin);
          else record(b, a, margin);
        }
      }
      continue;
    }
    const random = mulberry32(hashSeed(`${leagueSeed}:steady-week:${seasonNumber}:${week}`));
    const settle = week >= STEADY_LEAGUE.settleFromWeek ? STEADY_LEAGUE.settleTo : 1;
    const form = strength.map((s) => Math.min(0.8, Math.max(0.2, 0.5 + (s - 0.5) * settle + gauss(random) * STEADY_LEAGUE.form)));
    const free = pairUp(random);
    for (let i = 0; i + 1 < free.length; i += 2) {
      const a = free[i]!;
      const b = free[i + 1]!;
      const pA = log5(form[a]!, form[b]!);
      const expected = 7 * pA;
      let raw = 0;
      for (let game = 0; game < 7; game++) if (random() < pA) raw++;
      const aWins = Math.max(0, Math.min(7, Math.round(expected + (raw - expected) * STEADY_LEAGUE.steadiness)));
      const order = shuffle([0, 1, 2, 3, 4, 5, 6], random);
      const margins = order.map(() => 1 + Math.floor(random() * 5));
      for (let k = 0; k < 7; k++) {
        const game = order[k]!;
        if (week * 7 + game >= days) continue;
        if (k < aWins) record(a, b, margins[k]!);
        else record(b, a, margins[k]!);
      }
    }
  }

  if (playoffs && days >= (RACE_MARKS_FROM_SERIES - 1) * 7) markRace(rows, alignment, gamesPerTeam);

  const withGamesBack = (list: StandingsRow[]) => {
    const leader = list[0]!;
    return list.map((r) => ({ ...r, gamesBack: (leader.wins - r.wins + (r.losses - leader.losses)) / 2 }));
  };
  const divisions = alignment.divisions.map((teams) => withGamesBack(orderRows(teams.map((t) => rows[t]!))));
  const conferences = [0, 1].map((lg) => withGamesBack(orderRows(rows.filter((r) => alignment.conferenceOf(r.team) === lg))));
  const league = withGamesBack(orderRows(rows));

  const playerDone = regular.length >= gamesPerTeam;
  const complete = days >= gamesPerTeam && playerDone;
  const titles = complete
    ? {
        division: divisions[alignment.divisionOf(YOU)]![0]!.team === YOU,
        conference: conferences[alignment.conferenceOf(YOU)]![0]!.team === YOU,
        league: league[0]!.team === YOU,
      }
    : null;
  return { alignment, divisions, conferences, league, complete, titles, gamesPerTeam };
}

/**
 * Marks each team's race, counting wins only and ignoring that teams still play each
 * other, so a mark is never wrong (it can come a little late). A team "could catch" T if
 * it can still reach T's wins; it's "surely ahead" if it already has more than T can reach.
 *
 * Four teams per conference get in: the three division winners and the best of the rest.
 * T misses only if it doesn't win its division and some non-winner finishes ahead of it,
 * which needs two teams ahead of it in one division (one of them wins it, the other
 * doesn't) and, if that's not T's own, one ahead of it in T's division too.
 */
function markRace(rows: StandingsRow[], alignment: SeasonAlignment, gamesPerTeam: number): void {
  const maxWins = (r: StandingsRow) => r.wins + Math.max(0, gamesPerTeam - r.wins - r.losses);
  for (const t of rows) {
    const conference = alignment.conferenceOf(t.team);
    const division = alignment.divisionOf(t.team);
    const rivals = rows.filter((r) => r.team !== t.team && alignment.conferenceOf(r.team) === conference);
    const divisionsOf = [0, 1, 2].map((i) => conference * 3 + i);
    const catchers = (d: number) => rivals.filter((r) => alignment.divisionOf(r.team) === d && maxWins(r) >= t.wins).length;
    const ahead = (d: number) => rivals.filter((r) => alignment.divisionOf(r.team) === d && r.wins > maxWins(t)).length;
    const otherDivisions = divisionsOf.filter((d) => d !== division);

    if (rivals.every((r) => maxWins(r) < t.wins)) t.mark = 'z';
    else if (catchers(division) === 0) t.mark = 'y';
    else if (catchers(division) === 1 && otherDivisions.every((d) => catchers(d) < 2)) t.mark = 'x';
    else if (ahead(division) >= 1 && divisionsOf.some((d) => ahead(d) >= 2)) t.mark = 'e';
  }
}
