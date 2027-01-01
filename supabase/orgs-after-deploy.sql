-- Run once the version that separates orgs is live and working (after orgs.sql).
-- Takes away the 'moncafe' default, so a row saved without an org is refused instead of landing in Mon' Cafe.
alter table mc_connections alter column org drop default;
alter table mc_flows       alter column org drop default;
alter table mc_runs        alter column org drop default;
