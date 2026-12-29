-- Earliest US release per TMDB release_dates type: 2 limited, 3 wide, 4 digital. NULL when TMDB lists none.
-- us_dates_checked_at is the last fetch; enrich:films owns the refresh rule.
ALTER TABLE public.ag_films
  ADD COLUMN us_limited_date date,
  ADD COLUMN us_wide_date date,
  ADD COLUMN us_digital_date date,
  ADD COLUMN us_dates_checked_at timestamptz;
