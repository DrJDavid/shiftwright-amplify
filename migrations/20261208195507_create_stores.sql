-- One row per store a leader runs. The whole store setup (departments, roles, staff,
-- availability, rules, budget, locality) lives in `config` as the JSON shape of the
-- Shiftwright contracts' Store model, so the stateless solver Lambda can take it whole.
create table public.stores (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid(),   -- text, and no (select ...) in a DEFAULT
  name text not null check (length(name) between 1 and 120),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index stores_owner_id_idx on public.stores (owner_id);

alter table public.stores enable row level security;
create policy "own_select" on public.stores for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "own_insert" on public.stores for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy "own_update" on public.stores for update to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
create policy "own_delete" on public.stores for delete to authenticated
  using ((select auth.uid()) = owner_id);
grant select, insert, update, delete on public.stores to authenticated;
