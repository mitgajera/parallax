ALTER TABLE snapshots
  ADD COLUMN reference_open double precision,
  ADD COLUMN reference_previous_close double precision;
