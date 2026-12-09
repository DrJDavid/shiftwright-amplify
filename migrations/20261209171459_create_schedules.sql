-- One row per finished week build. `schedule` is the engine's Schedule and `validation` the
-- independent validator's ValidationReport, both as the solver Lambda returned them
-- (solver/src/shiftwright_contracts/models.py). `job_id` is the S3 job the build ran as; it is
-- unique so saving the same finished job twice does nothing.
create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  owner_id text not null default auth.uid(),   -- text, and no (select ...) in a DEFAULT
  job_id text not null unique check (job_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  schedule jsonb not null,
  validation jsonb not null,
  created_at timestamptz not null default now()
);
create index schedules_owner_id_idx on public.schedules (owner_id);
create index schedules_store_id_idx on public.schedules (store_id, created_at desc);

alter table public.schedules enable row level security;
create policy "own_select" on public.schedules for select to authenticated
  using ((select auth.uid()) = owner_id);
-- A foreign key is checked without RLS, so also require that the store is the caller's own:
-- otherwise a user could attach a schedule to another user's store by naming its id.
create policy "own_insert" on public.schedules for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.stores s
                where s.id = store_id and s.owner_id = (select auth.uid()))
  );
create policy "own_update" on public.schedules for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.stores s
                where s.id = store_id and s.owner_id = (select auth.uid()))
  );
create policy "own_delete" on public.schedules for delete to authenticated
  using ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.schedules to authenticated;
