create table household (
  id integer primary key,
  password_hash text not null,
  currency text not null,
  failed_logins integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  constraint household_singleton check (id = 1)
);

create table people (
  id uuid primary key,
  name text not null,
  sort_order integer not null,
  created_at timestamptz not null default now()
);

create table sessions (
  id uuid primary key,
  person_id uuid not null references people (id),
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table expenses (
  id uuid primary key,
  description text not null,
  amount_cents integer not null check (amount_cents > 0),
  paid_by uuid not null references people (id),
  category text not null,
  spent_on text not null,
  note text,
  created_by uuid not null references people (id),
  created_at timestamptz not null default now()
);

create table shares (
  expense_id uuid not null references expenses (id) on delete cascade,
  person_id uuid not null references people (id),
  share_cents integer not null check (share_cents >= 0),
  primary key (expense_id, person_id)
);

create table settlements (
  id uuid primary key,
  from_person uuid not null references people (id),
  to_person uuid not null references people (id),
  amount_cents integer not null check (amount_cents > 0),
  settled_on text not null,
  note text,
  created_by uuid not null references people (id),
  created_at timestamptz not null default now()
);

create index expenses_spent_on_idx on expenses (spent_on desc, created_at desc);
create index settlements_settled_on_idx on settlements (settled_on desc, created_at desc);
create index sessions_person_idx on sessions (person_id);
