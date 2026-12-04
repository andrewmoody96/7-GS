-- Days left out of reach by a lineup change before the week's first pitch: retiring or
-- deleting a task took it out of days already planned, and lowering a task's runs lowered
-- them there, but runs to win stayed where it was. For unfinished games, cap runs to win at
-- what the lineup can score (IL-held spots count: those tasks come back), so doing every
-- task wins again. Days with a substitution are left alone: a sub that scores less is the
-- player's choice, and runs to win stays the same by design.
UPDATE "games" AS g
SET "threshold" = l.runs
FROM (
  SELECT "game_id", SUM("points")::integer AS runs
  FROM (
    SELECT "game_id", "points" FROM "lineup_entries" WHERE "role" = 'lineup'
    UNION ALL
    SELECT "game_id", "points" FROM "il_holds" WHERE "role" = 'lineup'
  ) AS spots
  GROUP BY "game_id"
) AS l
WHERE l."game_id" = g."id"
  AND g."status" <> 'final'
  AND l.runs > 0
  AND g."threshold" > l.runs
  AND NOT EXISTS (SELECT 1 FROM "lineup_entries" s WHERE s."game_id" = g."id" AND s."role" = 'subbed_out');
