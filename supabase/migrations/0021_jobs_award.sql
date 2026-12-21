-- Which award a preset job was prefilled from. Existing jobs stay on Fast Food (MA000003).
alter table public.jobs
  add column if not exists award text not null default 'MA000003'
  check (award in ('MA000003', 'MA000009', 'MA000119'));
