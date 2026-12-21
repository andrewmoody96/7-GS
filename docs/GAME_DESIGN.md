# 7-Game Series — Game Design Spec (v0.4)

> Status: pre-code planning. This doc is the shared source of truth for design,
> frontend, and backend. Decisions marked **DECIDED** are locked for MVP;
> items marked **OPEN** need a call before implementation.

## 1. Concept

Every week is a best-of-7 playoff series. Every day is a game. You win a game by
completing the tasks in that day's lineup. Every game and every series rolls up into
a season record.

**The purpose of the app is to win the season.** Nobody is perfect. We set ourselves up
for failure with long lists, then punish ourselves for not getting everything done.
7-Game Series is here to help people set reasonable goals and see the value in what
they did accomplish in a day, even when it wasn't everything they'd hoped for.

Weekly planning, plus the rule that you can add to your plate but not take things off
once the week starts, helps users prioritize the must-do's and keep goals in check. Win
4 of 7 to win the series, and rack up wins toward the season goal by doing what you said
you'd do. Since 2.0, each season ends in playoffs (§8a).

## 2. Decisions so far

| # | Topic | Decision |
|---|---|---|
| 1 | Opponents | **DECIDED** — Generic, auto-generated opposing teams (one per week). |
| 2 | Games 5–7 after clinch/elimination | **DECIDED** — Always played. Every game counts toward the season record. |
| 3 | Rotation | **DECIDED** — Fixed: each weekday has one assigned starter (theme). |
| 4 | Platform | **DECIDED** — Mobile-first PWA. |
| 5 | Must-hit strictness | **DECIDED** — Missing a must-hit is a loss. Two or more missed must-hits = automatic loss, no appeal. |
| 6 | Rally Cap scope | **DECIDED** — Any loss can be contested with a Rally Cap, except one with 2+ missed must-hits (§6). |
| 7 | Skipping days / tasks | **DECIDED** — Only Rainouts (planned, whole day), Suspended games (emergencies) and the Injured List (a task). |
| 8 | Rainout outcome | **DECIDED** — The game is made up as a doubleheader later in the same series (§7). |
| 9 | Rainout allowance | **DECIDED** — 2 per month, with a 3rd earnable (§7). |
| 10 | Seasons | **DECIDED** — Quarterly: four seasons per year (12 series + a Review Week each), anchored to the user's start date (§5). |
| 22 | When a new user starts | **DECIDED** — Their choice: wait for Monday's Opening Day (the default), or start today with a Head Start (§5). |
| 11 | Day / week boundaries | **DECIDED** — Days run 00:00–23:59 in the user's local time. Weeks (series) run Monday–Sunday. |
| 12 | Point values | **DECIDED** — Free-form. Every task defaults to 1 run, and the user can set any whole number. |
| 13 | Offseason length | **DECIDED** — Exactly 1 review week per season. The weeks can't be combined. |
| 14 | Streaks across the offseason | **DECIDED** — Streaks pause and carry over, but never affect the new season's W/L (§5). |
| 15 | Rally Cap window | **DECIDED** — Until 11:59 a.m. the day after the game. |
| 16 | Weekly lineups | **DECIDED** — Each week is planned on a lineup card. Free edits until the week's first pitch; after that, lineups only grow (§4a). |
| 17 | Pinch hitters | **DECIDED** — A must-hit added after the week locks raises that day's runs to win by exactly its runs (§4a). |
| 23 | Adding to a later day | **DECIDED** — Added to today, a task is always a must-hit. Added to a later day, the user chooses; only a must-hit raises runs to win (§4a). |
| 18 | Non-required work | **DECIDED** — Lives on the bench. Promoting a bench task to must-hit makes it a pinch hitter. |
| 19 | One-off tasks | **DECIDED** — Retire when completed. A missed one-off must-hit moves to the next game day automatically (§4a). |
| 20 | Next week's card | **DECIDED** — Opens on Friday. |
| 21 | Emergencies | **DECIDED** — Suspended games, sharing the Rainout allowance (§7). |

## 3. Glossary (UI term → generic data term)

The backend stores generic names; the frontend maps them to baseball terms. This keeps
future sport skins possible.

| UI term | Data term | Meaning |
|---|---|---|
| Season | `season` | A quarter: 12 series of play followed by 1 offseason week (§5). |
| Head Start | `series.number = 0` | The days between an early start and Opening Day. Games count; not scored as a series (§5). |
| Offseason (Review Week) | `offseason` | The 1 week at the end of each season. No games, nothing recorded. |
| Spring Training | `preseason` | The partial week before a user's first Monday. Not counted. |
| Series | `series` | One Monday–Sunday week, 7 games. |
| Game | `game` | One scheduled day's contest. |
| Doubleheader | `game.slot = 2` | A made-up game played on the same day as another game. |
| Opponent | `opponent` | Generated team name. Their scoreboard score is one less than your runs to win. |
| Runs to win | `threshold` | The runs you need for a W, worked out from the day's lineup (see below). |
| Tasks | `task_definition` | All of a user's tasks/habits. Plain task-app wording on purpose: you **add a task** first, and the baseball layer starts once it's in a lineup. |
| Starter | `day_template` | Fixed weekday theme: default lineup, must-hits, threshold. |
| Lineup | `lineup_entry` | Tasks scheduled for a game, in priority (batting) order. |
| Must-hit | `required = true` | A lineup task that must be completed to win. |
| Runs | `points` | Points earned for completed tasks (default 1 per task). |
| Bench | `bench` | Optional tasks that can be subbed into a live game. |
| Injured List (IL) | `paused` | A task is paused; removed from lineups, streak frozen. |
| Rainout | `postponed` | A game called off and moved to a doubleheader (§7). |
| Rally Cap | `comeback_token` | A chance-based appeal of a loss (§6). |
| First pitch | `locked_at` | The moment the game's rules lock. |
| Final | `final` | The game result recorded at midnight. |

