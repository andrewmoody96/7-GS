// Standings and titles (rules seasonStandings, GAME_DESIGN §8 and §8a): the player's real
// games against their league's season, with the other 29 teams' games simulated from the
// season's strengths. A 2.0 season's standings are its 9 regular-season weeks, marked for
// the race from week 6; titles go to the best records when the regular season ends.

import type { StandingsDto, StandingsRowDto } from '@7gs/contracts';
import {
  addDays,
  diffDays,
  DIVISION_NAMES,
  CONFERENCE_ABBREVIATIONS,
  CONFERENCE_NAMES,
  leagueSeedFor,
  REGULAR_GAMES,
  scoreline,
  seasonStandings,
  SERIES_PER_SEASON,
  YOU,
  type SeasonStandings,
  type StandingsGame,
  type StandingsRow,
} from '@7gs/rules';
import { and, between, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { games, series, users, type SeasonRow, type UserRow } from '../db/schema';
import { ensureLeague, type LeagueTeamRow } from './league';
import { isPlayoffSeason, playoffsFromOf } from './playoffs';

const SEASON_DAYS = SERIES_PER_SEASON * 7;

/** The player's final games in a season's Head Start and 12 series, as standings count them. */
export async function standingsGames(tx: Db, seasonId: string): Promise<StandingsGame[]> {
  const rows = await tx
    .select({
      seriesNumber: series.number,
      gameNumber: games.gameNumber,
      result: games.result,
      runs: games.runs,
      threshold: games.threshold,
    })
    .from(games)
    .innerJoin(series, eq(series.id, games.seriesId))
    .where(and(eq(series.seasonId, seasonId), eq(games.status, 'final'), between(series.number, 0, SERIES_PER_SEASON)));
  return rows.map((g) => {
    const result = g.result === 'W' || g.result === 'L' ? g.result : null;
    const line = scoreline({ result, runs: g.runs, threshold: g.threshold ?? 1 });
    return { seriesNumber: g.seriesNumber, gameNumber: g.gameNumber, result, margin: line.us - line.them };
  });
}

/**
 * How many days have gone final for this player: of the season's 84 from Opening Day
 * (Series 1's Monday), and of a Head Start before it (the other teams play make-up games on
 * those days).
 */
export function daysSettled(
  user: Pick<UserRow, 'finalizedThrough'>,
  season: Pick<SeasonRow, 'startDate' | 'playEndDate'>,
): { season: number; headStart: number } {
  const openingDay = addDays(season.playEndDate, -(SEASON_DAYS - 1));
  const headStartDays = Math.max(0, diffDays(openingDay, season.startDate));
  return {
    season: Math.max(0, Math.min(SEASON_DAYS, diffDays(user.finalizedThrough, openingDay) + 1)),
    headStart: Math.max(0, Math.min(headStartDays, diffDays(user.finalizedThrough, season.startDate) + 1)),
  };
}

export async function computeStandings(tx: Db, user: UserRow, season: SeasonRow): Promise<SeasonStandings> {
  const days = daysSettled(user, season);
  const from = playoffsFromOf(user);
  const playoffs = isPlayoffSeason(user, season.number);
  return seasonStandings(
    leagueSeedFor(user.id),
    season.number,
    await standingsGames(tx, season.id),
    playoffs ? Math.min(days.season, REGULAR_GAMES) : days.season,
    days.headStart,
    from,
  );
}

/**
 * A season's titles once its regular season is over (null until then): the end of the
 * season in 1.x, week 9 in 2.0. Best record in the division, the conference (Top Seed) and
 * the league (Best Record).
 */
export async function seasonTitles(tx: Db, season: SeasonRow): Promise<{ division: boolean; conference: boolean; league: boolean } | null> {
  if (season.status === 'upcoming') return null;
  const [user] = await tx.select().from(users).where(eq(users.id, season.userId));
  if (!user) return null;
  return (await computeStandings(tx, user, season)).titles;
}

export async function standingsView(tx: Db, user: UserRow, season: SeasonRow): Promise<StandingsDto> {
  const league = await ensureLeague(tx, user);
  const s = await computeStandings(tx, user, season);
  const row = (r: StandingsRow): StandingsRowDto => {
    const team: LeagueTeamRow | undefined = league.find((t) => t.slot === r.team);
    const played = r.wins + r.losses;
    return {
      you: r.team === YOU,
      name: r.team === YOU ? user.displayName : (team?.name ?? 'Opponent'),
      colors: r.team === YOU || !team ? null : team.colors,
      wins: r.wins,
      losses: r.losses,
      winPct: played === 0 ? 0 : Math.round((r.wins / played) * 1000) / 1000,
      gamesBack: r.gamesBack,
      divWins: r.divWins,
      divLosses: r.divLosses,
      conferenceWins: r.conferenceWins,
      conferenceLosses: r.conferenceLosses,
      runDiff: r.runDiff,
      mark: r.mark,
    };
  };
  const myConference = s.alignment.conferenceOf(YOU);
  const myDivision = s.alignment.divisionOf(YOU);
  return {
    seasonId: season.id,
    seasonNumber: season.number,
    complete: s.complete,
    format: isPlayoffSeason(user, season.number) ? 'playoffs' : 'classic',
    titles: s.titles,
    conferences: [0, 1].map((lg) => ({
      name: CONFERENCE_NAMES[lg]!,
      abbreviation: CONFERENCE_ABBREVIATIONS[lg]!,
      yours: lg === myConference,
      rows: s.conferences[lg]!.map(row),
      divisions: [0, 1, 2].map((d) => {
        const index = lg * 3 + d;
        return { name: DIVISION_NAMES[d]!, yours: index === myDivision, rows: s.divisions[index]!.map(row) };
      }),
    })),
    league: s.league.map(row),
  };
}
