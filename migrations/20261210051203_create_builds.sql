-- One row per week build the app started, so a build outlives the tab that started it.
-- `job_id` is the S3 job (jobs/<owner>/<job_id>/...) the solver Lambda runs. Server code inserts
-- a 'running' row right after writing the job's request.json, and marks it 'done' (once its
-- schedule is saved to public.schedules) or 'failed' (with a plain-words `error`) when it reads
-- the job's result. `finished_at` is when the engine finished, taken from its result when known.
create table public.builds (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  owner_id text not null default auth.uid(),   -- text, and no (select ...) in a DEFAULT
  job_id text not null unique check (job_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  state text not null default 'running' check (state in ('running', 'done', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index builds_owner_id_idx on public.builds (owner_id);
create index builds_store_id_idx on public.builds (store_id, created_at desc);
create index builds_running_idx on public.builds (store_id) where state = 'running';

alter table public.builds enable row level security;
create policy "own_select" on public.builds for select to authenticated
  using ((select auth.uid()) = owner_id);
-- A foreign key is checked without RLS, so also require that the store is the caller's own:
-- otherwise a user could attach a build to another user's store by naming its id.
create policy "own_insert" on public.builds for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.stores s
                where s.id = store_id and s.owner_id = (select auth.uid()))
  );
create policy "own_update" on public.builds for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.stores s
                where s.id = store_id and s.owner_id = (select auth.uid()))
  );
create policy "own_delete" on public.builds for delete to authenticated
  using ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.builds to authenticated;
