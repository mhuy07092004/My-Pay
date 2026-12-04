-- Home cycle preference and payslip hour reconciliation per pay period.

alter table public.profiles
  add column if not exists year_start text not null default 'financial'
    check (year_start in ('calendar', 'financial'));

alter table public.pay_periods
  add column if not exists actual_minutes jsonb;

revoke update on table public.pay_periods from public, anon, authenticated;
grant update (actual_net_cents, actual_minutes) on table public.pay_periods to authenticated;

create or replace function public.save_day(p_date date, p_shifts jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_shift jsonb;
  v_part smallint := 0;
  v_job public.jobs%rowtype;
  v_in time;
  v_out time;
  v_break integer;
  v_ot integer;
  v_span integer;
  v_note text;
  v_period uuid;
  v_old uuid[];
  v_deleted uuid[];
  v_affected uuid[];
begin
  if uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_shifts is null or jsonb_typeof(p_shifts) <> 'array' or jsonb_array_length(p_shifts) > 2 then
    raise exception 'invalid_shifts' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct period_id), '{}') into v_old
  from public.shifts
  where user_id = uid and work_date = p_date;

  delete from public.shifts
  where user_id = uid and work_date = p_date;

  for v_shift in select value from jsonb_array_elements(p_shifts)
  loop
    v_part := v_part + 1;
    begin
      v_in := (v_shift ->> 'checkIn')::time;
      v_out := (v_shift ->> 'checkOut')::time;
    exception when others then
      raise exception 'invalid_time' using errcode = '22023';
    end;
    if v_in = v_out then
      raise exception 'zero_length_shift' using errcode = '22023';
    end if;

    v_span := (extract(epoch from (v_out - v_in)) / 60)::integer;
    if v_span <= 0 then
      v_span := v_span + 1440;
    end if;
    v_break := coalesce((v_shift ->> 'breakMinutes')::integer, 0);
    v_ot := coalesce((v_shift ->> 'overtimeMinutes')::integer, 0);
    if v_break < 0 or v_break >= v_span or v_ot < 0 or v_ot > 1440 then
      raise exception 'invalid_break' using errcode = '22023';
    end if;

    v_note := v_shift ->> 'note';
    if v_note is not null and char_length(v_note) > 200 then
      raise exception 'invalid_note' using errcode = '22023';
    end if;

    begin
      select * into v_job
        from public.jobs
        where id = (v_shift ->> 'jobId')::uuid and user_id = uid;
    exception when invalid_text_representation then
      raise exception 'job_not_found' using errcode = 'P0002';
    end;
    if not found then
      raise exception 'job_not_found' using errcode = 'P0002';
    end if;

    v_period := private.period_for(uid, v_job.id, p_date);

    insert into public.shifts (
      user_id, period_id, work_date, part, check_in, check_out, break_minutes,
      job_id, public_holiday, overtime_minutes, rate_snapshot, note
    ) values (
      uid,
      v_period,
      p_date,
      v_part,
      v_in,
      v_out,
      v_break,
      v_job.id,
      coalesce((v_shift ->> 'publicHoliday')::boolean, false),
      v_ot,
      jsonb_build_object(
        'weekday', v_job.weekday_cents,
        'night1', v_job.night1_cents,
        'night2', v_job.night2_cents,
        'saturday', v_job.saturday_cents,
        'sunday', v_job.sunday_cents,
        'publicHoliday', v_job.public_holiday_cents,
        'otFirst2', v_job.ot_first2_cents,
        'otAfter2', v_job.ot_after2_cents,
        'otSunday', v_job.ot_sunday_cents,
        'otPublicHoliday', v_job.ot_public_holiday_cents,
        'overtimeEnabled', v_job.overtime_enabled
      ),
      nullif(v_note, '')
    );
  end loop;

  delete from public.pay_periods p
  where p.user_id = uid
    and p.actual_net_cents is null
    and p.actual_minutes is null
    and not exists (select 1 from public.shifts s where s.period_id = p.id);

  select coalesce(array_agg(id), '{}') into v_deleted
  from unnest(v_old) as id
  where not exists (select 1 from public.pay_periods p where p.id = id);

  select coalesce(array_agg(distinct period_id), '{}') into v_affected
  from public.shifts
  where user_id = uid and work_date = p_date;

  select coalesce(array_agg(distinct id), '{}') into v_affected
  from (
    select unnest(v_affected) as id
    union
    select unnest(v_old) as id
  ) x
  where exists (select 1 from public.pay_periods p where p.id = x.id);

  return jsonb_build_object('affected', to_jsonb(v_affected), 'deleted', to_jsonb(v_deleted));
