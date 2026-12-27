// Release notes, newest first (docs/RELEASES.md has how versions and releases work).
//
// - The app shows the entries an account hasn't seen yet, once, after an update
//   (components/WhatsNew). Fix releases don't pop up.
// - Settings → What's changed shows three tiles: the current version, the one before it,
//   and SINCE_LAST_MAJOR, a summary of everything since the last major release.
// - A feature or major release (1.2, 2.0) gets an entry; a fix release (1.2.1) bumps
//   APP_VERSION and goes on its feature release's entry as a `patch`.
// - `id` only has to be new and stay the same.

/** The version this build is. Bump with every release, fixes included. */
export const APP_VERSION = '2.0.2-beta';

/** How a version is shown in the app: "v1.1.0-beta". */
export const versionLabel = (version: string) => `v${version}`;

export interface ReleaseNote {
  id: string;
  /** The version it shipped in; null for the notes from before version numbers. */
  version: string | null;
  /** Shown as the heading, e.g. "Version 1.1". */
  title: string;
  /** Named groups of bullets, shown in order (a recap's "1.0: …", "1.1: …"). */
  sections?: { title: string; items: string[] }[];
  added?: string[];
  improved?: string[];
  fixed?: string[];
  /** Fix releases on top of this one, newest first (1.3.1 on 1.3). */
  patches?: { version: string; fixed: string[] }[];
  /** Covers everything before it: older notes aren't shown with it in the popup. */
  recap?: boolean;
}

/** A release's newest version: its latest fix release, or itself. */
export function latestVersionOf(note: ReleaseNote): string | null {
  return note.patches?.[0]?.version ?? note.version;
}

