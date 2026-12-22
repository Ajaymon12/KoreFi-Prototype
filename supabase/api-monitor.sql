-- The API monitor's history (Dashboard → API monitor): how often each outside service was called, how fast, and what failed.
-- Run once in Supabase → SQL Editor. It only adds this table. Only the server touches it, with the service-role key;
-- RLS is on with no policies, so the public anon key can read nothing.

create table if not exists mc_api_calls (
  id    uuid primary key,          -- one row per running server per hour; that server replaces it as it counts
  hour  timestamptz not null,
  data  jsonb not null             -- { hour, from, ops: { "service|use": { n, failed, ms, max, okAt, failAt } }, failures: [...] }
);

create index if not exists mc_api_calls_hour_idx on mc_api_calls (hour desc);

alter table mc_api_calls enable row level security;
