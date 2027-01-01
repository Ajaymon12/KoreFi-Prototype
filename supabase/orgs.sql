-- Separates each restaurant's (org's) data. Run once in Supabase → SQL Editor, after moncafe.sql and BEFORE deploying
-- the code that needs it. Safe to run twice, and the version of KoreFi that's live now keeps working after it.
-- Nothing is deleted: everything already there belongs to Mon' Cafe ('moncafe') and stays so.

begin;

create table if not exists mc_orgs (
  id          text primary key check (id ~ '^[a-z0-9-]{2,60}$'),
  name        text not null,
  active      boolean not null default true,   -- off: nobody in it can sign in, and none of its agents run
  created_at  timestamptz not null default now()
);
alter table mc_orgs enable row level security;  -- no policies: only the server reads it, like the other tables

insert into mc_orgs (id, name) values ('moncafe', 'Mon'' Cafe') on conflict (id) do nothing;

-- Runs say whose they are. Existing ones take it from their agent.
alter table mc_runs add column if not exists org text;
update mc_runs r set org = f.org from mc_flows f where f.id = r.flow_id and r.org is null;
alter table mc_runs alter column org set default 'moncafe';   -- for the live version, until orgs-after-deploy.sql
alter table mc_runs alter column org set not null;

-- Every row belongs to a real org, and a run to the same org as its agent.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'mc_connections_org_fk') then
    alter table mc_connections add constraint mc_connections_org_fk foreign key (org) references mc_orgs(id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'mc_flows_org_fk') then
    alter table mc_flows add constraint mc_flows_org_fk foreign key (org) references mc_orgs(id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'mc_flows_id_org_key') then
    alter table mc_flows add constraint mc_flows_id_org_key unique (id, org);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'mc_runs_flow_org_fk') then
    alter table mc_runs add constraint mc_runs_flow_org_fk foreign key (flow_id, org) references mc_flows(id, org) on delete cascade;
  end if;
end $$;

-- One email, one org: it's how KoreFi knows where someone signing in belongs.
create unique index if not exists mc_people_email_idx on mc_connections (lower(name)) where piece = 'workspace-person';

create index if not exists mc_connections_org_idx on mc_connections (org, piece);
create index if not exists mc_flows_org_idx on mc_flows (org);
create index if not exists mc_runs_org_idx on mc_runs (org, status, started_at desc);

commit;

-- If it stops at mc_people_email_idx, someone was added twice. Nothing has changed; find them with:
--   select name, count(*) from mc_connections where piece = 'workspace-person' group by name having count(*) > 1;
