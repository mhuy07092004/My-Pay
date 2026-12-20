-- Debt section tags (denormalised on debts) and primary income job.

alter table public.debts
  add column section_name text check (section_name is null or char_length(section_name) between 1 and 40),
  add column section_color text check (
    section_color is null or section_color ~ '^#[0-9A-Fa-f]{6}$'
  );

alter table public.jobs
  add column is_primary boolean not null default false;

create unique index jobs_one_primary_per_user_idx
  on public.jobs (user_id)
  where is_primary and archived_at is null;

create or replace function public.set_primary_job(p_job_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  update public.jobs
    set is_primary = false
    where user_id = uid and is_primary = true;

  update public.jobs
    set is_primary = true
    where id = p_job_id and user_id = uid and archived_at is null;
  if not found then
    raise exception 'job_not_found' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function public.set_primary_job(uuid) from public, anon;
grant execute on function public.set_primary_job(uuid) to authenticated;

-- One primary job per user who has active jobs.
with ranked as (
  select
    id,
    row_number() over (partition by user_id order by created_at) as rn
  from public.jobs
  where archived_at is null
)
update public.jobs j
set is_primary = true
from ranked r
where j.id = r.id and r.rn = 1;