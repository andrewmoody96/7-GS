import { addDays, leagueSeedFor, scheduledOpponent, type LocalDate } from '@7gs/rules';
import { asc, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { leagueTeams, series, users } from '../src/db/schema';
import { CHICAGO, createTasks, TestApp, useTestDb } from './helpers';

const env = useTestDb();

/** A player with one must-hit task every day: checking it off wins the game. */
async function player(email: string, signUp: string) {
  const t = new TestApp(env.db, signUp);
  const { token, userId } = await t.signIn(email, CHICAGO);
  const ids = await createTasks(t, token, [{ name: 'Gym' }]);
  for (const weekday of [1, 2, 3, 4, 5, 6, 7]) {
    await t.ok('putStarter', {
      token,
      params: { weekday },
      body: { name: `Day ${weekday}`, lockTime: null, lineup: [{ taskId: ids.Gym!, position: 1, required: true }], bench: [] },
    });
  }
  return { t, token, userId };
}

/** Play `days` days from `from`, winning when `win(date)` says so, and settle each midnight. */
async function play(p: Awaited<ReturnType<typeof player>>, from: LocalDate, days: number, win: (date: LocalDate) => boolean) {
  const { t, token } = p;
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    t.at(date, '20:00', CHICAGO);
    const today = await t.ok('getToday', { token });
    if (win(date)) {
      for (const game of today.games) {
        const entry = game.entries[0];
        if (!entry || entry.completedAt) continue;
        await t.ok('completeEntry', { token, params: { gameId: game.id, entryId: entry.id }, body: { clientAt: t.clock.now().toISOString() } });
      }
    }
    t.at(addDays(date, 1), '00:30', CHICAGO);
    await t.finalize();
  }
}

async function seriesRows(userId: string) {
  return env.db.select().from(series).where(eq(series.userId, userId)).orderBy(asc(series.number));
}