export const RELEASES: readonly ReleaseNote[] = [
  {
    id: '2.0.0',
    version: '2.0.0-beta',
    title: 'v2.0.0-beta',
    sections: [
      {
        title: 'Playoffs',
        items: [
          'Seasons are 9 series, then 3 playoff weeks, then Review Week.',
          'Division winners and a wild card from each conference make it. Win your conference, then the league.',
          'Out of the race? You keep playing Exhibition series.',
          'Your season switches over where it stands: in series 6 or earlier, the playoffs come this season. Further along, next season.',
          'A bracket in Team → Playoffs, and your round and seeds on Today.',
          '12 postseason badges.',
        ],
      },
    ],
    added: [
      'An off day: pick one day a week with no game (Settings). It’s a no-decision, and you can still play it by adding a task.',
      'Team → Management → Tasks: edit a task’s runs and notes in one place.',
      'Add a task to the lineup or the bench from any Add sheet.',
    ],
    improved: [
      'Today fits your lineup on screen: a slimmer scoreboard and a one-line Last night.',
      'Tips moved behind (?) buttons, so screens are less crowded.',
      'Suspend game on last night’s loss shows its deadline.',
      'Subs open as soon as the week starts, and runs to win moves by the difference in runs.',
    ],
    patches: [
      {
        version: '2.0.2-beta',
        fixed: ['Planning a day: Add a task opens on New, so you can make a task right there. Your other tasks are under Tasks.'],
      },
      {
        version: '2.0.1-beta',
        fixed: ['Adding a task to a day opens on New, with Bench and Tasks one tap away.', 'Buttons with an icon are centred.', 'Team names with a hyphen no longer look spaced out in the standings.'],
      },
    ],
  },
  {
    id: '1.4.0',
    version: '1.4.0-beta',
    title: 'v1.4.0-beta',
    sections: [
      {
        title: 'Playoffs arrive Sunday, December 20 (v2.0)',
        items: [
          'Seasons become 9 series, then 3 playoff weeks, then Review Week: still a quarter of a year.',
          'Division winners and a wild card from each conference make it. Each round is one series.',
          'Win your conference, then the league. Missed the playoffs or knocked out? You keep playing Exhibition series.',
          'Finished series 6 or fewer by December 20? Your playoffs start this season. Further along? Next season.',
          '12 postseason badges. Conference and league titles become Top Seeds and Best Records.',
        ],
      },
    ],
    added: ['Start your next season when you’re ready. Seasons no longer start on their own.'],
    improved: ['Standings show one table at a time, starting with your division. Tap your place up top to switch.'],
    patches: [
      {
        version: '1.4.7-beta',
        fixed: [
          'This Week has a new layout: pick a day, then change it right there. On a tablet or computer, the days sit beside the day you’re on and use the whole screen.',
        ],
      },
      {
        version: '1.4.6-beta',
        fixed: ['The Series screen no longer shows an old score on a slow connection, like right after a Scorer’s review.'],
      },
      {
        version: '1.4.5-beta',
        fixed: [
          'Scorer’s review: did something before midnight but forgot to check it off? The next morning, check it off once and it counts for last night.',
          'Games go final at midnight, so last night’s card (and Suspend game) shows right away.',
          'Your time zone follows your phone. Team & account settings can keep a fixed one.',
          'Makeup games say “Makeup” instead of “M”.',
        ],
      },
      {
        version: '1.4.4-beta',
        fixed: [
          'Improvements to the admin panel, and a weekly update email for admins.',
        ],
      },
      {
        version: '1.4.3-beta',
        fixed: [
          'A Head Start now counts in the standings, and every other team plays the same number of make-up games, so your record and the standings agree.',
          'Deleting a task, or lowering its points, before the week starts no longer leaves a day you can’t win. Days already affected are fixed.',
          'Basketball and hockey no longer say “runs to win” in a few places.',
        ],
      },
      {
        version: '1.4.2-beta',
        fixed: [
          'Tiebreaker bug fixes: every team now plays a schedule by your rules, so other teams’ records were recalculated. Yours didn’t change.',
          'Standings show each team’s division and conference records, the tiebreakers.',
          'Three-letter team badges fit in standings.',
          'Clearer wording for the bench and subs.',
          'On an iPad in landscape or a computer: a side bar and two columns, with your lineup on the left of Today.',
          'Your division at a glance on the Team page.',
          'A scouting report on the other team on the Series page.',
          'Team names are never cut off, and the series score shows both teams’ full names.',
        ],
      },
      { version: '1.4.1-beta', fixed: ['Finishing the setup no longer sends you through it a second time.'] },
    ],
  },
  {
    id: '1.3.0',
    version: '1.3.0-beta',
    title: 'v1.3.0-beta',
    added: [
      'Your own league of 29 small-town teams, split into conferences and divisions each season.',
      'Standings, with division and conference titles for the best record. No playoffs.',
      'Title counts in your team stats and Team History.',
    ],
    improved: ['A tidier Team page.'],
    patches: [
      { version: '1.3.7-beta', fixed: ['A ≡ menu at the top: Settings, How it works and What’s changed from any screen.'] },
      { version: '1.3.6-beta', fixed: ['Crop your team photo.', 'Sharper team photos (choose yours again to see it).'] },
      { version: '1.3.5-beta', fixed: ['Tidier standings: even columns, town over a bold team name.'] },
      { version: '1.3.4-beta', fixed: ['A bigger, roomier scoreboard.'] },
      { version: '1.3.3-beta', fixed: ['Scoreboards show just the score.'] },
      {
        version: '1.3.2-beta',
        fixed: ['A league title for the best record across both conferences.', 'Your league place in Standings.', 'Win streak and best streak share a tile.'],
      },
      {
        version: '1.3.1-beta',
        fixed: [
          'Leagues are now conferences.',
          'Cleaner standings that fit the screen.',
          'Long team names got shorter ones, one last time. Names won’t change again.',
          'Pages open at the top.',
        ],
      },
    ],
  },
  {
    id: '1.2.0',
    version: '1.2.0-beta',
    title: 'v1.2.0-beta',
    added: ['Ironclad, a new MVP badge.', 'Badges in your sport’s words.'],
    improved: [
      'A task is worth up to 4.',
      'Series badges arrive the moment you clinch.',
      'Tougher perfect-game and Iron Man badges.',
    ],
    patches: [{ version: '1.2.1-beta', fixed: ['Opponents from real small towns.'] }],
  },
  {
    // The id is what accounts remember having seen: never change it.
    id: '1.1.0',
    version: '1.1.0-beta',
    title: 'v1.1.0-beta',
    recap: true,
    sections: [
      {
        title: '1.0: everything since launch',
        items: [
          'Every day is a game, every week a best-of-7.',
          'Rally Caps, Rainouts and the Injured List.',
          'Plan your whole week on one grid.',
          'Baseball, basketball or hockey, with your own team name and photo.',
          'Home Screen app with reminders and automatic updates.',
        ],
      },
      {
        title: '1.1: Badges',
        items: ['Badges for everything you’ve played, in Team → Badges.', 'A season win goal in the guided setup.'],
      },
    ],
  },
  {
    // Everything from November 2026, before version numbers.
    id: '0.11.2026',
    version: '0.11.2026_beta',
    title: 'v0.11.2026_beta',
    added: [
      'Guided setup.',
      'Team photo.',
      'Optional password.',
      'A 3rd Rally Cap each month.',
      'Offline check-offs count until noon.',
      'Automatic updates.',
    ],
    improved: ['Runs to win comes from your lineup.', 'A simpler Team page.'],
    fixed: ['Every day with tasks can be won.', 'Offline unchecks stick.'],
  },
];

export const LATEST_RELEASE = RELEASES[0]!.id;

/** What's changed, third tile: the features and big fixes since the last major release. */
export const SINCE_LAST_MAJOR = {
  title: 'Since the last major release',
  since: 'v1.1.0-beta',
  items: [
    'Playoffs, Exhibition series and postseason badges.',
    'An off day each week, if you want one.',
    'Your own league, with conferences, divisions and standings.',
    'Scorer’s review: check off last night’s tasks the next morning.',
    'Start your next season when you’re ready.',
    'Tasks are worth up to 4.',
  ],
} as const;

/** At most this many entries in one popup, newest first. */
const MAX_SHOWN = 3;

/**
 * The entries newer than `seen`, newest first. Nothing seen yet (an account from before the
 * popup existed) or an id no longer listed means the newest few, so nobody misses a release.
 * A recap ends the list: it already covers what came before it.
 */
export function unseenReleases(seen: string | null): ReleaseNote[] {
  if (seen === LATEST_RELEASE) return [];
  const index = seen === null ? -1 : RELEASES.findIndex((r) => r.id === seen);
  const newer = (index === -1 ? RELEASES : RELEASES.slice(0, index)).slice(0, MAX_SHOWN);
  const recap = newer.findIndex((r) => r.recap);
  return recap === -1 ? newer : newer.slice(0, recap + 1);
}
