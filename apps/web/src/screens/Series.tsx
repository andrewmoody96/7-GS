import type { GameSummaryDto, SeriesDto, StandingsDto } from '@7gs/contracts';
import { compareDates, localDateOf } from '@7gs/rules';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useNow, useTimeZone } from '../app/hooks';
import { useCurrentSeriesQuery, useMeQuery, useSeasonsQuery, useSeriesQuery, useStandingsQuery } from '../app/queries';
import { OpponentBadge, TeamBadge } from '../components/Badges';
import { BoxScoreSheet } from '../components/BoxScoreSheet';
import { Chyron } from '../components/Chyron';
import { IconChevronRight } from '../components/icons';
import { RainoutSheet } from '../components/RainoutSheet';
import { RallySheet } from '../components/RallySheet';
import { SeriesStrip, stripState, stripText } from '../components/SeriesStrip';
import { EmptyState, ErrorPanel, Loading } from '../components/States';
import { Tile } from '../components/Tile';
import { formatDate, formatMonthDay, formatRange, weekdayShort } from '../lib/format';
import { situationKeys, statusOfSeries } from '../lib/game';
import { isPostseason, seedsLine, weekName } from '../lib/playoffs';
import { HelpButton } from '../components/Help';
import { vocab } from '../vocab';
import { ordinal } from './LeagueStandings';

function nextGameLine(series: SeriesDto, today: string): string {
  const upcoming = series.games
    .filter((g) => g.status !== 'final')
    .sort((a, b) => compareDates(a.playedDate, b.playedDate) || a.slot - b.slot);
  const next = upcoming[0];
  if (!next) return vocab.chyron.final;
  const sameDay = upcoming.filter((g) => g.playedDate === next.playedDate).length > 1;
  const when = next.playedDate === today ? 'today' : weekdayShort(next.playedDate);
  return sameDay ? `${vocab.term.doubleheader} ${when}` : `${vocab.gameLabel(next.gameNumber)} ${when}`;
}

export function SeriesScreen() {
  const series = useCurrentSeriesQuery();
  const me = useMeQuery();

  if (series.isPending) return <Loading label="Loading the series" />;
  if (series.isError) return <ErrorPanel error={series.error} onRetry={() => void series.refetch()} />;

  const s = series.data;
  if (!s) {
    const phase = me.data?.position.phase;
    return (
      <div className="screen">
        <h1 className="screen__title">{vocab.term.series}</h1>
        <EmptyState title={phase === 'offseason' ? vocab.term.offseason : vocab.term.preseason}>
          <p>No series this week. {phase === 'offseason' ? 'The next season opens Monday.' : vocab.chyron.seriesStarts}.</p>
        </EmptyState>
      </div>
    );
  }
  return <SeriesView series={s} />;
}

/** A past series from History: the same view, with a way back. */
export function PastSeriesScreen() {
  const { seriesId } = useParams();
  const series = useSeriesQuery(seriesId ?? null);
  if (series.isPending) return <Loading label="Loading the series" />;
  if (series.isError) return <ErrorPanel error={series.error} onRetry={() => void series.refetch()} />;
  return (
    <SeriesView
      series={series.data}
      back={
        <p className="screen__kicker">
          <Link to="/team">{vocab.tabs.team}</Link> / <Link to="/team/history">History</Link> /
        </p>
      }
    />
  );
}