## 4. Winning a game

A game is a **W** when all of the following are true at 23:59:59 local time:

1. Every must-hit in the lineup is complete.
2. Runs ≥ the runs to win (the threshold).

**Runs to win comes from the lineup** (`rules.lineupThreshold`), never typed in: every
must-hit's runs plus half of the other lineup tasks' runs, rounded up (bench tasks don't
count). So it never exceeds what the lineup can score: **a day with tasks is always
winnable.** An empty day still needs 1 run: leave it empty and the L stands; add to it
and the first must-hit sets runs to win to its own runs, so a perfect day saves it.
While a week is still being planned (before its first pitch), runs to win follows every
lineup edit. Once it has started, **only a new must-hit raises it**, by exactly that
task's runs (capped as above); a regular task, or a batting task becoming a must-hit,
leaves it where it is. There is no minimum task count (dropped: a light day shouldn't
need padding to be winnable). Spots held for tasks on the IL count toward what the
lineup can score, so the IL never lowers the bar.

Results:

- **W**: all conditions met.
- **L**: runs to win not reached, all must-hits done. Rally Cap eligible.
- **L (forfeit)**: exactly one must-hit missed. Rally Cap eligible. (Stored as
  `forfeit`. On screen every L, whatever the reason, just reads "Loss".)
- **L (no appeal)**: two or more must-hits missed. Not Rally Cap eligible.
- **W (rally)**: a loss overturned by a successful Rally Cap.

**No lead until it's earned (live).** While a must-hit is open, the opponent keeps pace,
so the best you can show is a tie. Finishing the last must-hit breaks it: the opponent
stops where it was and every task after widens the lead. Your own score only ever goes up.

**The scoreboard never shows a tied final.** Just like baseball, a game can't end 4–4.

- The opponent's score is always one less than your runs to win. Reach your number and
  you're ahead (runs to win 4 → you win 4–3).
- A **W** always shows more runs than the opponent. A Rally Cap win that was short on
  runs is credited with walk-off runs, enough to win by one (2 runs vs. runs to win 5 →
  W 5–4).
- An **L** always shows fewer runs than the opponent. If you finished one run short, or
  piled up runs but missed a must-hit, the opponent is credited the go-ahead run
  (3 vs. runs to win 4 → L 3–4; 8 runs with a missed must-hit → L 8–9).
- A live game can be tied; only finals can't. Run differential uses these scoreboard
  numbers, so every W adds to it and every L subtracts.

**Points.** Each task is worth 1 run unless the user sets a different whole number, up to
4: no play scores more than a grand slam (rules `LIMITS.taskPointsMax`; basketball and
hockey show the same cap in buckets and shots). A bigger job is better split into two tasks.
Thresholds are set in runs, so a user who never touches point values can think of the
threshold as "tasks completed."

**First pitch lock.** Before first pitch, the lineup, must-hits, and threshold are all
editable. After the lock (a user-set time, or the first check-off, whichever comes first):

- The threshold and must-hits are frozen, except as below (pinch hitters, subs).
- Bench substitutions are allowed only for non-required, unfinished tasks and are logged
  in the box score. They open with the **week's** first pitch, not just the day's: once
  the week has started the lineup can only grow, so a sub is the way to swap a task out
  even before that day's own first pitch. Runs to win follows the swap: it moves by the
  difference in runs (in − out, never below 1), so the day stays exactly as hard as before
  (rules `substitutionThreshold`). Subbing a 1-run task in for a 3-run task drops it by 2.
- Any active roster task, including one created today, can be added to the bench at any
  time until the game is final. It only counts once it's subbed in, so it never changes
  what a W requires.
- Point values are copied onto the lineup entries, so later roster edits never
  rewrite history.

**Day boundary.** Tasks must be done by 23:59:59 local time. Midnight starts the next
game, and last night's goes final then (since 1.4.5; before, 30 minutes later). A
check-off made at 11:58 p.m. on a weak connection still counts when it syncs (late
check-offs, below). "Local" is the account's zone, which follows the phone's unless it's
set to a fixed one; a change applies from the next game.

