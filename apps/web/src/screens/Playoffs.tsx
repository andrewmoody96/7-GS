// Team → Playoffs: a 2.0 season's bracket (GAME_DESIGN §8a). Each conference's two
// Semifinals on the left, joined to its Final on the right; the League Championship below
// both, in scoreboard green. Numbers are seeds. Before week 10 it shows when the playoffs
// start and the seeds as they stand; after them it stays as the record of who won.

import type { BracketDto, BracketSeriesDto, BracketTeamDto } from '@7gs/contracts';
import { opponentAbbreviation, opponentTown, type PlayoffRound } from '@7gs/rules';
import { Link, useSearchParams } from 'react-router-dom';
import { isApiError } from '../api/client';
import { useBracketQuery, useCurrentSeasonQuery, useTodayQuery } from '../app/queries';
import { EmptyState, ErrorPanel, Loading } from '../components/States';
import { formatDateLong } from '../lib/format';
import { roundName } from '../lib/playoffs';
import { vocab } from '../vocab';

/** "Wichita Falls Whenevers" → "Whenevers"; your own team keeps its whole name. */
function shortName(t: BracketTeamDto): string {
  if (t.you) return t.name;
  const town = opponentTown(t.name);
  return town && t.name.length > town.length ? t.name.slice(town.length + 1) : t.name;
}

function Mark({ team }: { team: BracketTeamDto }) {
  if (!team.colors) {
    return (
      <span className="bracket__mark bracket__mark--you" aria-hidden="true">
        ★
      </span>
    );
  }
  return (
    <span className="bracket__mark" aria-hidden="true" style={{ background: team.colors[0], color: team.colors[1] }}>
      {opponentAbbreviation(team.name)}
    </span>
  );
}

function TeamLine({ team, wins, won, lost }: { team: BracketTeamDto; wins: number | null; won?: boolean; lost?: boolean }) {
  return (
    <li className={`bracket__team${team.you ? ' is-you' : ''}${won ? ' is-won' : ''}${lost ? ' is-out' : ''}`}>
      <span className="bracket__seed">{team.seed}</span>
      <Mark team={team} />
      <span className="bracket__name">
        <span>{shortName(team)}</span>
        <small>
          {team.wins}–{team.losses}
        </small>
      </span>
      <span className="bracket__wins">{wins ?? ''}</span>
    </li>
  );
}

/** Under a series: "Game 5 tonight" for yours while it's on, "Through game 4" for the rest. */
function seriesNote(x: BracketSeriesDto, tonight: number | null): string {
  if (x.winner !== null) {
    const [w, l] = x.winner === 'high' ? [x.highWins, x.lowWins] : [x.lowWins, x.highWins];
    const who = x.winner === 'high' ? x.high : x.low;
    return `${shortName(who)} win ${w}–${l}`;
  }
  if (x.yours && tonight !== null) return `${vocab.gameLabel(tonight)} tonight`;
  return x.played === 0 ? 'Starts this week' : `Through game ${x.played}`;
}

function SeriesBox({ x, tonight, label }: { x: BracketSeriesDto; tonight: number | null; label?: string }) {
  return (
    <div className={`bracket__series${x.yours ? ' is-yours' : ''}`} aria-label={label}>
      <ol className="bracket__teams">
        <TeamLine team={x.high} wins={x.highWins} won={x.winner === 'high'} lost={x.winner === 'low'} />
        <TeamLine team={x.low} wins={x.lowWins} won={x.winner === 'low'} lost={x.winner === 'high'} />
      </ol>
      <p className="bracket__note">{seriesNote(x, tonight)}</p>
    </div>
  );
}

/** A series not drawn yet: who it waits on. */
function Pending({ lines, note }: { lines: [string, string]; note: string }) {
  return (
    <div className="bracket__series bracket__series--tbd">
      <ol className="bracket__teams">
        {lines.map((l) => (
          <li key={l} className="bracket__team bracket__team--tbd">
            <span className="bracket__name">{l}</span>
          </li>
        ))}
      </ol>
      <p className="bracket__note">{note}</p>
    </div>
  );
}

/** Seeds as they stand, paired 1 v 4 and 2 v 3, before the playoffs start. */
function Projected({ seeds, a, b }: { seeds: BracketTeamDto[]; a: number; b: number }) {
  const high = seeds[a];
  const low = seeds[b];
  if (!high || !low) return <Pending lines={[`(${a + 1})`, `(${b + 1})`]} note="Seeds as they stand" />;
  return (
    <div className={`bracket__series bracket__series--projected${high.you || low.you ? ' is-yours' : ''}`}>
      <ol className="bracket__teams">
        <TeamLine team={high} wins={null} />
        <TeamLine team={low} wins={null} />
      </ol>
      <p className="bracket__note">If the season ended today</p>
    </div>
  );
}

function ConferenceBracket({ b, index, tonight }: { b: BracketDto; index: 0 | 1; tonight: number | null }) {
  const c = b.conferences[index]!;
  const semis = b.semifinals.filter((x) => x.conference === index);
  const final = b.conferenceFinals[index] ?? null;
  const started = b.status !== 'regularSeason';
  return (
    <section className={`card bracket__conf${c.yours ? ' is-yours' : ''}`} aria-label={c.name}>
      <header className="bracket__head">
        <h2 className="bracket__title">{c.name}</h2>
        {c.yours ? <span className="bracket__tag">Your conference</span> : null}
      </header>
      <div className="bracket__rounds">
        <p className="bracket__round">{roundName('semifinal', 'short')}</p>
        <p className="bracket__round bracket__round--final">{roundName('conferenceFinal', 'short')}</p>
        <div className="bracket__col">
          {started ? (
            semis.map((x) => <SeriesBox key={`${x.high.seed}-${x.low.seed}`} x={x} tonight={tonight} />)
          ) : (
            <>
              <Projected seeds={c.seeds} a={0} b={3} />
              <Projected seeds={c.seeds} a={1} b={2} />
            </>
          )}
        </div>
        <div className="bracket__join" aria-hidden="true" />
        <div className="bracket__col bracket__col--final">
          {final ? (
            <SeriesBox x={final} tonight={tonight} />
          ) : (
            <Pending lines={['Winner (1) vs (4)', 'Winner (2) vs (3)']} note={started ? 'Next week' : 'Week 11'} />
          )}
        </div>
      </div>
    </section>
  );
}

