-- Custom time-of-day rate bands per job.

alter table public.jobs
  add column base_cents integer check (base_cents is null or base_cents >= 0),
  add column rate_bands jsonb not null default '[]'::jsonb;

update public.jobs
set
  base_cents = weekday_cents,
  rate_bands = jsonb_build_array(
    jsonb_build_object(
      'id', 'night1',
      'name', '22:00–00:00',
      'days', jsonb_build_array(1, 2, 3, 4, 5),
      'startMinute', 1320,
      'endMinute', 1440,
      'rateCents', night1_cents
    ),
    jsonb_build_object(
      'id', 'night2',
      'name', '00:00–06:00',
      'days', jsonb_build_array(1, 2, 3, 4, 5),
      'startMinute', 0,
      'endMinute', 360,
      'rateCents', night2_cents
    ),
    jsonb_build_object(
      'id', 'saturday',
      'name', 'Saturday',
      'days', jsonb_build_array(6),
      'startMinute', 0,
      'endMinute', 1440,
      'rateCents', saturday_cents
    ),
    jsonb_build_object(
      'id', 'sunday',
      'name', 'Sunday',
      'days', jsonb_build_array(0),
      'startMinute', 0,
      'endMinute', 1440,
      'rateCents', sunday_cents
    )
  )
where jsonb_array_length(rate_bands) = 0;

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
        'overtimeEnabled', v_job.overtime_enabled,
        'baseCents', coalesce(v_job.base_cents, v_job.weekday_cents),
        'bands', v_job.rate_bands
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