**Scorer's review** (since 1.4.5). Done before midnight but not tapped? The first time the
app is open on the next calendar day (at midnight, if it's open then), a full screen lists
last night's unchecked lineup tasks: "Did you finish any of these before midnight?" Those
checked count for that game at 11:59:59 p.m., marked "Scorer's review" in the box score,
and the game is worked out again like a late check-off (a Rally Cap rolled on a game that
becomes a W is given back). It's offered once: answered (nothing checked counts too), it's
gone, and it's gone anyway once that next day ends. Only last night's games, not earlier
ones; not for a no-decision. Suspend game and the Rally Cap still work until noon.

**Late check-offs.** Every check-off, uncheck and "partly done" carries the device's time
when it happened, and offline ones are replayed in order with those times. One stamped
before midnight that only arrives after the game is final still counts until **noon the
next day** (the Rally Cap window): the game is worked out again, with its series and
season, streaks and bonuses. If it turns an L into a W, a Rally Cap rolled on it is given
back. A one-off done late retires and leaves the next day; one undone late carries over.
After noon the result stands. Guards against a wrong or set-back clock: times more than 5
minutes ahead are rejected, the device refuses to queue an action stamped more than a
minute before the one queued last, and the noon cutoff bounds everything else. A
no-decision stays one.

## 4a. The weekly lineup card

Like a fantasy lineup, each series is planned as a week.

- **The card:** Team → Management → This Week shows all 7 days of a week. Each day starts
  from its weekday starter; opening the card builds the week's lineups so they can be
  edited. (Starter edits after that apply from the next unbuilt day.) The days are a
  picker (a strip on phones, a list beside the day on tablets and computers), opening on
  today or the first day still to play; the picked day shows its lineup. While the week is
  being planned, each change (must-hit, order, bench, remove, add) saves as it's made.
- **When it opens:** the current week any time, and next week from **Friday** on, so a
  weekend "game planning" session can set the whole upcoming series. During Spring
  Training, Opening Week is open right away.
- **Before the week's first pitch:** anything goes. Add or remove tasks, reorder, set
  must-hits, change runs to win, place one-offs on specific days.
- **After the week's first pitch** (the earliest lock of any game that week, normally
  Monday's): lineups only grow. **The bar never drops.**
  - In the app this is the **Add a task** button on Today and on the lineup card (task
    words first; "pinch hitter" is the flavor). The sheet can also create a brand-new
    task on the spot.
  - **Pinch hitter:** add a new must-hit to today or any later day, even mid-game. That
    day's runs to win rises by exactly the task's runs, so the cushion between runs to
    win and available runs stays the same. On the scoreboard the opponent "answers back"
    with the same number of runs.
    **Exception, an out-of-reach day:** if runs to win was already above everything the
    lineup could score (an empty default day still needs 1 run, or a target set too
    high), the raise starts from what the lineup could score instead, so doing every task
    always wins. Spots held for tasks on the IL count as scoreable. Migration 0008
    repaired unfinished days the old rule had left out of reach.
  - **Regular task, later days only:** when adding to tomorrow or any later day, the user
    chooses whether the task is a must-hit. Left off, it joins the lineup as a regular
    task: it scores runs when done and skipping it doesn't lose the day by itself. Runs to
    win stays where it is: once the week has started, only a must-hit raises it. A task
    added to **today** is always a must-hit; today's "maybe" belongs on the bench.
  - **Bench:** add any task to a day's bench. Bench work is optional; it only counts once
    subbed in for a non-must-hit.
  - **Promote:** turning a bench task into a must-hit makes it a pinch hitter (same rule:
    its runs are new to the lineup, so runs to win rises by them).
  - **Require a batting task:** making a task already in the lineup a must-hit doesn't
    raise runs to win. Its runs were already available, so the cushion stays the same.
    (A carried-over one-off that was already planned that day works the same way.)
  - Not allowed: removing tasks, turning off must-hits, lowering runs to win.

### Editing and deleting tasks

The same rule applies: a week under way never gets easier. Changes show up right away,
but days already under way keep what they were planned with.

- **Name and notes** change everywhere at once, including days under way. They're labels.
- **Worth** changes on the task list, the rotation and any day whose week hasn't started.
  Days in a week already under way keep the old runs; the task shows "Worth 2 runs from
  Monday. This week stays 1 run."
- **Recurring/one-off** changes at once; it doesn't change what a win takes.
- **Delete** always asks first. The task leaves the task list, the rotation and any day
  whose week hasn't started. In a week already under way it stays in the lineups it's in
  through Sunday, marked **Leaving**, and still counts exactly as planned (a must-hit is
  still a must-hit). Until then **Undo delete** brings it back, rotation spots included.
  Past box scores always keep it.
- **Days whose week hasn't started** follow their lineup: when a task leaves one or its
  worth changes, runs to win is worked out again (rules `lineupThreshold`), so doing every
  task always wins. (Before 1.4.3 it stayed where it was, which could leave a day out of
  reach; migration 0020 repaired unfinished days.)
- A task's name in any lineup opens its edit window.

### Recurring and one-off tasks

- **Recurring** tasks ("Lift weights") stay on the roster.
- **One-off** tasks ("Haircut for Dad's inauguration") retire automatically once the game
  they were completed in goes final.
- **A missed one-off must-hit carries over.** The day still counts (an L, a Rally Cap
  roll, or a Suspended game). The task is then added to the **next game day** as a
  pinch-hit must-hit, raising that day's runs to win, and repeats until it's done. It
  skips Review Week. A one-off that wasn't a must-hit doesn't move.

## 5. Seasons and offseason

### Calendar math

A year is treated as 52 weeks, split into four quarterly seasons of 13 weeks each (for a
player who starts each season right after Review Week):

```
| S1: 12 series | Off: 1 wk | S2: 12 series | Off: 1 wk | S3: 12 series | Off: 1 wk | S4: 12 series | Off: 1 wk | → repeat
```

- **12 weeks of play + 1 offseason week = 13 weeks ≈ 3 months**, so a year holds four
  seasons and 4 offseason weeks in total. A season has 84 games.
- **Opening Day** of Season 1 is the **first Monday on or after the user's start date**.
- The days between sign-up and that Monday are the user's choice:
  - **Wait for Opening Day (default): Spring Training.** The user can add tasks, set up
    the rotation and plan Opening Week, but nothing is recorded.
  - **Start today: a Head Start.** From the day they choose through Sunday, every day is
    a real game that counts toward the Season 1 record (so that season has up to 6 more
    games, and the win goal can be set that much higher). The partial week is **not
    scored as a series**: no clinch, no series W/L, no Iron Man or series bonus. Series 1
    still starts on Monday. The choice is offered on the Today screen all through Spring
    Training and can't be undone. The win goal stays open until Opening Day.
- **Later seasons never start on their own (since 1.4).** The player starts each one
  (rules `nextSeasonStartFor`, `users.season_starts`), so someone who drifts away doesn't
  come back to 0–21:
  - **During Review Week**, a Start next season button sets Opening Day for the Monday
    after it. For a regular player that's the old schedule exactly.
  - **If Review Week ends untapped**, the offseason simply continues: no games, no
    losses, streaks frozen, for as long as it takes. Today keeps offering the start.
  - **One nudge, once:** the last evening of Review Week (Sunday, 6–10 p.m.), if the next
    season isn't started, a reminder says it's ready when they are (part of the "Plan next
    week" reminders). Nothing after that.
  - **Back later**, it works like Season 1: start on the coming Monday, or take a **Head
    Start** from today (not during Review Week). On a Monday the season starts that day.
    A season set for Monday can still take a Head Start before then.
  - Opening Day is never in the past, so no game is ever created for a day already gone.
- 52 weeks is 364 days, so season start dates drift about one day earlier each
  calendar year. That's acceptable; series always stay Monday-aligned. A break moves a
  player's later seasons off the calendar quarters; every league is its own anyway.

**2.0 keeps the 13 weeks but splits them differently:** 9 regular-season series, 3
playoff weeks, then Review Week (§8a).

Review Week can't be skipped or shortened. Tasks and starters can be edited at any time
during a season; the week exists as a built-in prompt to review the season and tweak the
setup.

### During the offseason (Review Week, and any break after it)

- No games, no check-offs, no results.
- Streaks (task streaks and win streaks) are **frozen**: not broken and not extended.
  They resume when the next season starts.
- **Carried-over streaks never touch the new season's W/L.** They show on streak
  displays and in career stats only. Season W/L totals always start at 0–0, and the
  Rally Cap streak bonus uses **only wins from the current season**. A user who ends
  Season 1 on a 6-game streak starts Season 2 at the 20% base.
- No Rally Caps or Rainouts are used or granted.
- Offseason activities:
  - **Season review**: final record, awards (Series MVP task, longest streak, best
    comeback), season-over-season comparison.
  - **Front office**: retire tasks, add tasks ("free agency"), rebuild starters, set the
    next season's goal. All of this can also be done any time during the season; Review
    Week is just a dedicated moment for it.

### Season standings

Each season tracks:

- game record (W–L, win %), with Rally wins counted as Ws and also tallied separately,
- series record (series won–lost),
- run differential (runs scored minus thresholds),
- sweeps, comeback series (won after trailing 0–3, 1–3), Rally Cap wins.

**Season goal**: the user sets a target win count (e.g. 50 of 84 games). The app
shows pace and Games Behind (GB), so every game matters even after a series is decided.
Season stats reset each season; lifetime ("career") stats keep accumulating.

## 6. Rally Cap (comeback token)

A genuine, rare shot at turning a loss into a win. It should land often enough on a hot
streak to build confidence, and miss often enough that nobody plans around it.

### Eligibility

- The game is an **L** with **at most one** missed must-hit.
- Two or more missed must-hits = no roll offered.
- The user has a token available.
- The roll is available from midnight (game goes final) until **11:59 a.m. the next
  day**. If the window passes without a roll, the L stands.
- Rally Caps cannot be used on Spring Training or offseason days.

### Token supply

- **1 token per calendar month** by default.
- **Earn a 2nd token** that month by winning a series without using a Rally Cap.
- **Earn a 3rd token** that month with a **7-game win streak** (this season) that has at
  least **3 perfect games** in it: every task in that day's lineup done. Rally Cap wins
  extend the streak but are never perfect. At most one a month.
- Hard cap of 3 held at once. Tokens do not roll over between months.
- Max **one Rally Cap per series**.
- A roll uses up the token whether it hits or misses.

### Odds

Shown to the user **before** they roll. Transparent odds keep expectations honest.

**Step 1: base chance from the current win streak** (consecutive games won before today, counting only this season):

| Win streak | Base chance |
|---|---|
| 0–1 | 20% |
| 2 | 24% |
| 3 | 28% |
| 4 | 31% |
| 5+ | 34% |

**Step 2: how close the game was.** Closeness = the lower of
`runs ÷ threshold` and `tasks done ÷ minimum`.

| Situation | Adjustment |
|---|---|
| Closeness ≥ 75% (or score fully met) | 0 |
| Closeness 50–74% | −5% |
| Closeness < 50% | −10% |
| One must-hit missed | −5% |

**Step 3: bonuses**

| Bonus | Adjustment |
|---|---|
| Warning track: the missed must-hit was marked "partial" before midnight | +4% |
| Run cushion: runs ≥ threshold + 50% | +2% |
| Saved Rally Caps: each other token still held when rolling | +3% each |

Saving them up pays off: a roll made while holding 3 gets +6%. It never makes a roll a
sure thing; the 40% cap still applies.

**Limits**: the result is capped at **40%** and floored at **10%**. A cold streak never
lowers the base below 20%; only a poor game does.

Examples:

| Scenario | Chance |
|---|---|
| 5-game win streak, missed one must-hit (partially done), scored 8 vs 5 | 34 − 5 + 4 + 2 = **35%** |
| No streak, all must-hits done, scored 4 vs 5 | **20%** |
| 3-game streak, missed one must-hit, scored 2 vs 5 | 28 − 10 − 5 = **13%** |
| No streak, one must-hit missed, nothing else done | 20 − 10 − 5 = 5 → floor **10%** |

### Presentation

- Show it as a dice "at-bat" (in the spirit of tabletop dice baseball) using
  percentile dice (two d10s, 1–100), since odds move in 1% steps. Example: at 34%
  the screen reads "Need 34 or under."
- A hit is a **Walk-off W**: jumbotron moment, recorded as `W (rally)` in the box score
  and counted separately in season stats.
- A miss shows "Struck out looking." The game stays an L. No re-roll and no refund.

### Integrity (backend)

- The roll is made **server-side** with a CSPRNG. The client only animates the result it
  receives.
- Store `odds`, `odds_breakdown`, `roll`, `result`, `token_id`, and a timestamp. The
  record is immutable and idempotent per game: a refresh or retry returns the same
  result.
- The one exception: a late check-off (§4) that turns the L into a W erases the roll and
  gives the token back, since the Rally Cap was never needed.

## 7. Rainouts, Suspended games and the Injured List

These are the real tools for deferring or skipping. One principle covers all three:
**after the week's first pitch, the bar never drops.** A Rainout or Suspension moves the
bar to another day; the IL changes who clears it.

| Situation | Tool |
|---|---|
| You know in advance a whole day is gone (travel, a wedding) | **Rainout**, before that day's first pitch |
| Something happens mid-day, or you couldn't open the app until the next morning | **Suspended game** |
| One task is impossible for a while (an injured ankle) | **Injured List** |
| You could have done it and didn't | The **L**, or a Rally Cap roll |

### Rainout (whole game → makeup doubleheader)

- Must be called **before first pitch** of that game (that day's, not the week's). After
  that, use a Suspended game for emergencies.
- The game moves with its full lineup: same must-hits, same runs to win, and any pinch
  hitters or one-offs placed on it.
- The user picks a **makeup day later in the same series** (defaults to the next day).
  That day becomes a **doubleheader**: Game A is the day's own starter and lineup, and
  Game B is the postponed starter and lineup. Each game is decided on its own.
- Constraints:
  - A Rainout can't be called on **Sunday**, because no makeup day is left in the
    series. The UI shows "No dates left in the series."
  - At most **one doubleheader per day**, so a series can hold at most 3 Rainouts in
    practice (Mon→Tue, Wed→Thu, Fri→Sat style).
  - A makeup game can't itself be rained out.
- All 7 games are always played, so series and season records stay comparable.

### Rainout allowance

- **2 Rainouts per calendar month.** Unused ones do not roll over.
- **Earn a 3rd: "Iron Man" bonus.** Play a full series exactly as scheduled (no
  Rainouts, no doubleheaders) and win at least 5 of the 7 games. The bonus Rainout:
  - is limited to one earned per calendar month,
  - stays available until used or until the season ends, even across months,
  - can't be stacked: a user holds at most one bonus Rainout at a time.

  Why this incentive: the Rally Cap bonus rewards winning a series; the Rainout bonus
  rewards consistency (showing up every day as scheduled). They push different habits
  and don't double-reward the same week.

### Suspended game (emergencies)

Baseball's rule for a game stopped partway through: it isn't a loss; it resumes later.

- **When:** any time on the game's day, or until **noon the next day** (the Rally Cap
  window), because in a real emergency you may not open the app that night. Not after a
  Rally Cap roll on that game, and not on a W.
- **What happens:** progress is kept. The game resumes on a later day in the same series
  (the user picks; it can be the same morning if called the next day) as a
  doubleheader, with the same must-hits and runs to win.
- **No day left** (Saturday or Sunday, a game that already moved once, or a multi-day
  emergency): it ends as **"Suspended — no decision"**. Neither a W nor an L; streaks are
  frozen, not broken. A finished series tied on wins is decided by run differential, else
  it's a split.
- **Cost:** one Rainout from the shared monthly allowance. With none left, the day is
  played out like any other.
- Iron Man requires a week with no Rainouts **and** no Suspended games.

### Off day (2.0)

One standing rest day a week, picked in Settings (None, or Monday–Sunday).

- **What it is:** that day's game is a **no-decision** from the start: no lineup, no
  reminders, neither a W nor an L. The series is six games; first to 4, and a 3–3 split
  goes to run differential like any no-decision week.
- **When it applies:** from the next week that hasn't started. Anything planned for that
  day in a week already open is cleared (it comes back if the off day moves). Not in the
  Head Start or Review Week; it does apply in the playoffs and Exhibition.
- **Scheduling:** makeups and suspension resumes never land on it; one-offs and carryovers
  skip it.
- **Playing it anyway:** until the day ends, the player can add tasks to it (Play it anyway,
  or pick it in Add task). It becomes a normal game with an empty lineup: everything added
  is a must-hit, so runs to win is what they add up to. It takes that weekday's default
  lineup name with "(Off Day)" added, e.g. "Midweek Grind (Off Day)". Emptied again before the week's
  first pitch, it's the off day again; after that, lineups only grow, so it's played out.
- **Badges:** Iron Man still counts. The off day bridges the check-off streak (neither
  breaks nor extends it), and 6–0 with an off day is a Sweep. Game 7 and Reverse Sweep
  need all seven games, so a week with an off day can't earn them.

### Injured List (single task)

- **When it starts:** today, unless the task is in today's game and that game (or its
  week) has already had first pitch. Then today's game keeps it and the stint starts
  tomorrow.
