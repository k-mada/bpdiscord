-- MFL weekly/current toggle: metrics carry the date the award was announced
-- (nominations, wins, ceremonies). The /mfl leaderboard and roster views filter
-- by this date to reproduce Vulture's weekly refresh view, while "current" sums
-- everything. is_event_dated gates the rule so box-office metrics, which have
-- no single announcement date, opt out and always count in both totals.

ALTER TABLE "public"."MFLScoringMetrics"
    ADD COLUMN "award_date" date,
    ADD COLUMN "is_event_dated" boolean NOT NULL DEFAULT true;

-- NOT VALID so the migration lands on existing rows (all have award_date NULL
-- at the moment). New writes must comply; existing non-box-office rows get
-- their award_date backfilled in Studio before the next admin edit, and
-- box-office rows get is_event_dated flipped to false in the same pass.
ALTER TABLE "public"."MFLScoringMetrics"
    ADD CONSTRAINT "mfl_metrics_dated_requires_award_date"
    CHECK ("is_event_dated" = false OR "award_date" IS NOT NULL) NOT VALID;
