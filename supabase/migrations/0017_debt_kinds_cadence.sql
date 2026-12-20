-- Debt kinds (installment, ongoing, rent), cadence columns, nullable totals for ongoing.

alter table public.debts
  add column kind text not null default 'installment'
    check (kind in ('installment', 'ongoing', 'rent')),
  add column amount_cents integer,
  add column every integer,
  add column unit text check (unit is null or unit in ('day', 'week', 'month', 'year'));

update public.debts
set
  every = case due_interval
    when 'weekly' then 1
    when 'fortnightly' then 2
    when 'monthly' then 1
  end,
  unit = case due_interval
    when 'weekly' then 'week'
    when 'fortnightly' then 'week'
    when 'monthly' then 'month'
  end,
  amount_cents = case
    when installments > 0 then total_cents / installments
    else total_cents
  end
where every is null;

alter table public.debts
  alter column every set not null,
  alter column unit set not null;

alter table public.debts
  add constraint debts_every_range check (every between 1 and 365),
  add constraint debts_kind_shape check (
    (kind = 'installment' and total_cents is not null and installments is not null and remaining is not null)
    or (kind in ('ongoing', 'rent') and amount_cents is not null and amount_cents >= 0
        and total_cents is null and installments is null and remaining is null)
  ),
  add constraint debts_rent_amount check (kind <> 'rent' or amount_cents >= 0);

create unique index debts_one_rent_per_user_idx
  on public.debts (user_id)
  where kind = 'rent';

alter table public.debts
  drop constraint if exists debts_remaining_lte_installments;

alter table public.debts
  add constraint debts_remaining_lte_installments check (
    remaining is null or installments is null or remaining <= installments
  );

alter table public.debts
  alter column total_cents drop not null,
  alter column installments drop not null,
  alter column remaining drop not null;

alter table public.debts
  drop constraint if exists debts_total_cents_check;

alter table public.debts
  add constraint debts_total_cents_check check (
    total_cents is null or (total_cents > 0 and total_cents <= 100_000_000)
  );

alter table public.debts
  alter column due_interval drop not null;