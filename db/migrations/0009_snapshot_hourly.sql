CREATE TABLE snapshot_hourly (
  mint text NOT NULL,
  hour timestamptz NOT NULL,
  session text NOT NULL,
  rwa_id text NOT NULL,
  first_at timestamptz NOT NULL,
  last_at timestamptz NOT NULL,
  last_multiplier double precision,
  last_reference_price double precision,
  gap_n integer NOT NULL,
  gap_sum double precision NOT NULL,
  gap_last_at timestamptz,
  PRIMARY KEY (mint, hour, session)
);

CREATE INDEX snapshot_hourly_rwa_hour_idx ON snapshot_hourly (rwa_id, hour);
CREATE INDEX snapshot_hourly_hour_idx ON snapshot_hourly (hour);
