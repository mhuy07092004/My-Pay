-- Installment debts for the Debt tab. Money in integer cents.

create table public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  total_cents integer not null check (total_cents > 0 and total_cents <= 100_000_000),
  installments integer not null check (installments between 1 and 240),
  remaining integer not null check (remaining between 1 and 240),
  due_interval text not null check (due_interval in ('weekly', 'fortnightly', 'monthly')),
  next_due_date date not null,
  created_at timestamptz not null default now(),
  constraint debts_remaining_lte_installments check (remaining <= installments)
);

create index debts_user_created_idx on public.debts (user_id, created_at desc);

alter table public.debts enable row level security;

create policy debts_own on public.debts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);