-- Mon' Cafe automations: an Activepieces-style flow engine for one org.
-- Run once in Supabase → SQL Editor. Only the server touches these tables, using the service-role key,
-- which bypasses row-level security. RLS is on with no policies, so the public anon key can read nothing.

create table if not exists mc_connections (
  id          uuid primary key default gen_random_uuid(),
  org         text not null default 'moncafe',
  piece       text not null,                 -- 'telegram-bot'
  name        text not null,                 -- shown in the UI, e.g. '@MonCafeBot'
  secret      text not null,                 -- the bot token; never sent to the browser
  meta        jsonb not null default '{}',   -- { botId, username, defaultChatId, defaultChatTitle, updateOffset }
  created_at  timestamptz not null default now()
);

create table if not exists mc_flows (
  id          uuid primary key default gen_random_uuid(),
  org         text not null default 'moncafe',
  name        text not null,
  enabled     boolean not null default false,
  definition  jsonb not null,                -- { trigger: { name, type, settings, nextAction: … } } as in Activepieces
  state       jsonb not null default '{}',   -- engine bookkeeping, e.g. { lastScheduledAt }
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists mc_runs (
  id          uuid primary key default gen_random_uuid(),
  flow_id     uuid not null references mc_flows(id) on delete cascade,
  status      text not null,                 -- running | succeeded | failed
  trigger     text not null,                 -- manual | schedule | telegram
  steps       jsonb not null default '[]',   -- [{ name, title, status, input, output, error, ms }]
  error       text,
  started_at  timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists mc_runs_flow_idx on mc_runs (flow_id, started_at desc);

alter table mc_connections enable row level security;
alter table mc_flows       enable row level security;
alter table mc_runs        enable row level security;
