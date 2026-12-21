-- One default rent row per user; clean duplicate "Rent" debts; seed on signup.

-- Promote a non-rent row named Rent when the user has no kind=rent yet.
update public.debts d
set
  kind = 'rent',
  name = 'Rent',
  total_cents = null,
  installments = null,
  remaining = null,
  amount_cents = coalesce(d.amount_cents, 0)
from (
  select distinct on (user_id) id
  from public.debts
  where kind <> 'rent' and lower(trim(name)) = 'rent'
    and not exists (
      select 1 from public.debts r where r.user_id = debts.user_id and r.kind = 'rent'
    )
  order by user_id, created_at desc
) pick
where d.id = pick.id;

delete from public.debts
where kind <> 'rent' and lower(trim(name)) = 'rent';

insert into public.debts (
  user_id,
  name,
  kind,
  amount_cents,
  every,
  unit,
  due_interval,
  next_due_date,
  paid_installments
)
select
  u.id,
  'Rent',
  'rent',
  0,
  1,
  'week',
  'weekly',
  current_date,
  '{}'::integer[]
from auth.users u
where not exists (
  select 1 from public.debts d where d.user_id = u.id and d.kind = 'rent'
);

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, first_name, last_name)
  values (
    new.id,
    coalesce(left(new.raw_user_meta_data ->> 'first_name', 60), ''),
    coalesce(left(new.raw_user_meta_data ->> 'last_name', 60), '')
  );
  insert into public.tax_profiles (user_id) values (new.id);
  insert into public.debts (
    user_id,
    name,
    kind,
    amount_cents,
    every,
    unit,
    due_interval,
    next_due_date,
    paid_installments
  )
  values (
    new.id,
    'Rent',
    'rent',
    0,
    1,
    'week',
    'weekly',
    current_date,
    '{}'::integer[]
  );
  return new;
end;
$$;