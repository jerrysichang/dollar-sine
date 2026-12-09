create table ledger_snapshots (
  id uuid primary key,
  person_id uuid not null references people (id),
  summary text not null,
  created_at timestamptz not null default now(),
  ledger jsonb not null
);

create index ledger_snapshots_created_idx on ledger_snapshots (created_at desc);
