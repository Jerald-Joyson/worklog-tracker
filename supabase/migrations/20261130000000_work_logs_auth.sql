create table if not exists public.work_logs (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  work_date date not null,
  start_time time without time zone,
  duration_minutes integer not null check (duration_minutes > 0),
  task_title text not null check (length(btrim(task_title)) > 0),
  description text not null check (length(btrim(description)) > 0),
  category text not null check (length(btrim(category)) > 0),
  project_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists work_logs_user_work_date_idx
  on public.work_logs (user_id, work_date);
create index if not exists work_logs_user_created_at_idx
  on public.work_logs (user_id, created_at);

create or replace function public.set_work_logs_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists work_logs_set_updated_at on public.work_logs;
create trigger work_logs_set_updated_at
before update on public.work_logs
for each row execute function public.set_work_logs_updated_at();

alter table public.work_logs enable row level security;

drop policy if exists "Users can read their own work logs" on public.work_logs;
create policy "Users can read their own work logs"
  on public.work_logs for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can create their own work logs" on public.work_logs;
create policy "Users can create their own work logs"
  on public.work_logs for insert to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update their own work logs" on public.work_logs;
create policy "Users can update their own work logs"
  on public.work_logs for update to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own work logs" on public.work_logs;
create policy "Users can delete their own work logs"
  on public.work_logs for delete to authenticated
  using (auth.uid() = user_id);

grant select, insert, update, delete on public.work_logs to authenticated;

create or replace function public.replace_work_logs(records jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null then
    raise exception 'Authentication is required to replace work logs.';
  end if;
  if records is null or jsonb_typeof(records) <> 'array' then
    raise exception 'Work-log replacement data must be a JSON array.';
  end if;

  delete from public.work_logs where user_id = current_user_id;

  insert into public.work_logs (
    id, user_id, work_date, start_time, duration_minutes, task_title,
    description, category, project_name, created_at, updated_at
  )
  select
    (item ->> 'id')::uuid,
    current_user_id,
    (item ->> 'workDate')::date,
    nullif(item ->> 'startTime', '')::time,
    (item ->> 'durationMinutes')::integer,
    item ->> 'taskTitle',
    item ->> 'description',
    item ->> 'category',
    nullif(item ->> 'projectName', ''),
    (item ->> 'createdAt')::timestamptz,
    (item ->> 'updatedAt')::timestamptz
  from jsonb_array_elements(records) as entries(item);
end;
$$;

revoke all on function public.replace_work_logs(jsonb) from public, anon;
grant execute on function public.replace_work_logs(jsonb) to authenticated;