/** One series: matchup, score, the 7-game strip and the game log with box scores. */
export function SeriesView({ series: s, back }: { series: SeriesDto; back?: ReactNode }) {
  const me = useMeQuery();
  const timeZone = useTimeZone();
  const now = useNow();
  const [boxGame, setBoxGame] = useState<GameSummaryDto | null>(null);
  const [rallyGame, setRallyGame] = useState<GameSummaryDto | null>(null);
  const [rainoutGame, setRainoutGame] = useState<GameSummaryDto | null>(null);

  const today = me.data?.today ?? localDateOf(now, timeZone);
  const status = statusOfSeries(s);
  const tags = situationKeys(status);
  const teamName = me.data?.displayName ?? vocab.terms.you;

  return (
    <div className="screen screen--series screen--wide" data-situation={tags[0] ?? 'normal'}>
      {back}
      {/* A wide screen puts the week on the left and the game log beside it. */}
      <div className="split split--series">
      <div className="split__a">
      <header className="matchup">
        <div className="matchup__badges" aria-hidden="true">
          <TeamBadge name={teamName} size={52} />
          <span className="matchup__vs">vs</span>
          <OpponentBadge opponent={s.opponent} size={52} />
        </div>
        <h1 className="matchup__title">{s.opponent.name}</h1>
        <p className="matchup__meta">
          {isPostseason(s) ? [weekName(s), seedsLine(s)].filter(Boolean).join(' · ') : vocab.seriesName(s.number)} · {vocab.term.season}{' '}
          {s.seasonNumber} ·{' '}
          {formatRange(s.games[0]?.scheduledDate ?? s.startDate, s.endDate)}
        </p>
      </header>

      <Chyron tags={tags} headline={`${vocab.seriesLabel(status)} · ${nextGameLine(s, today)}`} live={s.games.some((g) => g.status === 'live')} />

      <section className="series-score" aria-label="Series score">
        <div className="series-score__side">
          <span className="series-score__name">{teamName}</span>
          <Tile value={status.wins} size="l" />
        </div>
        <span className="series-score__dash" aria-hidden="true">
          –
        </span>
        <div className="series-score__side">
          <Tile value={status.losses} size="l" />
          <span className="series-score__name">{s.opponent.name}</span>
        </div>
        <p className="sr-only">
          {teamName} {status.wins}, {s.opponent.name} {status.losses}
        </p>
      </section>

      <SeriesStrip series={s} today={today} onSelect={setBoxGame} />
      </div>

      <div className="split__b">
      <section className="card" aria-labelledby="gamelog-title">
        <header className="card__head">
          <h2 id="gamelog-title" className="card__title">
            Game log
            <HelpButton title={s.number === 0 ? vocab.headStart.name : 'The series'}>
              {s.number === 0 ? (
                <p>{vocab.headStart.blurb}</p>
              ) : (
                <>
                  <p>One game a day, seven a week. First to 4 wins the series.</p>
                  <p>All 7 are played, and every game counts toward your season record.</p>
                  {isPostseason(s) ? <p>In the playoffs, win the series to move on to the next round.</p> : null}
                </>
              )}
            </HelpButton>
          </h2>
        </header>
        <ol className="gamelog">
          {s.games.map((g) => {
            const state = stripState(g, today);
            return (
              <li key={g.id}>
                <button type="button" className={`gamelog__row gamelog__row--${state}`} onClick={() => setBoxGame(g)}>
                  <span className="gamelog__num">G{g.gameNumber}</span>
                  <span className="gamelog__when">
                    {weekdayShort(g.scheduledDate)} {formatMonthDay(g.scheduledDate)}
                    {g.postponed ? (
                      <small>
                        {vocab.terms.postponedShort} → {formatDate(g.playedDate)}
                      </small>
                    ) : null}
                    {g.suspended ? <small>{vocab.suspension.movedTo(formatDate(g.playedDate))}</small> : null}
                  </span>
                  <span className="gamelog__starter">{g.starterName}</span>
                  <span className={`gamelog__result gamelog__result--${state}`}>
                    <span aria-hidden="true">{stripText(g, state, 'short')}</span>
                    <span className="sr-only">{stripText(g, state)}</span>
                  </span>
                  <IconChevronRight width={18} height={18} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ol>
        {status.comeback ? <p className="notice notice--win">Comeback series: won after trailing.</p> : null}
        {s.ironMan ? <p className="notice notice--win">{vocab.terms.ironMan}: every game as scheduled, 5+ wins. Bonus Rainout earned.</p> : null}
      </section>
      <ScoutingReport series={s} />
      </div>
      </div>

      <BoxScoreSheet
        game={boxGame}
        today={today}
        timeZone={timeZone}
        now={now}
        onClose={() => setBoxGame(null)}
        onRally={(g) => {
          setBoxGame(null);
          setRallyGame(g);
        }}
        onRainout={(g) => {
          setBoxGame(null);
          setRainoutGame(g);
        }}
      />
      {rallyGame ? <RallySheet game={rallyGame} open onClose={() => setRallyGame(null)} timeZone={timeZone} /> : null}
      {rainoutGame ? <RainoutSheet game={rainoutGame} open onClose={() => setRainoutGame(null)} /> : null}
    </div>
  );
}

/** Where the opponent sits in the season's standings, and which of your records the series counts toward. */
export function scoutOpponent(standings: StandingsDto, name: string) {
  for (const conference of standings.conferences) {
    for (const division of conference.divisions) {
      const index = division.rows.findIndex((r) => !r.you && r.name === name);
      if (index < 0) continue;
      const row = division.rows[index]!;
      const rival = division.rows.some((r) => r.you) ? 'division' : conference.yours ? 'conference' : 'other';
      return { row, place: index + 1, where: `${conference.abbreviation} ${division.name}`, rival } as const;
    }
  }
  return null;
}

const COUNTS_TOWARD = {
  division: 'Division rival: this series counts toward your division, conference and league records.',
  conference: 'Conference rival: this series counts toward your conference and league records.',
  other: 'Other conference: this series counts toward your league record only.',
} as const;

const POSTSEASON_COUNTS = 'Weeks 10–12 count toward your season record, not the standings.';

/** The other team's season so far: record, place and splits. */
function ScoutingReport({ series: s }: { series: SeriesDto }) {
  const seasons = useSeasonsQuery();
  const seasonId = seasons.data?.find((x) => x.number === s.seasonNumber)?.id ?? null;
  const standings = useStandingsQuery(seasonId);
  const scout = standings.data ? scoutOpponent(standings.data, s.opponent.name) : null;
  if (!scout) return null;
  const { row } = scout;
  return (
    <section className="card scout" aria-labelledby="scout-title">
      <header className="scout__head">
        <OpponentBadge opponent={s.opponent} size={36} />
        <div>
          <p className="scout__kicker">Scouting report</p>
          <h2 id="scout-title" className="scout__title">
            {s.opponent.name}
          </h2>
        </div>
      </header>
      <dl className="scout__grid">
        <div className="scout__cell">
          <dt>Their record</dt>
          <dd>
            {row.wins}–{row.losses}
          </dd>
        </div>
        <div className="scout__cell">
          <dt>Their place</dt>
          <dd>
            {ordinal(scout.place)}
            <small>{row.gamesBack === 0 ? 'Leading' : `${row.gamesBack.toFixed(1)} GB`}</small>
          </dd>
        </div>
        <div className="scout__cell">
          <dt>Their division</dt>
          <dd>
            {row.divWins}–{row.divLosses}
          </dd>
        </div>
        <div className="scout__cell">
          <dt>Their conference</dt>
          <dd>
            {row.conferenceWins}–{row.conferenceLosses}
          </dd>
        </div>
      </dl>
      <p className="scout__line">
        They play in the {scout.where}. {isPostseason(s) ? POSTSEASON_COUNTS : COUNTS_TOWARD[scout.rival]}
      </p>
    </section>
  );
}
