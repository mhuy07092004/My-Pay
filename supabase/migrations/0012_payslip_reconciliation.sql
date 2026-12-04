-- NULL means not entered; zero is a valid payslip amount.
alter table public.pay_periods
  add column actual_gross_cents integer check (actual_gross_cents >= 0),
  add column actual_payg_cents integer check (actual_payg_cents >= 0);

grant update (actual_gross_cents, actual_payg_cents) on public.pay_periods to authenticated;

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
    and p.actual_gross_cents is null
    and p.actual_payg_cents is null
    and not exists (select 1 from public.shifts s where s.period_id = p.id);

  select coalesce(array_agg(old.id), '{}') into v_deleted
  from unnest(v_old) as old(id)
  where not exists (select 1 from public.pay_periods p where p.id = old.id);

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
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  v_span integer;
  v_offset integer;
  v_shifts refcursor;
  v_shift public.shifts%rowtype;
  v_period uuid;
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

  -- The open cursor keeps the original shift snapshot while periods are rebuilt.
  open v_shifts for
    select * from public.shifts
    where job_id = p_job_id and user_id = uid
    order by work_date, part;
  delete from public.shifts where job_id = p_job_id and user_id = uid;

  -- Restore entered payslips independently of shifts. An exact match needs both
  -- the new cycle length and a start on its grid (including before the anchor).
  with old as (
    delete from public.pay_periods where job_id = p_job_id and user_id = uid
    returning start_date, end_date, actual_net_cents, actual_minutes, actual_gross_cents, actual_payg_cents
  )
  insert into public.pay_periods (
    user_id, job_id, start_date, end_date, pay_cycle, payment_date,
    actual_net_cents, actual_minutes, actual_gross_cents, actual_payg_cents
  )
  select uid, p_job_id, start_date, end_date, p_cycle, end_date + v_offset,
    actual_net_cents, actual_minutes, actual_gross_cents, actual_payg_cents
  from old
  where end_date - start_date = v_span - 1 and (start_date - p_start) % v_span = 0
    and (actual_net_cents is not null or actual_minutes is not null
         or actual_gross_cents is not null or actual_payg_cents is not null);

  loop
    fetch v_shifts into v_shift;
    exit when not found;
    v_period := private.period_for(uid, p_job_id, v_shift.work_date);
    insert into public.shifts (
      user_id, period_id, work_date, part, check_in, check_out, break_minutes,
      job_id, public_holiday, overtime_minutes, rate_snapshot, note
    ) values (
      uid, v_period, v_shift.work_date, v_shift.part, v_shift.check_in, v_shift.check_out,
      v_shift.break_minutes, p_job_id, v_shift.public_holiday, v_shift.overtime_minutes,
      v_shift.rate_snapshot, v_shift.note
    );
  end loop;
  close v_shifts;
end;
$$;