describe('2.0: a season begun on 2.0', () => {
  it('plays 9 regular-season series, then the playoffs, and a perfect run wins the league', async () => {
    // Signs up Wednesday, January 6, 2027: Opening Day is Monday the 11th.
    const p = await player('champs@example.com', '2027-01-06T15:00:00Z');
    const opening = '2027-01-11' as LocalDate;
    await play(p, opening, 60, () => true);

    // Friday of week 9: next week's card can be planned, its opponent not decided yet.
    const { t, token, userId } = p;
    t.at(addDays(opening, 60), '20:00', CHICAGO);
    const week10 = addDays(opening, 63);
    const planned = await t.ok('getWeek', { token, params: { startDate: week10 } });
    expect(planned.series).toMatchObject({ number: 10, kind: 'undecided', round: 'semifinal', opponent: { name: 'To Be Determined' } });
    await play(p, addDays(opening, 60), 3, () => true);

    // Week 10: the regular season is in; the player is the 1 seed against the 4.
    t.at(week10, '09:00', CHICAGO);
    const current = (await t.ok('getCurrentSeries', { token }))!;
    expect(current).toMatchObject({ number: 10, kind: 'playoff', round: 'semifinal', yourSeed: 1, opponentSeed: 4 });
    const season = (await t.ok('getCurrentSeason', { token }))!;
    expect(season).toMatchObject({ format: 'playoffs', titles: { division: true, conference: true } });
    const standings = await t.ok('getStandings', { token, params: { seasonId: season.id } });
    expect(standings).toMatchObject({ format: 'playoffs', complete: true });
    for (const r of standings.league) expect(r.wins + r.losses).toBe(63);
    expect(standings.league.find((r) => r.you)).toMatchObject({ wins: 63, losses: 0, mark: 'z' });

    // The regular season followed the 2.0 schedule.
    const rows = await seriesRows(userId);
    const league = await env.db.select().from(leagueTeams).where(eq(leagueTeams.userId, userId));
    for (const row of rows.filter((r) => r.number >= 1 && r.number <= 9)) {
      const { slot } = scheduledOpponent(leagueSeedFor(userId), 1, row.number, { season: 1, fromSeries: 1 });
      expect(row).toMatchObject({ kind: 'regular', opponentSlot: slot, opponentName: league.find((l) => l.slot === slot)!.name });
    }

    let bracket = await t.ok('getBracket', { token, params: { seasonId: season.id } });
    expect(bracket.status).toBe('playoffs');
    expect(bracket.semifinals).toHaveLength(4);
    expect(bracket.semifinals.filter((x) => x.yours)).toHaveLength(1);
    expect(bracket.player).toMatchObject({ qualified: true, seed: 1, alive: true });

    await play(p, week10, 21, () => true);
    t.at(addDays(opening, 84), '09:00', CHICAGO);
    const after = await seriesRows(userId);
    expect(after.filter((r) => r.number >= 10).map((r) => [r.number, r.kind, r.result])).toEqual([
      [10, 'playoff', 'won'],
      [11, 'playoff', 'won'],
      [12, 'playoff', 'won'],
    ]);
    bracket = await t.ok('getBracket', { token, params: { seasonId: season.id } });
    expect(bracket.status).toBe('complete');
    expect(bracket.leagueFinal?.yours).toBe(true);
    expect(bracket.player).toMatchObject({ conferenceChampion: true, leagueChampion: true });
    const { seasons } = await t.ok('listSeasons', { token });
    expect(seasons.find((s) => s.number === 1)!.playoffs).toEqual({
      qualified: true,
      seed: 1,
      outIn: null,
      conferenceChampion: true,
      leagueChampion: true,
    });
    expect(await t.ok('getCareer', { token })).toMatchObject({
      divisionTitles: 1,
      conferenceTitles: 1,
      leagueTitles: 1,
      playoffTrips: 1,
      conferenceChamps: 1,
      leagueChamps: 1,
    });
    const { stats } = await t.ok('getAchievements', { token });
    expect(stats).toMatchObject({
      playoffTrips: 1,
      huntSeasons: 1,
      postseasonWins: 21,
      playoffSeriesWon: 3,
      conferenceChamps: 1,
      leagueChamps: 1,
      perfectPostseasons: 1,
      completeSeasons: 1,
      divisionTitles: 1,
      topSeeds: 1,
      finishingStrong: 0,
    });
  }, 60_000);

  it('a season with no wins is out of the race: Exhibition series in weeks 10–12', async () => {
    const p = await player('exhibition@example.com', '2027-01-06T15:00:00Z');
    const { t, token, userId } = p;
    const opening = '2027-01-11' as LocalDate;
    // Unplayed weeks go final as losses; the player checks in weekly.
    for (let day = 0; day <= 84; day += 7) {
      t.at(addDays(opening, day), '09:00', CHICAGO);
      await t.ok('getToday', { token });
      await t.finalize();
    }
    const rows = await seriesRows(userId);
    const postseason = rows.filter((r) => r.number >= 10);
    expect(postseason.map((r) => r.kind)).toEqual(['exhibition', 'exhibition', 'exhibition']);
    // Three different opponents, none of them still in the playoffs that week.
    expect(new Set(postseason.map((r) => r.opponentSlot)).size).toBe(3);
    const season = (await t.ok('listSeasons', { token })).seasons.find((s) => s.number === 1)!;
    expect(season.playoffs).toMatchObject({ qualified: false, seed: null });
    const bracket = await t.ok('getBracket', { token, params: { seasonId: season.id } });
    expect(bracket.player).toMatchObject({ qualified: false, alive: false });
    for (const x of bracket.semifinals) expect(x.yours).toBe(false);
    expect((await t.ok('getCareer', { token })).playoffTrips).toBe(0);
    const { stats } = await t.ok('getAchievements', { token });
    expect(stats).toMatchObject({ playoffTrips: 0, huntSeasons: 0, finishingStrong: 0 });
  }, 60_000);
});

describe('2.0: next week follows last week until it settles', () => {
  it('a Game 7 lost at midnight and won back in the Scorer’s review sends the player on, not to Exhibition', async () => {
    const p = await player('game7@example.com', '2027-01-06T15:00:00Z');
    const { t, token } = p;
    const opening = '2027-01-11' as LocalDate;
    const week10 = addDays(opening, 63);
    await play(p, opening, 63, () => true);
    // Wins games 1–3 of the Conference Semifinals, misses 4–7: lost 3–4 at Sunday midnight.
    await play(p, week10, 7, (date) => date < addDays(week10, 3));

    const week11 = addDays(week10, 7);
    t.at(week11, '08:00', CHICAGO);
    const morning = await t.ok('getToday', { token });
    // Lost at midnight, but that can still change this morning: next week reads TBD.
    expect(morning.series).toMatchObject({ number: 11, kind: 'undecided', round: 'conferenceFinal', opponent: { name: 'To Be Determined' } });
    expect(morning.review?.date).toBe(addDays(week11, -1));

    // Game 7 was done before midnight after all.
    const game7 = morning.review!.games[0]!;
    const after = await t.ok('submitReview', { token, body: { date: morning.review!.date, entryIds: [game7.entries[0]!.id] } });
    expect(after.series).toMatchObject({ number: 11, kind: 'playoff', round: 'conferenceFinal', yourSeed: 1 });
    const season = (await t.ok('getCurrentSeason', { token }))!;
    const bracket = await t.ok('getBracket', { token, params: { seasonId: season.id } });
    expect(bracket.semifinals.find((x) => x.yours)).toMatchObject({ highWins: 4, lowWins: 3, winner: 'high' });
    expect(bracket.player.alive).toBe(true);
  }, 60_000);

  it('a Game 7 loss that stands: TBD until noon, then Exhibition', async () => {
    const p = await player('game7-lost@example.com', '2027-01-06T15:00:00Z');
    const { t, token } = p;
    const opening = '2027-01-11' as LocalDate;
    const week10 = addDays(opening, 63);
    await play(p, opening, 63, () => true);
    await play(p, week10, 7, (date) => date < addDays(week10, 3));

    const week11 = addDays(week10, 7);
    t.at(week11, '08:00', CHICAGO);
    const morning = await t.ok('getToday', { token });
    // Nothing more was done: the review closes, but noon (Rally Cap, Suspend game) is still to come.
    const answered = await t.ok('submitReview', { token, body: { date: morning.review!.date, entryIds: [] } });
    expect(answered.series).toMatchObject({ kind: 'undecided' });
    t.at(week11, '11:59', CHICAGO);
    expect((await t.ok('getToday', { token })).series).toMatchObject({ kind: 'undecided' });
    t.at(week11, '12:00', CHICAGO);
    const afternoon = await t.ok('getToday', { token });
    expect(afternoon.series).toMatchObject({ number: 11, kind: 'exhibition', yourSeed: null });
    expect(afternoon.series!.opponent.name).not.toBe('To Be Determined');
  }, 60_000);
});

