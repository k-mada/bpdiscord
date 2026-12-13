-- A film can earn one metric more than once (two nominees in the same category),
-- so (film_slug, metric_id) is no longer unique. The index stays for film lookups.
ALTER TABLE "public"."MFLScoringTally"
    DROP CONSTRAINT "mfl_scoring_tally_film_metric_key";

CREATE INDEX "idx_mfl_scoring_tally_film_metric"
    ON "public"."MFLScoringTally" USING "btree" ("film_slug", "metric_id");
