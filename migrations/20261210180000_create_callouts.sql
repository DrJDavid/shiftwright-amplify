-- One row per call-out repair: the leader reports who called out on one day of the week, the
-- solver Lambda's `fix` op plans the day, and the leader may apply the plan.
--   people        [{employee_id, from_minute, reason}]: who called out, from when (minute of day)
--                 and the reason the leader gave. from_minute is the engine's CallOut.reported_at.
--   now_minute    the leader's "time now" on that day (FixRequest.now): nothing before it changes.
--   schedule_id   the saved week the plan repairs (the newest one when reported).
--   job_id        the latest S3 fix job (jobs/<owner>/<job_id>/...); a re-run with people marked as
--                 declined replaces it, and declined_employee_ids keeps who said no.
--   plan          the engine's FixPlan, once the job is done.
--   applied_schedule_id  the repaired week saved to public.schedules when the leader applied it.
create table public.callouts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  owner_id text not null default auth.uid(),   -- text, and no (select ...) in a DEFAULT
  schedule_id uuid references public.schedules (id) on delete set null,
  day smallint not null check (day between 0 and 6),
  now_minute integer not null check (now_minute between 0 and 2880),
  people jsonb not null check (jsonb_typeof(people) = 'array' and jsonb_array_length(people) between 1 and 50),
  declined_employee_ids jsonb not null default '[]'::jsonb check (jsonb_typeof(declined_employee_ids) = 'array'),
  job_id text not null unique check (job_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  state text not null default 'planning' check (state in ('planning', 'planned', 'failed', 'applied')),
  plan jsonb,
  error text,
  applied_schedule_id uuid references public.schedules (id) on delete set null,
  created_at timestamptz not null default now(),
  planned_at timestamptz,
  applied_at timestamptz
);
create index callouts_owner_id_idx on public.callouts (owner_id);
create index callouts_store_id_idx on public.callouts (store_id, created_at desc);

alter table public.callouts enable row level security;
create policy "own_select" on public.callouts for select to authenticated
  using ((select auth.uid()) = owner_id);
-- A foreign key is checked without RLS, so also require that the store (and any schedule named)
-- is the caller's own: otherwise a user could attach a call-out to another user's store or week.
create policy "own_insert" on public.callouts for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.stores s
                where s.id = store_id and s.owner_id = (select auth.uid()))
    and (schedule_id is null or exists (select 1 from public.schedules sc
                where sc.id = schedule_id and sc.owner_id = (select auth.uid())))
    and (applied_schedule_id is null or exists (select 1 from public.schedules sc
                where sc.id = applied_schedule_id and sc.owner_id = (select auth.uid())))
  );
create policy "own_update" on public.callouts for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.stores s
                where s.id = store_id and s.owner_id = (select auth.uid()))
    and (schedule_id is null or exists (select 1 from public.schedules sc
                where sc.id = schedule_id and sc.owner_id = (select auth.uid())))
    and (applied_schedule_id is null or exists (select 1 from public.schedules sc
                where sc.id = applied_schedule_id and sc.owner_id = (select auth.uid())))
  );
create policy "own_delete" on public.callouts for delete to authenticated
  using ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.callouts to authenticated;
