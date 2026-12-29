# Releases

How versions are numbered, how often things ship, and what to do on release day.

## Version numbers

| Kind | Example | What's in it | Players see |
|---|---|---|---|
| **Major** | 2.0 | Changes to how the game is played (scoring, rules), or very large features | The What's new popup |
| **Feature** | 1.2 | New features, gathered into one release | The What's new popup |
| **Fix** | 1.2.1 | Bug fixes, typos, small visual tweaks | Nothing pops up. Listed in Settings → What's changed if worth a line |

**Betas** carry a `-beta` suffix (`1.1.0-beta`) while the app is invite-only and still
being finished.

**Git tags** always start with `v`, betas included: `v1.1.0-beta`, `v1.2.0`. The app shows
versions the same way (Settings and What's new).

The version lives in one place, `APP_VERSION` in
[`apps/web/src/releaseNotes.ts`](../apps/web/src/releaseNotes.ts) (and `apps/web/package.json`
to match). Settings shows it, with a link to every release's notes.

## How often

- **Game-breaking bugs** (check-offs lost, wrong W/L, can't sign in): fixed and deployed the
  same day.
- **Other fixes and typos:** gathered up, deployed about once a week.
- **Features:** about every two weeks, deployed **Sunday evening**, so a new week (series)
  starts on the new version.
- **Rule changes never land mid-series.** Anything that changes scoring ships before a Monday;
  big rule changes wait for a new season, after Review Week.

Pull requests can merge into `main` whenever they're ready (the GitHub Pages demo follows
`main` on its own). **The Heroku deploy is the release.**

## Release day

1. Make sure `main` has everything for this release, and CI is green.
2. In `apps/web/src/releaseNotes.ts`:
   - bump `APP_VERSION` (and `apps/web/package.json`);
   - for a feature or major release, add an entry at the top (`id` and `version` both the new
     version). Short bullets in players' words, what they can do now, not how it works.
   - for a fix release, add a `patch` to the newest entry (`{ version, fixed }`, newest
     first). It doesn't pop up; it leads the current-version tile in What's changed.
   - A release that sums up a lot (like 1.1) gets `recap: true`: the popup then shows only it,
     not the notes it covers.
   - Keep `SINCE_LAST_MAJOR` current: a few bullets for the biggest features and fixes since
     the last major release (What's changed shows it as the third tile, after the current
     and previous versions).
3. Merge that to `main`.
4. Heroku: **Deploy → Manual deploy → `main` → Deploy Branch**. Database migrations run in
   the release phase.
5. Tag it so we always know what's live, on GitHub: **Releases → Draft a new release →
   Choose a tag** (type the new one, with its `v`: `v1.2.0-beta` for a beta, `v1.2.0` for a
   finished release), target `main`, and **Publish release**. Tick **Set as a pre-release** for a
   beta. (Claude sessions can't push tags, so this step is yours.)

## Never in a release

- **Renaming teams.** A team's name, and the opponent name on every series already
  created, never changes (GAME_DESIGN §8). New name lists or rules apply to teams drawn from
  then on. (v1.3.1 did a final, one-time rename by request; it records that it ran.)

## History

- **2.0.2-beta** (December 2026): Add a task on a day still being planned (This Week, next week) has two tabs: New (the default: name, runs and one-off, created and put in the lineup or on the bench in one step) and Tasks (the existing list). Default Lineups keeps its list for now.
- **2.0.1-beta** (December 2026): the Add sheet (a task added to a day the week has started) has three tabs: New (the default: name, runs and one-off, created and added in one step), Bench and Tasks; it keeps one height so the tabs stay put. Buttons with a leading icon pull the icon in 3px so the label looks centred. Standings names drop the table's tabular figures, which on iOS gave hyphens a digit's width ("Yeah - Laters").
- **2.0.0-beta** (December 2026): playoffs (9 regular series, then Conference Semifinals, Conference Championship Series and League Championship, then Review Week); Exhibition series for teams that are out; a bracket screen; titles become Division Titles, Top Seeds, Best Records, Conference Champs and League Champs; 12 postseason badges; a steadier simulated league and fresh opponents first; seasons in series 6 or earlier convert, later ones switch at their next season. Also: a weekly off day (a no-decision, set in Settings, which can still be played by adding a task; migration 0024); a Tasks page under Team → Management; add a task to the lineup or the bench from any Add sheet; tips behind (?) help buttons; a compact Today that shows the lineup without scrolling.
- **1.4.7-beta** (December 2026): This Week redesigned for every screen: a day picker (a strip on phones, a list beside the day on tablets and computers) and the picked day edited in place, one change at a time (must-hit, order, bench, remove, add). The screen uses the full width on tablets and computers.
- **1.4.6-beta** (December 2026): the offline cache for today, the current series, tasks and starters answers only when the network fails, no longer after a 4-second timeout, which had shown an old series (e.g. from before a Scorer's review) as current.
- **1.4.5-beta** (December 2026): Scorer's review, the morning after: last night's unchecked lineup tasks can be checked off once, counting at 11:59:59 p.m. (migration 0022); games go final at midnight instead of 12:30 a.m.; the account's time zone follows the phone unless set to a fixed one (Team & account); makeup games labelled "Makeup" on the series strip.
- **1.4.4-beta** (December 2026): admin only: a read-only Query page (SQL editor with suggestions and Format, sortable pages of 50 rows, CSV download; 20-second limit); a weekly Monday email to admins about sign-ups, refused or unused sign-ins and activity; a 90-day log of sign-in requests (migration 0021).
- **1.4.3-beta** (December 2026): a Head Start counts in the standings, with make-up games for every other team (the other teams no longer start playing during it); deleting a task or lowering its points before the week starts no longer leaves a day unwinnable (migration 0020 repairs unfinished days); basketball and hockey wording fixes.
- **1.4.2-beta** (December 2026): tiebreaker bug fixes (every team plays a schedule by the player's rules; other teams' records recalculated mid-season); standings show each team's division and conference records (the tiebreakers); three-letter badges fit; clearer bench and sub wording; a side bar and two columns on wide screens (iPad landscape, computers); your division on the Team page; a scouting report on the other team on Series; team names never cut off.
- **1.4.1-beta** (December 2026): finishing the guided setup no longer starts it over from step 1.
- **1.4.0-beta** (December 2026): a heads-up (popup and a Today banner) that playoffs arrive in 2.0 on Sunday, December 20; the next season starts only when you start it.
- **1.3.7-beta** (November 2026): a ≡ menu in the top bar (Settings, How it works, What's changed) in place of the ? button.
- **1.3.6-beta** (November 2026): crop your team photo; photos saved at 512 px instead of 192. Admin Accounts: each account's team badge; Last sign-in dropped.
- **1.3.5-beta** (November 2026): tidier standings: even columns, and every team as its town over a bold nickname.
- **1.3.4-beta** (November 2026): a bigger, roomier scoreboard.
- **1.3.3-beta** (November 2026): scoreboards show just the score (no hits / FG / SOG).
- **1.3.2-beta** (November 2026): a league title for the best record across both conferences.
- **1.3.1-beta** (November 2026): conferences instead of leagues, a tidier Standings page,
  and shorter team names.
- **1.3.0-beta** (November 2026): your own league of 29 teams, divisions dealt every season,
  standings, and division and league titles.
- **1.2.1-beta** (November 2026): opponents from real small towns (every past one renamed);
  the device count is gone from the admin Accounts page.
- **1.2.0-beta** (November 2026): a task is worth up to 4; badges count a series once it's
  decided; tougher perfect-game and Iron Man badges, and Ironclad.
- **1.1.0-beta** (November 2026, tag `v1.1.0-beta`): the first numbered release. A recap of
  everything since launch, plus badges, a win goal in the guided setup, and one more pass
  through setup for everyone.
- **v0.11.2026_beta** (November 2026): everything before version numbers, as one entry.