function LeagueFinal({ b, tonight }: { b: BracketDto; tonight: number | null }) {
  const [a, z] = b.conferences;
  return (
    <section className="board bracket__league" aria-label={roundName('leagueFinal')}>
      <p className="board__eyebrow">{roundName('leagueFinal')}</p>
      {b.leagueFinal ? (
        <SeriesBox x={b.leagueFinal} tonight={tonight} />
      ) : (
        <Pending
          lines={[`${a?.abbreviation ?? ''} champion`, `${z?.abbreviation ?? ''} champion`]}
          note={b.status === 'regularSeason' ? 'Week 12' : 'After the Conference Finals'}
        />
      )}
      {b.player.leagueChampion ? <p className="bracket__champs">🏆 League Champions</p> : null}
    </section>
  );
}

/** Your playoff picture in one line. */
function headline(b: BracketDto): { title: string; sub: string } {
  const p = b.player;
  const out = (round: PlayoffRound) => `Out in the ${roundName(round)}`;
  if (b.status === 'regularSeason') {
    return {
      title: p.alive ? 'The race is on' : 'Out of the race',
      sub: `The playoffs start ${formatDateLong(b.startsOn)}. Seeds as they stand.`,
    };
  }
  if (p.leagueChampion) return { title: 'League Champions 🏆', sub: `Won it all as the #${p.seed} seed.` };
  // Once it's over: who won it all.
  const f = b.leagueFinal;
  const winner = f?.winner ? (f.winner === 'high' ? f.high : f.low) : null;
  const after = b.status === 'complete' && winner ? `The ${shortName(winner)} won the ${roundName('leagueFinal')}.` : null;
  if (!p.qualified) {
    return { title: 'Missed the playoffs', sub: after ?? 'Your weeks 10–12 are Exhibition series. Every game still counts toward your record.' };
  }
  if (p.outIn) {
    const champs = p.conferenceChampion ? 'Conference Champions. ' : '';
    return { title: out(p.outIn), sub: `${champs}${after ?? 'The rest of your weeks are Exhibition series.'}` };
  }
  return { title: `Still alive · #${p.seed} seed`, sub: p.conferenceChampion ? 'Conference Champions. One more series.' : 'Win the week to move on.' };
}

export function PlayoffsScreen() {
  const [params] = useSearchParams();
  const current = useCurrentSeasonQuery();
  const today = useTodayQuery();
  const seasonId = params.get('season') ?? current.data?.id ?? null;
  const bracket = useBracketQuery(seasonId);

  const body = (() => {
    if (!params.get('season') && current.isPending) return <Loading label="Loading the bracket" />;
    if (seasonId === null) {
      return (
        <EmptyState title="No playoffs yet">
          <p>The bracket starts with your first {vocab.term.season.toLowerCase()}.</p>
        </EmptyState>
      );
    }
    if (bracket.isPending) return <Loading label="Loading the bracket" />;
    if (bracket.isError) {
      if (isApiError(bracket.error) && bracket.error.status === 404) {
        return (
          <EmptyState title="No playoffs this season">
            <p>This {vocab.term.season.toLowerCase()} was played under the old rules: the best record took each title.</p>
            <p>
              <Link to={`/team/standings?season=${seasonId}`}>Standings</Link>
            </p>
          </EmptyState>
        );
      }
      return <ErrorPanel error={bracket.error} onRetry={() => void bracket.refetch()} />;
    }
    const b = bracket.data;
    // Your series reads "Game 5 tonight" while today has a game in it.
    const t = today.data;
    const tonight =
      b.status === 'playoffs' && t?.series?.kind === 'playoff' && t.series.seasonNumber === b.seasonNumber
        ? (t.games.find((g) => g.status !== 'final')?.gameNumber ?? null)
        : null;
    const order: (0 | 1)[] = b.conferences[1]?.yours ? [1, 0] : [0, 1];
    const h = headline(b);
    return (
      <>
        <section className={`card bracket__you${b.player.leagueChampion ? ' is-champ' : ''}`}>
          <h2 className="bracket__youtitle">{h.title}</h2>
          <p className="bracket__yousub">{h.sub}</p>
        </section>
        <div className="bracket">
          {order.map((i) => (
            <ConferenceBracket key={i} b={b} index={i} tonight={tonight} />
          ))}
          <LeagueFinal b={b} tonight={tonight} />
        </div>
        <p className="fine">
          Numbers are seeds: the 3 division winners and one wild card in each conference, best record first. Every round is one
          week, best of 7. The other series are simulated and update as their games go final.
        </p>
        <p className="seasonhist__standings">
          <Link to={`/team/standings?season=${b.seasonId}`}>Standings</Link>
        </p>
      </>
    );
  })();

  return (
    <div className="screen screen--team screen--playoffs">
      <header className="screen__head">
        <div>
          <p className="screen__kicker">
            <Link to="/team">{vocab.tabs.team}</Link> /
          </p>
          <h1 className="screen__title">Playoffs{bracket.data ? ` · ${vocab.term.season} ${bracket.data.seasonNumber}` : ''}</h1>
        </div>
      </header>
      {body}
    </div>
  );
}
