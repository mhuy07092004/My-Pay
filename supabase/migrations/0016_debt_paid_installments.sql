alter table public.debts
  add column paid_installments integer[] not null default '{}';