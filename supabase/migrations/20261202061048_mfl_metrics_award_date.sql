-- award_date lets MFL totals be cut off at a date. Box-office metrics have no
-- single announcement date, so they set is_event_dated = false and opt out.
ALTER TABLE "public"."MFLScoringMetrics"
    ADD COLUMN "award_date" date,
    ADD COLUMN "is_event_dated" boolean NOT NULL DEFAULT true;

-- NOT VALID: existing rows have no date yet and get one in a Studio backfill.
ALTER TABLE "public"."MFLScoringMetrics"
    ADD CONSTRAINT "mfl_metrics_dated_requires_award_date"
    CHECK ("is_event_dated" = false OR "award_date" IS NOT NULL) NOT VALID;
