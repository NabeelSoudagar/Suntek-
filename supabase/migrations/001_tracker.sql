begin;

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed')),
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (owner_id, id)
);

create table public.time_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid(),
  task_id uuid not null,
  started_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  foreign key (owner_id, task_id) references public.tasks(owner_id, id) on delete cascade,
  check (ended_at >= started_at)
);

create unique index one_running_timer_per_user on public.time_logs (owner_id) where ended_at is null;
create index task_owner_created on public.tasks (owner_id, created_at desc);
create index log_owner_started on public.time_logs (owner_id, started_at desc);
create index log_task on public.time_logs (owner_id, task_id);

alter table public.tasks enable row level security;
alter table public.time_logs enable row level security;
revoke all on public.tasks, public.time_logs from anon, authenticated;
grant select, delete on public.tasks, public.time_logs to authenticated;
grant insert (owner_id, title, description, status), update (title, description, status)
  on public.tasks to authenticated;
grant insert (owner_id, task_id, started_at, ended_at), update (started_at, ended_at)
  on public.time_logs to authenticated;

create policy own_tasks on public.tasks for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy own_logs on public.time_logs for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create function public.set_completion_time() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status <> 'completed' then
    new.completed_at := null;
  elsif tg_op = 'INSERT' then
    new.completed_at := clock_timestamp();
  elsif old.status <> 'completed' then
    new.completed_at := clock_timestamp();
  end if;
  return new;
end;
$$;

create trigger task_completion before insert or update on public.tasks
  for each row execute function public.set_completion_time();

create function public.manage_log() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.ended_at is null then
    new.started_at := clock_timestamp();
    update public.tasks set status = 'in_progress'
      where owner_id = new.owner_id and id = new.task_id and status = 'pending';
  elsif tg_op = 'UPDATE' then
    if old.ended_at is null then
      if new.ended_at is null then
        raise exception 'Close the running log first' using errcode = '23514';
      end if;
      new.started_at := old.started_at;
      new.ended_at := clock_timestamp();
    elsif new.ended_at is null then
      raise exception 'A finished log cannot be restarted' using errcode = '23514';
    end if;
  end if;
  if new.ended_at > clock_timestamp() then
    raise exception 'A finished log cannot end in the future' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger track_log before insert or update on public.time_logs
  for each row execute function public.manage_log();

commit;