end;
$$;

create or replace function public.set_job_schedule(
  p_job_id uuid,
  p_cycle text,
  p_start date,
  p_pay_date date
)
returns void
language plpgsql
security definer
set search_path = pg_temp, public
as $$
declare
  uid uuid := (select auth.uid());
  v_span integer;
  v_offset integer;
  v_shift record;
  v_k integer;
  v_period_start date;
  v_period_end date;
  v_period uuid;
  v_actual integer;
  v_actual_minutes jsonb;
begin
  if uid is null then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_cycle not in ('weekly', 'fortnightly') then
    raise exception 'invalid_schedule' using errcode = '22023';
  end if;
  v_span := case when p_cycle = 'weekly' then 7 else 14 end;
  v_offset := p_pay_date - (p_start + v_span - 1);
  if v_offset < 0 or v_offset > 14 then
    raise exception 'invalid_schedule' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.jobs where id = p_job_id and user_id = uid and archived_at is null
  ) then
    raise exception 'job_not_found' using errcode = 'P0002';
  end if;

  update public.jobs
  set pay_cycle = p_cycle, schedule_start = p_start, schedule_pay_date = p_pay_date
  where id = p_job_id and user_id = uid;

  create temp table if not exists _schedule_shifts on commit drop as
  select
    s.work_date, s.part, s.check_in, s.check_out, s.break_minutes, s.job_id,
    s.public_holiday, s.overtime_minutes, s.rate_snapshot, s.note, s.user_id
  from public.shifts s
  where false;

  truncate _schedule_shifts;
  insert into _schedule_shifts
  select
    s.work_date, s.part, s.check_in, s.check_out, s.break_minutes, s.job_id,
    s.public_holiday, s.overtime_minutes, s.rate_snapshot, s.note, s.user_id
  from public.shifts s
  where s.job_id = p_job_id and s.user_id = uid;

  create temp table if not exists _schedule_actuals on commit drop as
  select p.start_date, p.end_date, p.actual_net_cents, p.actual_minutes
  from public.pay_periods p
  where false;

  truncate _schedule_actuals;
  insert into _schedule_actuals
  select p.start_date, p.end_date, p.actual_net_cents, p.actual_minutes
  from public.pay_periods p
  where p.job_id = p_job_id and p.user_id = uid
    and (p.actual_net_cents is not null or p.actual_minutes is not null);

  delete from public.shifts where job_id = p_job_id and user_id = uid;
  delete from public.pay_periods where job_id = p_job_id and user_id = uid;

  for v_shift in select * from _schedule_shifts order by work_date, part
  loop
    v_k := floor((v_shift.work_date - p_start)::numeric / v_span)::integer;
    v_period_start := p_start + v_k * v_span;
    v_period_end := v_period_start + v_span - 1;

    select id into v_period
    from public.pay_periods
    where job_id = p_job_id and v_shift.work_date between start_date and end_date;

    if v_period is null then
      select a.actual_net_cents, a.actual_minutes into v_actual, v_actual_minutes
      from _schedule_actuals a
      where a.start_date = v_period_start and a.end_date = v_period_end
      limit 1;

      insert into public.pay_periods (
        user_id, job_id, start_date, end_date, pay_cycle, payment_date, actual_net_cents, actual_minutes
      ) values (
        uid, p_job_id, v_period_start, v_period_end, p_cycle,
        v_period_end + v_offset, v_actual, v_actual_minutes
      )
      returning id into v_period;
    end if;

    insert into public.shifts (
      user_id, period_id, work_date, part, check_in, check_out, break_minutes,
      job_id, public_holiday, overtime_minutes, rate_snapshot, note
    ) values (
      uid, v_period, v_shift.work_date, v_shift.part, v_shift.check_in, v_shift.check_out,
      v_shift.break_minutes, p_job_id, v_shift.public_holiday, v_shift.overtime_minutes,
      v_shift.rate_snapshot, v_shift.note
    );
  end loop;
end;
$$;