describe('2.0: rolling out to seasons already under way', () => {
  it('a season in week 6 on release day keeps its first 6 series and draws 7–9 under 2.0', async () => {
    // Signs up Wednesday, November 4, 2026: Opening Day November 9; December 14–20 is week 6.
    const p = await player('convert@example.com', '2026-11-04T15:00:00Z');
    const { t, token, userId } = p;
    const opening = '2026-11-09' as LocalDate;
    t.at(opening, '09:00', CHICAGO);
    await t.ok('getToday', { token });
    for (let day = 7; day <= 35; day += 7) {
      t.at(addDays(opening, day), '09:00', CHICAGO);
      await t.ok('getToday', { token });
      await t.finalize();
    }
    const [stored] = await env.db.select().from(users).where(eq(users.id, userId));
    expect(stored).toMatchObject({ playoffsFromSeason: 1, playoffsFromSeries: 7 });

    // Week 7 was opened on the Friday before the release, under 1.x (a row without a slot).
    t.at('2026-12-18', '20:00', CHICAGO);
    await t.ok('getWeek', { token, params: { startDate: '2026-12-21' } });
    const classicSeven = scheduledOpponent(leagueSeedFor(userId), 1, 7, null).slot;
    const league = await env.db.select().from(leagueTeams).where(eq(leagueTeams.userId, userId));
    await env.db
      .update(series)
      .set({ opponentSlot: null, opponentName: league.find((l) => l.slot === classicSeven)!.name })
      .where(eq(series.startDate, '2026-12-21'));

    for (let day = 42; day <= 84; day += 7) {
      t.at(addDays(opening, day), '09:00', CHICAGO);
      await t.ok('getToday', { token });
      await t.finalize();
    }
    const from = { season: 1, fromSeries: 7 };
    const rows = await seriesRows(userId);
    for (const row of rows.filter((r) => r.number >= 1 && r.number <= 9)) {
      const { slot } = scheduledOpponent(leagueSeedFor(userId), 1, row.number, row.number <= 6 ? null : from);
      expect(row.opponentName).toBe(league.find((l) => l.slot === slot)!.name);
      expect(row.kind).toBe('regular');
    }
    expect(rows.filter((r) => r.number >= 10).map((r) => r.kind)).toEqual(['exhibition', 'exhibition', 'exhibition']);
    const season = (await t.ok('getCurrentSeason', { token }))!;
    expect(season.format).toBe('playoffs');
    const standings = await t.ok('getStandings', { token, params: { seasonId: season.id } });
    for (const r of standings.league) expect(r.wins + r.losses).toBe(63);
  }, 60_000);

  it('a season in week 7 or later finishes under 1.x; the next one is 2.0', async () => {
    // Signs up Friday, October 2, 2026: December 14–20 is week 11.
    const { t, token, userId } = await player('classic@example.com', '2026-10-02T15:00:00Z');
    t.at('2026-10-05', '09:00', CHICAGO);
    await t.ok('getToday', { token });
    const [stored] = await env.db.select().from(users).where(eq(users.id, userId));
    expect(stored).toMatchObject({ playoffsFromSeason: 2, playoffsFromSeries: 1 });
    const season = (await t.ok('getCurrentSeason', { token }))!;
    expect(season).toMatchObject({ format: 'classic', playoffs: null });
    expect(await t.fails('getBracket', { token, params: { seasonId: season.id } }, 404)).toMatchObject({ code: 'NOT_FOUND' });
  });
});
