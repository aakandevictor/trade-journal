begin;

create table if not exists public.share_links (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{64}$'),
  period_type text not null check (period_type in ('month', 'quarter', 'all')),
  period_month text,
  period_year integer,
  period_quarter integer,
  include_results boolean not null default true,
  include_screenshots boolean not null default true,
  include_notes boolean not null default false,
  expires_at timestamptz,
  revoked boolean not null default false,
  created_at timestamptz not null default now(),
  constraint share_links_valid_period check (
    (period_type = 'month'
      and period_month is not null
      and period_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'
      and period_year is null
      and period_quarter is null)
    or
    (period_type = 'quarter'
      and period_month is null
      and period_year is not null
      and period_year between 1970 and 2100
      and period_quarter is not null
      and period_quarter between 1 and 4)
    or
    (period_type = 'all'
      and period_month is null
      and period_year is null
      and period_quarter is null)
  )
);

create index if not exists share_links_owner_created_idx
  on public.share_links (owner_id, created_at desc);

alter table public.share_links enable row level security;
revoke all on table public.share_links from anon, public;
grant select, insert, update on table public.share_links to authenticated;
grant all on table public.share_links to service_role;

drop policy if exists share_links_select_own on public.share_links;
create policy share_links_select_own
  on public.share_links for select to authenticated
  using ((select auth.uid()) = owner_id);

drop policy if exists share_links_insert_own on public.share_links;
create policy share_links_insert_own
  on public.share_links for insert to authenticated
  with check ((select auth.uid()) = owner_id);

drop policy if exists share_links_update_own on public.share_links;
create policy share_links_update_own
  on public.share_links for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

revoke all on table public.trades from anon, public;
grant select, insert, update, delete on table public.trades to authenticated;
grant select on table public.trades to service_role;

update storage.buckets
set public = false
where id = 'shots';

commit;
