-- First Read. Everything lives in its own schema, which the public data API does not expose.
create schema if not exists first_read;

-- Each visitor to the demo gets a private copy of the sample desk: a workspace.
create table if not exists first_read.workspaces (
  id          text primary key,
  created_at  timestamptz not null default now(),
  seen_at     timestamptz not null default now(),
  anchor_at   timestamptz not null default now(),
  live_runs   int not null default 0,
  ready       boolean not null default false
);

create table if not exists first_read.guides (
  ws          text not null references first_read.workspaces(id) on delete cascade,
  version     int not null,
  body        jsonb not null,
  note        text not null default '',
  author      text not null,
  created_at  timestamptz not null default now(),
  primary key (ws, version)
);

create table if not exists first_read.submissions (
  ws                 text not null references first_read.workspaces(id) on delete cascade,
  ref                int not null,
  sample             text,
  state              text not null,
  lane               text,
  owner              text,
  insured            text,
  broker             text not null,
  subject            text not null,
  start_date         text,
  insured_value      double precision,
  received_at        timestamptz not null,
  prepared_at        timestamptz,
  first_response_at  timestamptz,
  decided_at         timestamptz,
  file               jsonb,
  rev                int not null default 0,
  primary key (ws, ref)
);
create index if not exists submissions_desk on first_read.submissions (ws, state, received_at);

create table if not exists first_read.messages (
  ws          text not null,
  ref         int not null,
  id          text not null,
  direction   text not null check (direction in ('in', 'out')),
  kind        text not null,
  from_name   text not null,
  from_email  text not null,
  to_email    text not null,
  subject     text not null,
  body        text not null,
  at          timestamptz not null,
  by_person   text,
  primary key (ws, ref, id),
  foreign key (ws, ref) references first_read.submissions (ws, ref) on delete cascade
);

-- File contents, stored once per distinct file and named by their fingerprint.
create table if not exists first_read.blobs (
  sha256      text primary key,
  media_type  text not null,
  data        bytea not null
);

create table if not exists first_read.documents (
  ws          text not null,
  ref         int not null,
  id          text not null,
  message_id  text not null,
  name        text not null,
  media_type  text not null,
  kind        text not null default 'other',
  sha256      text not null,
  size        int not null,
  content     jsonb,
  reading     jsonb,
  added_at    timestamptz not null,
  primary key (ws, ref, id),
  foreign key (ws, ref) references first_read.submissions (ws, ref) on delete cascade
);

-- One run is one pass of the agents over a submission. Each step is saved as it finishes,
-- so a run that is interrupted carries on from its last finished step.
create table if not exists first_read.runs (
  ws             text not null,
  ref            int not null,
  id             text not null,
  trigger        text not null,
  state          text not null check (state in ('running', 'done', 'failed')),
  guide_version  int not null,
  started_at     timestamptz not null,
  beat_at        timestamptz not null,
  finished_at    timestamptz,
  error          text,
  primary key (ws, ref, id),
  foreign key (ws, ref) references first_read.submissions (ws, ref) on delete cascade
);

create table if not exists first_read.steps (
  ws           text not null,
  ref          int not null,
  run_id       text not null,
  key          text not null,
  seq          int not null,
  agent        text not null,
  title        text not null,
  state        text not null check (state in ('running', 'done', 'failed')),
  note         text not null default '',
  model        text,
  tokens_in    int not null default 0,
  tokens_out   int not null default 0,
  cost         double precision not null default 0,
  started_at   timestamptz not null,
  finished_at  timestamptz,
  output       jsonb,
  primary key (ws, ref, run_id, key),
  foreign key (ws, ref, run_id) references first_read.runs (ws, ref, id) on delete cascade
);

-- A decision keeps a frozen copy of everything the person had in front of them.
create table if not exists first_read.decisions (
  ws               text not null,
  ref              int not null,
  id               text not null,
  decision         text not null check (decision in ('quote', 'decline', 'refer')),
  by_person        text not null,
  level            int not null,
  reason           text not null check (length(trim(reason)) >= 10),
  against          boolean not null,
  against_reason   text,
  snapshot         jsonb not null,
  snapshot_sha256  text not null,
  at               timestamptz not null,
  primary key (ws, ref, id),
  foreign key (ws, ref) references first_read.submissions (ws, ref) on delete cascade
);

-- The record. Append only, and each entry is sealed to the one before it.
create table if not exists first_read.events (
  ws      text not null,
  ref     int not null,
  seq     int not null,
  at      timestamptz not null,
  actor   text not null,
  kind    text not null check (kind in ('person', 'agent', 'system', 'broker')),
  action  text not null,
  detail  jsonb not null,
  prev    text not null,
  hash    text not null,
  primary key (ws, ref, seq),
  foreign key (ws, ref) references first_read.submissions (ws, ref) on delete cascade
);

-- STAND-IN for the client's policy system: what First Read has sent across.
create table if not exists first_read.policy_records (
  ws          text not null,
  ref         int not null,
  id          text not null,
  fields      jsonb not null,
  status      text not null,
  created_by  text not null,
  created_at  timestamptz not null,
  updated_at  timestamptz not null,
  primary key (ws, ref),
  foreign key (ws, ref) references first_read.submissions (ws, ref) on delete cascade
);

-- Who has approved the agents for use, and who has stopped them. Append only. The latest line is what counts.
create table if not exists first_read.approvals (
  ws         text not null references first_read.workspaces(id) on delete cascade,
  n          int not null,
  release    int not null,
  action     text not null check (action in ('approved', 'stopped')),
  by_person  text not null,
  note       text not null check (length(trim(note)) >= 10),
  at         timestamptz not null,
  primary key (ws, n)
);

-- Scores from running the agents over the labelled samples.
create table if not exists first_read.evaluations (
  id       text primary key,
  at       timestamptz not null,
  results  jsonb not null
);

-- How many live runs all visitors have started today. Protects the model budget on a public link.
create table if not exists first_read.usage_days (
  day   text primary key,
  runs  int not null default 0
);

-- Nobody edits the record. This stops the owner of the tables too, not only the app.
create or replace function first_read.append_only() returns trigger language plpgsql set search_path = '' as $$
begin
  if current_setting('first_read.purging', true) = 'yes' then
    return old;
  end if;
  raise exception 'The record is append only: % on %.% is not allowed', tg_op, tg_table_schema, tg_table_name;
end $$;

drop trigger if exists events_append_only on first_read.events;
create trigger events_append_only before update or delete on first_read.events for each row execute function first_read.append_only();
drop trigger if exists decisions_append_only on first_read.decisions;
create trigger decisions_append_only before update or delete on first_read.decisions for each row execute function first_read.append_only();
drop trigger if exists approvals_append_only on first_read.approvals;
create trigger approvals_append_only before update or delete on first_read.approvals for each row execute function first_read.append_only();

-- The only way anything is ever removed: whole demo copies that nobody has opened for 21 days,
-- or one copy at its visitor's request. The sample desk itself cannot be removed this way.
create or replace function first_read.purge_workspaces(only_ws text default null) returns int
language plpgsql security definer set search_path = first_read, pg_temp as $$
declare n int;
begin
  perform set_config('first_read.purging', 'yes', true);
  delete from first_read.workspaces w
   where w.id not like 'template%'
     and case when only_ws is null then w.seen_at < now() - interval '21 days' else w.id = only_ws end;
  get diagnostics n = row_count;
  perform set_config('first_read.purging', '', true);
  return n;
end $$;
