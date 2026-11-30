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

## 2.0: Playoffs (target: Sunday, December 20, 2026)

The next major release, live for everyone the same day: seasons in week 6 or earlier
convert, later ones switch at their next season. A 9-series regular season, three
playoff weeks (Conference Semifinals, Conference Championship Series, League
Championship), then Review Week, so seasons stay quarterly. Titles: Division Titles, Top
Seeds, Best Records, Conference Champs, League Champs. Teams that are out play Exhibition
series. Twelve postseason badges in every tier, Finishing Strong among them.

## 2.1

- **Playoff picture screen.**
- **Scoreboard Watching and Back-to-Back badges.**
- **Secret badges:** Rematch, Seesaw, Buzzer Beater, Leap Day, Perfectly Average. Full plan:
[GAME_DESIGN §8a](GAME_DESIGN.md#8a-playoffs-planned-for-20).
- **Task reminders at a set time.** Give a task a time ("Workout, 6:30 a.m.") and get a
  notification then, but only on days it's in the lineup and only while it isn't checked
  off, so rest days and finished tasks stay quiet. Built on the existing reminders (Web Push
  and email). Still to decide: one time for every day or a time per weekday, a daily cap,
  and how it sits with the evening reminder.

## Later (ideas)

- **Passkey sign-in**, so no code is needed on a device you've used before.
- **More sports** for themes.
- **Location reminders** ("when I get to the gym"). A web app can't watch your location
  while it's closed, on iOS or Android, so this needs a native App Store / Play Store app
  (for example the current app wrapped with Capacitor): a developer account, store review
  and a location privacy policy. Worth it only if the app goes commercial. A smaller step
  first: a link to each task, plus a guide to using it in an iPhone Shortcuts "when I
  arrive" automation (iPhone only, set up by hand).

## Not planned

- **Social features** (friends, shared leagues, comparing with real people): they invite
  unfairness and cheating.
