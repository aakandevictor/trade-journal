alter table public.trades
  add column if not exists direction text,
  add column if not exists market_condition text,
  add column if not exists note text,
  add column if not exists created_at timestamptz not null default now();