- **What it does:** from the start date the task leaves every planned day, **and runs to
  win doesn't drop.** Its must-hit status goes with it (that's the relief); its runs are
  covered from the bench. Its streak is frozen.
- **Held spots:** each day it leaves keeps a hold on its spot (batting order position,
  must-hit or not, its runs), shown on that day as **"On the IL"**. Days built while the
  task is already out hold a spot the same way.
- **Activation** (after the minimum stint) puts the task back into every held spot from
  **tomorrow** on, in the same batting order position, without changing runs to win. Days
  not planned yet simply include it from its starter. Cancelling a stint that hasn't
  started yet puts it back everywhere.
- **Your plan wins:** if you re-plan a day yourself while the task is out (before the
  week's first pitch), that day drops its hold and keeps your plan. Retiring a task drops
  all its holds.
- **Minimum stint: 3 game days.** Spring Training and Review Week don't count, so a stint
  pauses through the offseason. The IL can't be used to dodge a single hard day.
- When a task leaves a lineup, the batting order closes up (1, 2, 3), and substitutions
  stay paired in the box score.

## 8. Opponents: your league

- **Your own league of 29 teams** (you're the 30th, like MLB), drawn once and kept
  (`league_teams`, rules `generateLeague`). Each is a real small town and a nickname for
  putting things off, starting with the same letter: the *Pontiac Procrastinators,
  Litchfield Last Minutemen, Walla Walla Wafflers*. Every town, nickname and color pair in
  a league is different; a new team's name is at most 23 characters (rules
  `TEAM_NAME_MAX`; a long one wraps to two lines in standings); badges show the initials.
  No real league marks, logos or names.
- **Names never change.** A league is drawn once and kept, and every series keeps the
  opponent name, colors and badge it was created with (`series.opponent_*`), so Team
  History reads the same forever. Updates to the name lists only affect teams drawn after
  them; no release renames existing teams or past series. The one exception was the v1.3.1
  deploy, which renamed, once, the teams whose names broke the 23-character rule or used a
  retired nickname (`finalTeamRename`, recorded so it can't run again).
- **The hierarchy is league, conferences, divisions, teams.** Every season your league is
  dealt again into two conferences (the Early Bird Conference and the Night Owl
  Conference, EBC and NOC) of three five-team divisions (EBC Central, NOC West and so on)
  (rules `seasonAlignment`).
- **Your 12 series** (rules `seasonSchedule`), MLB's balanced schedule scaled down:

  | Tier | Who | Series |
  |---|---|---|
  | Division | your 4 rivals, each once | 4 |
  | Regular | 5 of the 10 others in your conference | 5 |
  | Irregular | 3 of the 15 in the other conference | 3 |

  Teams you've faced longest ago come first, so all 29 come up within about a year.
  Never the same team two weeks running. A Head Start week faces an irregular team that
  isn't on the season's schedule.
- **Standings** (rules `seasonStandings`): every team plays 84 games (plus a Head Start's). Your games count as
  you played them. The other teams play a schedule by the same rules as yours (rules
  `leagueRounds`, since 1.4.2): each of its 4 division rivals once, then 5 from the rest of
  its conference and 3 from the other, never the same team twice. A conference has 15
  teams, so the 5-and-3 split can't work for all of them: one team per conference plays 6
  and 2. Each game is drawn from a strength every team gets for the season (a few run hot).
  A day's games count once it's gone final. A Head Start counts too (since 1.4.3): on each
  of its days every other team plays a make-up game against a team from the other
  conference, so every team has played as many games, your standings record matches your
  season record, and division and conference records are untouched.
- **Standings show the tiebreakers:** every team's division and conference record sits
  under its name (since 1.4.2).
- **Titles, no playoffs:** the best record in your division when the season ends is the
  division title; the best record in your conference is the conference title; the best
  record across the whole league (all 30 teams) is the league title. Ties:
  overall record, then record in the division, then in the conference, then run
  differential (never head-to-head). Winning the season is still just a winning record (§5); the titles reward
  finishing ahead of everyone else.
- Titles show under the team stats and in Team History, and every finished season has its
  standings.
- **2.0 adds playoffs** and renames the best-record titles (§8a).

## 8a. Playoffs (2.0)

Built in v2.0.0-beta. For seasons that finish under 1.x (§ Rolling out 2.0), §5 and §8 are
the rules.

**Never in the game:** social features (friends, shared leagues, comparing with real
people). They invite unfairness and cheating; your league stays yours.

### The season: still 13 weeks, four a year

| Weeks | What |
|---|---|
| 1–9 | Regular season: 4 division rivals, 3 others from your conference, 2 from the other conference |
| 10 | Conference Semifinals |
| 11 | Conference Championship Series |
| 12 | League Championship Series |
| 13 | Review Week |

Every round is one week and one best-of-7 series, so the daily routine never changes;
only the stakes do. **Everyone plays a series every week**, in the playoffs or not: the
weekly series is what keeps people playing 4 days out of 7.

### Making the playoffs

- **4 teams per conference:** the 3 division winners, plus one wild card (the best record
  among the rest). Seeds 1 v 4 and 2 v 3; the best record in the conference is the #1
  seed.
- The other teams play the same 4-3-2 split (rules `leagueRounds`). Over 9 weeks a
  15-team conference can't give everyone 2 games against the other one: one team per
  conference plays 3 of them and 2 conference games. A season that converts to 2.0
  part-way keeps the weeks it already played; the rest are drawn without repeats, division
  games first. A Head Start's make-up games carry over unchanged.
- Standings and titles count the **regular season only** (9 series, 63 games). Your season
  record, win goal and season badges (Winning Season, Goal Getter, Perfect Season) still
  count all 12 weeks.
- From week 6 the standings mark the race: **x** clinched a playoff spot, **y** clinched
  the division, **z** clinched Top Seed, **e** eliminated (mathematically out).
- A playoff series tied on games and runs (no-decisions) goes to the higher seed.
- Seeding is bragging rights, not a rule perk: your series is decided by your own runs
  against your own runs to win, whoever the opponent is.

### Round names by sport

Each sport uses its natural word, never a real trophy or brand name. Only one round is on
screen at a time (week 10, 11 or 12). Short forms are for the top bar.

| Week | Baseball | Basketball | Hockey |
|---|---|---|---|
| 10 | Conference Semifinals (Conf. Semifinals) | Conference Semifinals (Conf. Semifinals) | Conference Semifinal (Conf. Semifinal) |
| 11 | Conference Championship Series (Conf. Championship) | Conference Finals (Conf. Finals) | Conference Final (Conf. Final) |
| 12 | League Championship Series (League Championship) | League Finals | League Final |

Title counters and **Exhibition** read the same in every sport.

### The bracket

Its own screen, **Team → Playoffs**, linked from Standings and (in weeks 10–12) from a
line under Today's headline ("Conference Semifinals · (4) vs (1) · Bracket ›").

- Each conference: its two Semifinals on the left, joined to its Final on the right. The
  League Championship Series sits below both, in scoreboard green. Numbers are seeds.
- Your series is outlined and your row shaded; while it's on, it reads "Game 5 tonight".
  The other series are simulated and update as their games go final ("Through game 4").
- Before week 10 it shows when the playoffs start and the seeds as they stand. After the
  playoffs it stays with that season as the record of who won.
- Seeds also show beside both teams on Today's scoreboard and in last night's result.
- The race picture (clinch scenarios, magic numbers) is 2.1, not this screen.

### Titles

| Counter | How you win it |
|---|---|
| **Division Titles** | Best record in your division |
| **Top Seeds** | Best record in your conference |
| **Best Records** | Best record in the league (all 30 teams) |
| **Conference Champs** | Win the Conference Championship Series |
| **League Champs** | Win the League Championship |

- **Existing titles carry over** under their real meaning: today's conference titles
  become Top Seeds and league titles become Best Records. No one becomes a champion
  retroactively.
- **Playoff Trips** counts the seasons you made the playoffs. It isn't a title, but it's
  the counter most players will move.
- **Team page:** six tiles in two rows, regular season over postseason: Division Titles,
  Top Seeds, Best Records / Playoff Trips, Conf. Champs, League Champs. A championship
  tile above zero turns gold with a 🏆. Team History's career stats show the same six.
- **No trophy names.** Titles stay plain (no invented or real trophy names), which keeps
  branding questions out of the way.
- Ties as today: overall record, then division, then conference, then run differential.

### The simulated league: a steady league

The other 29 teams are simulated. Every simulated win is another team's loss, so the
league can't quietly be made weaker; instead it's tuned so **your** season decides more
than a rival's luck. The same rules apply to every team and none of them looks at your
record (no rubber-banding).

- **Calmer spread:** team strengths about .380–.620 for the season (was about .350–.650,
  with a few running hot).
- **Steadier weeks:** a simulated team's week lands closer to what its strength predicts,
  so fewer fluke 7–0 weeks let a middling rival run away.
- **Hot and cold weeks:** each week every simulated team gets a small random lift or dip,
  so the standings move and a rival can stumble.
- **Second-half settling:** from week 5, strengths drift partway back toward .500, so
  races stay close into weeks 7–9 and fewer players are out early.

Odds of making the playoffs, measured on the rules over 300 simulated leagues: .450 →
about 15%, .500 → 34%, .550 → 64%, .600 → 85%, .650 → 95%. (A .450 player sometimes
finishes above .500: that luck is theirs.) A season that converts to 2.0 keeps the league it started with
(changing strengths mid-season would rewrite records already shown); the steady league
starts with seasons that begin on 2.0.

### Opponents: fresh first

The 4 division series are against your division rivals as dealt that season. For the
other 5 (3 from your conference, 2 from the other), the schedule prefers teams you
haven't played in longest. Division rivals are dealt at random each season, so a year
(four seasons) usually reaches 27–29 of the 29 teams, and any six seasons in a row reach
all of them. A converted season's remaining weeks are drawn the same way.

### Out of the playoffs: Exhibition

Missed the playoffs, or knocked out: you play an **Exhibition** series each remaining
week against another team that's out. It counts toward your record, badges, Iron Man
weeks and streaks, not toward any title. No prize and no bracket: losing earns nothing.

### Finishing Strong 🏁

New badge: *Win more games than you lose after you're out of the playoff race (at least 7
games).* The count starts when you're eliminated (the **e** mark) or knocked out, and runs
to the end of week 12; games with no result don't count. Losing the League Championship
leaves no games, so it can't be earned that season.

### Badges

2.0 adds 12 postseason badges across every tier, Finishing Strong among them. The
existing badges don't change. 2.1 adds two more postseason badges and the first 5 secret
badges. List and rules: [ACHIEVEMENTS.md](ACHIEVEMENTS.md#20-postseason).

### Rolling out 2.0

**Version:** v2.0.0-beta. "Beta" stays until the owner's first season wraps (converted
Season 1: playoffs end January 31, 2027, Review Week February 1–7); leaving beta is its
own release after that.

**Target: deploy Saturday night, December 19, 2026 (about 11 PM Central)**, before the
Monday that starts the next series. It goes live for everyone on the
same day, whenever their season started: no one waits on their sign-up date, and there's
no shared calendar (every league keeps its own).

- **A heads-up first:** a notice a week or two ahead saying when it lands and that playoffs
  start this season for anyone in week 6 or earlier.
- **Seasons convert where they stand**, between series (the week being played finishes as
  it is):
  - **weeks 1–6:** the season becomes a 2.0 season. Series already played stay exactly as
    they were (names included); the remaining regular weeks up to 9 are drawn under the
    new schedule; playoffs follow.
  - **weeks 7–12:** the season finishes under the 1.x rules, so no title race is cut
    short; the next season is 2.0.
  - **Review Week or Spring Training:** the next season is 2.0.
- **Day one for everyone:** the new badges, the Top Seeds and Best Records counters
  (renamed from conference and league titles) and the standings marks.
- The daily game doesn't change: runs, wins and Rally Caps work as before.
- **Test the conversion at every point:** weeks 1–12, Review Week and Spring Training.
  It's the riskiest part of 2.0, because it changes live seasons.
- **If it slips past December 20:** nothing breaks. The furthest-along player (in
  series 3 of Season 1 at planning time, so week 6 is Dec 14–20) finishes that season
  under 1.x and starts the next on 2.0; anyone still in week 6 or earlier converts.

### Saved for 2.1

- A playoff picture screen.
- Two more badges (Scoreboard Watching, Back-to-Back) and the secret badges.

## 9. Core screens (PWA)

**Wide screens** (1024 px and up: iPad landscape, computers): the tabs move to a side bar,
and Today, Series and Team split into two columns. Today puts the lineup on the left, in
the middle of the screen and in easy reach however the iPad is held, with the scoreboard
beside it; Series puts the week beside the game log; the right column stays in view and
centred on the screen. Team puts the team, record, division
and pace beside the stats and links. Phones and iPad portrait keep one column. A team
name is never shortened ("Cornland Co…"): it wraps instead.

**Scouting report** (Series, every screen size): the other team's season so far, read from
the standings: their record, place in their division and games back, and their division
and conference records. A line says where they play and which of your records the series
counts toward (division rival: division, conference and league; conference rival:
conference and league; other conference: league only).

1. **Today**: scoreboard (runs vs. threshold), lineup with one-tap check-offs,
   must-hit indicators. Shows both games on a doubleheader day.
2. **Series**: 7-game strip, series score, broadcast-style status chyron.
3. **Team**: the season at a glance (record, your division's five teams with W–L and
   games back, stats, pace and win goal, Rally Caps and Rainouts), then three buttons: **Management** (**Coaching** in basketball and hockey),
   **Team History** and **Settings** (name, sport, look, reminders, account). Management
   is its own page with **This Week** (the weekly lineup card; changes are for that day
   only), **Default Lineups** (weekday starters, which every new week copies when it
   opens) and **Injuries**. Saving a
   default lineup also updates that weekday on weeks already open, unless the week has
   started (a switch in the editor turns this off). Replaces the old Film Room and Season tabs.
4. **Add task** (a window, not a page): the raised **+** in the tab bar opens it from
   any screen. Add a task and optionally put it on one day this week (same rules as §4a)
   and, for a recurring task, on weekdays **every week** (its Default Lineups, plus those
   days on open weeks that haven't started). The full task list lives here too, for editing and retiring.
5. **Rally Cap sheet**: shown on a final, eligible L. Odds breakdown and roll.
6. **Review Week hub**: season review, awards, front-office changes for the next season.
7. **How it works**: a five-step guide (add tasks → plan the week → win the day → once the
   week starts, add but don't remove → win the week). It opens by itself on a device's
   first visit and stays behind the **?** button in the top bar. This Week and Default
   Lineups each say at the top what they change and link to the other.

**Weekly lineup card on wider screens** (tablets and desktop, 768px+): the week is a
board of seven equal-width, equal-height day columns in one row, sized to fit the window
below the header. A busy day scrolls inside its own column (a soft shadow shows there's
more), actions line up along the bottom, and the day being edited widens to fit the
editor. If the window is too narrow for seven readable columns, the board scrolls sideways
instead of squeezing them. Phones keep the stacked list.
### Reminders

Optional nudges, as notifications on each device a person turns them on for (and by email
if they choose). Each is skipped when there's nothing to say, and sent at most once:

- **Evening check-in** at a chosen time (default 8 p.m.), only while today's game isn't won:
  "2 more runs and 1 must-hit to win today."
- **Last call** from 10:30 p.m., only while a must-hit is open, naming it.
- **Rally Cap available** the morning after an appealable loss, while a Rally Cap is held.
- **Plan next week** Friday when the card opens, and Sunday evening if it's still unopened.

### History and career

Team → History: a career card (lifetime record, win %, series record, longest win streak,
Rally wins, run differential, best season) and every season so far. Each season lists its
series; a series opens the same view as the Series tab, with box scores.

### Sport themes

Cosmetic only: a theme changes words, colors and the scoreboard's look, never the rules.
It's saved on the account (so notifications and emails match) and can be switched at any
time, mid-season included. A new account picks its sport and Auto / light / dark on first
sign-in; both stay in Team → Settings.

| | Baseball | Basketball | Hockey |
|---|---|---|---|
| A task is worth | runs | buckets | shots |
| Scoreboard | R (runs) | PTS (points) | G (goals) |
| Required task | Must-hit | Must-make | Must-score |
| Added after the week starts | Pinch hitter | Sixth man | Extra skater |
| Lock | First pitch | Tip-off | Puck drop |
| Two games a day | Doubleheader | Back-to-back | Back-to-back |
| Comeback appeal | Rally Cap | Coach's challenge | Coach's challenge |
| Skip a day | Rainout | Postponement | Postponement |
| Task out a while | Injured List | Injury report | Injured reserve |
| Big win | Walk-off W | Buzzer beater | OT winner |
| Before the season | Spring Training | Preseason | Training camp |
| Today tab icon | Home plate | Basketball | Stick and puck |

**Basketball scores** (rules `displayScore`): each bucket is worth 100 ÷ the day's target
(rounded), so reaching the target lands near 100. The opponent sits 3–9 points short of
that (fixed per game), keeps level while a must-make is open, and wins by that margin when
you lose, so scores read like 101–94. Same winner as baseball every time; your score never
drops. Season and career point differential add up these converted margins. Planning
screens keep task values in buckets.

**Hockey scores:** the target is worth at most 4 goals (a target of 3 is 3 goals; a target
of 8 is 4, so every second shot scores). The opponent sits one goal short, so most games
end by a goal (4–3, 3–4). Shots on goal count every task done. Same winner every time;
your score never drops. A new account picks its
sport (once there's a choice) and Auto / light / dark on first sign-in.

## 10. Architecture notes

- **Shared rules package** (TypeScript, pure functions): game result, Rally Cap
  eligibility and odds, Rainout and doubleheader validation, season calendar math,
  series and season aggregation. The client uses it for instant feedback; the server is
  authoritative at finalization and for all rolls.
- **Midnight job**: finalizes games per user timezone at 00:00 local. It also opens and
  closes Rally Cap windows, rolls the season and offseason calendar, and refreshes
  monthly token and Rainout allowances.
- **Timezone changes**: games are keyed by local calendar date. If a user travels, the
  current game keeps the timezone it started in, and the new zone applies from the next
  game.
- **Offline**: check-offs queue on the device with timestamps. The server accepts those
  timestamped before 23:59:59 local time on the game's date.

## 11. Open questions

None right now. Plans for what's next are in [ROADMAP.md](ROADMAP.md).
