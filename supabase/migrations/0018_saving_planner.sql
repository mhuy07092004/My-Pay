-- Adaptive saving planner state (distinct from wish-list savings table).

create table public.saving_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  spend_ema_cents integer not null default 0 check (spend_ema_cents >= 0),
  checkins integer not null default 0 check (checkins >= 0),
  updated_at timestamptz not null default now()
);

create table public.saving_plans (
  user_id uuid not null references auth.users (id) on delete cascade,
  payday date not null,
  mode text not null check (
    mode in ('t10', 't15', 't20', 'warm1', 'warm2', 'warm3', 'custom')
  ),
  custom_cents integer check (custom_cents is null or (custom_cents >= 0 and custom_cents <= 100_000_000)),
  leftover_cents integer,
  checkin_on date,
  net_cents integer not null default 0,
  fixed_cents integer not null default 0,
  saving_cents integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, payday),
  constraint saving_plans_custom_when_needed check (
    mode <> 'custom' or custom_cents is not null
  )
);

create index saving_plans_user_payday_desc_idx
  on public.saving_plans (user_id, payday desc);

alter table public.saving_state enable row level security;
alter table public.saving_plans enable row level security;

create policy saving_state_own on public.saving_state for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy saving_plans_own on public.saving_plans for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create or replace function public.submit_saving_checkin(
  p_payday date,
  p_mode text,
  p_custom_cents integer,
  p_leftover_cents integer,
  p_checkin_on date,
  p_net_cents integer,
  p_fixed_cents integer,
  p_saving_cents integer,
  p_spend_ema_cents integer,
  p_checkins integer
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  insert into public.saving_state (user_id, spend_ema_cents, checkins, updated_at)
  values (uid, greatest(0, p_spend_ema_cents), greatest(0, p_checkins), now())
  on conflict (user_id) do update
    set spend_ema_cents = greatest(0, p_spend_ema_cents),
        checkins = greatest(0, p_checkins),
        updated_at = now();

  insert into public.saving_plans (
    user_id,
    payday,
    mode,
    custom_cents,
    leftover_cents,
    checkin_on,
    net_cents,
    fixed_cents,
    saving_cents,
    updated_at
  )
  values (
    uid,
    p_payday,
    p_mode,
    p_custom_cents,
    p_leftover_cents,
    p_checkin_on,
    p_net_cents,
    p_fixed_cents,
    p_saving_cents,
    now()
  )
  on conflict (user_id, payday) do update
    set mode = excluded.mode,
        custom_cents = excluded.custom_cents,
        leftover_cents = excluded.leftover_cents,
        checkin_on = excluded.checkin_on,
        net_cents = excluded.net_cents,
        fixed_cents = excluded.fixed_cents,
        saving_cents = excluded.saving_cents,
        updated_at = now();
end;
$$;

revoke all on function public.submit_saving_checkin(
  date, text, integer, integer, date, integer, integer, integer, integer, integer
) from public, anon;
grant execute on function public.submit_saving_checkin(
  date, text, integer, integer, date, integer, integer, integer, integer, integer
) to authenticated;