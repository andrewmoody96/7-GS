# Roadmap

Short on purpose. **Now** is being built, **Next** is lined up, **Later** is ideas worth
keeping. Move things as plans change; [RELEASES.md](RELEASES.md) has how releases work.

## Now

- **1.1: launch.** A recap of everything since launch, badges for every account (earned for
  past play too), a season win goal in the guided setup, and one more pass through setup.
- **Email sign-in for real.** Confirm email delivery, then turn `ALLOW_DEV_LOGIN` off on
  Heroku.

## Next

- **Sunday recap email.** Last week's series and record, this week's plan, and any badge
  earned. A reason to come back each week.
- **Badge polish.** A badge's date earned, and a short celebration when a big one lands.

## 2.0: Playoffs (deploying Saturday night, December 19, 2026)

The next major release, live for everyone the same day: seasons in week 6 or earlier
convert, later ones switch at their next season. A 9-series regular season, three
playoff weeks (Conference Semifinals, Conference Championship Series, League
Championship), then Review Week, so seasons stay quarterly. Titles: Division Titles, Top
Seeds, Best Records, Conference Champs, League Champs. Teams that are out play Exhibition
series. Twelve postseason badges in every tier, Finishing Strong among them.

Also in 2.0: a bracket screen (Team → Playoffs), round names in each sport's words, a
Playoff Trips counter beside the five titles, a steadier simulated league (a .600 season
makes the playoffs about 85% of the time), fresh opponents first in the schedule, and
the deadline (until 11:59 AM) on Suspend game for last night’s loss, as Rally Cap has.
Plus a weekly off day (a no-decision that can still be played), a Tasks page under
Management, lineup-or-bench in every Add sheet, tips behind (?) buttons and a compact Today.
Released as v2.0.0-beta. Plan and decisions: [GAME_DESIGN §8a](GAME_DESIGN.md#8a-playoffs-20).

## Out of beta (after the first season wraps, about February 2027)

"Beta" comes off once the owner's first full season, playoffs included, is played on 2.0.
Its own release.

## Native iOS app (the step after that)

The developer account is in hand. Start by wrapping the existing app (Capacitor) to reach
the App Store with almost all of today's code, then add native features one at a time:
location reminders, on-device scheduled reminders, widgets. A full SwiftUI rewrite only if
the wrap falls short.

## 2.1

- **Playoff picture screen.**
- **Scoreboard Watching and Back-to-Back badges.**
- **Secret badges:** Rematch, Seesaw, Buzzer Beater, Leap Day, Perfectly Average. Full plan:
[GAME_DESIGN §8a](GAME_DESIGN.md#8a-playoffs-20).
- **Task reminders at a set time.** Give a task a time ("Workout, 6:30 a.m.") and get a
  notification then, but only on days it's in the lineup and only while it isn't checked
  off, so rest days and finished tasks stay quiet. Built on the existing reminders (Web Push
  and email). Decided: one time per task (every day it's in the lineup); tasks at the same
  time share one notification; sent up to an hour late, never later; a Task reminders
  switch in Settings; the time is set in the task sheet. Built once for 2.0 and taken back
  out (commit 08f68d9 on `2.0-postseason`, reverted): bring it back from there. **Needs a
  dyno that stays awake (Basic, not Eco)**, since reminders aren't sent while an Eco dyno
  sleeps, and a reminder check every minute rather than every 15.

## Later (ideas)

- **Passkey sign-in**, so no code is needed on a device you've used before.
- **More sports** for themes.
- **Location reminders** ("when I get to the gym"). A web app can't watch your location
  while it's closed, on iOS or Android, so this comes with the native iOS app (above),
  plus a location privacy policy for the store listing. A smaller step
  first: a link to each task, plus a guide to using it in an iPhone Shortcuts "when I
  arrive" automation (iPhone only, set up by hand).

## Not planned

- **Social features** (friends, shared leagues, comparing with real people): they invite
  unfairness and cheating.
