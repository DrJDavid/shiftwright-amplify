-- The team member side. A store's leader is its owner (public.stores.owner_id). A team member is
-- a signed-in user linked to one employee in that store's config through public.store_members;
-- they join by redeeming an invite the leader made for that employee.
--
-- Team members never read public.stores or public.schedules: those hold pay, phone numbers and
-- ages. They read public.published_weeks, a copy the leader publishes with names, roles, times,
-- breaks and each shift's "why", and nothing else.

create schema if not exists private;
grant usage on schema private to authenticated;

-- ------------------------------------------------------------------ members

create table public.store_members (
  store_id uuid not null references public.stores (id) on delete cascade,
  user_id text not null,
  employee_id text not null check (length(employee_id) between 1 and 64),  -- config.employees[].id
  created_at timestamptz not null default now(),
  primary key (store_id, user_id),
  unique (store_id, employee_id)
);
create index store_members_user_id_idx on public.store_members (user_id);

-- The caller's memberships, read without RLS so policies on other tables (and on store_members
-- itself) can use them without recursing. In `private`, which the Data API doesn't serve.
create function private.my_member_store_ids() returns setof uuid
  language sql stable security definer set search_path = ''
  as $$ select m.store_id from public.store_members m where m.user_id = (select auth.uid()) $$;
create function private.my_employee_id(p_store uuid) returns text
  language sql stable security definer set search_path = ''
  as $$ select m.employee_id from public.store_members m
        where m.store_id = p_store and m.user_id = (select auth.uid()) $$;
revoke execute on function private.my_member_store_ids() from public, anon;
revoke execute on function private.my_employee_id(uuid) from public, anon;
grant execute on function private.my_member_store_ids() to authenticated;
grant execute on function private.my_employee_id(uuid) to authenticated;

alter table public.store_members enable row level security;
-- A member sees their own rows; the leader sees their store's.
create policy "self_or_leader_select" on public.store_members for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.stores s where s.id = store_id and s.owner_id = (select auth.uid()))
  );
-- A member can leave; the leader can remove anyone. Joining happens only through redeem_invite.
create policy "self_or_leader_delete" on public.store_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.stores s where s.id = store_id and s.owner_id = (select auth.uid()))
  );
grant select, delete on public.store_members to authenticated;

-- ------------------------------------------------------------------ invites

-- One invite per employee the leader wants to bring in. The code itself is shown once to the
-- leader (as a link) and only its SHA-256 is stored.
create table public.store_invites (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  owner_id text not null default auth.uid(),   -- text, and no (select ...) in a DEFAULT
  employee_id text not null check (length(employee_id) between 1 and 64),
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  redeemed_by text,
  redeemed_at timestamptz
);
create index store_invites_store_idx on public.store_invites (store_id, created_at desc);

alter table public.store_invites enable row level security;
create policy "own_select" on public.store_invites for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "own_insert" on public.store_invites for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and redeemed_by is null and redeemed_at is null
    and exists (select 1 from public.stores s
                where s.id = store_id and s.owner_id = (select auth.uid()))
  );
create policy "own_delete" on public.store_invites for delete to authenticated
  using ((select auth.uid()) = owner_id);
grant select, insert, delete on public.store_invites to authenticated;

-- Redeem an invite code as the signed-in user: links them to the invite's employee and spends
-- the invite. The one write a team member can't do under RLS (they can't see the invite), so it
-- runs as definer and checks everything itself. Errors are fixed words the app turns into
-- sentences: invite_invalid, employee_taken, not_signed_in.
create function public.redeem_invite(p_code text)
  returns table (store_id uuid, employee_id text)
  language plpgsql volatile security definer set search_path = ''
  as $$
  declare
    me text := (select auth.uid());
    inv public.store_invites%rowtype;
  begin
    if me is null then raise exception 'not_signed_in'; end if;
    if p_code is null or length(p_code) not between 16 and 128 then raise exception 'invite_invalid'; end if;

    select * into inv from public.store_invites i
     where i.code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex')
       and i.redeemed_at is null and i.expires_at > now()
     for update;
    if not found then raise exception 'invite_invalid'; end if;

    if exists (select 1 from public.store_members m
                where m.store_id = inv.store_id and m.employee_id = inv.employee_id
                  and m.user_id <> me) then
      raise exception 'employee_taken';
    end if;

    insert into public.store_members (store_id, user_id, employee_id)
    values (inv.store_id, me, inv.employee_id)
    on conflict on constraint store_members_pkey do update set employee_id = excluded.employee_id;

    update public.store_invites set redeemed_by = me, redeemed_at = now() where id = inv.id;

    store_id := inv.store_id;
    employee_id := inv.employee_id;
    return next;
  end;
  $$;
revoke execute on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;

-- ------------------------------------------------------------------ published weeks

-- What the team sees: the leader publishes a built week. `week` is the team-safe copy made by
-- the app (src/lib/team/publish.ts): store name, week start, people (id, name), roles (id, name),
-- shifts (who, day, times, role segments, breaks, why). No pay, phones, ages or gaps.
create table public.published_weeks (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  owner_id text not null default auth.uid(),   -- text, and no (select ...) in a DEFAULT
  week_start date not null,
  source_job_id text,                          -- the schedules.job_id it was published from
  week jsonb not null,
  published_at timestamptz not null default now()
);
create index published_weeks_store_idx on public.published_weeks (store_id, published_at desc);

alter table public.published_weeks enable row level security;
create policy "leader_or_member_select" on public.published_weeks for select to authenticated
  using (
    (select auth.uid()) = owner_id
    or store_id in (select private.my_member_store_ids())
  );
create policy "own_insert" on public.published_weeks for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.stores s
                where s.id = store_id and s.owner_id = (select auth.uid()))
  );
create policy "own_delete" on public.published_weeks for delete to authenticated
  using ((select auth.uid()) = owner_id);
grant select, insert, delete on public.published_weeks to authenticated;

-- ------------------------------------------------------------------ requests

-- A team member asks; the leader decides. kind 'availability' and 'time_off' carry the entries
-- in `details`; an approved one is written into the store config by the app. 'swap' arrives
-- with the swaps work. State moves pending -> approved | declined (leader) or withdrawn (member).
create table public.team_requests (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  user_id text not null default auth.uid(),    -- text, and no (select ...) in a DEFAULT
  employee_id text not null,
  kind text not null check (kind in ('availability', 'time_off', 'swap')),
  details jsonb not null default '{}'::jsonb,
  note text check (length(note) <= 500),
  state text not null default 'pending' check (state in ('pending', 'approved', 'declined', 'withdrawn')),
  decided_note text check (length(decided_note) <= 500),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index team_requests_store_idx on public.team_requests (store_id, created_at desc);
create index team_requests_user_idx on public.team_requests (user_id, created_at desc);

alter table public.team_requests enable row level security;
create policy "self_or_leader_select" on public.team_requests for select to authenticated
  using (
    user_id = (select auth.uid())
    or exists (select 1 from public.stores s where s.id = store_id and s.owner_id = (select auth.uid()))
  );
-- A member asks only as themselves, for their own employee, in a store they belong to.
create policy "member_insert" on public.team_requests for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and state = 'pending' and decided_at is null and decided_note is null
    and store_id in (select private.my_member_store_ids())
    and employee_id = (select private.my_employee_id(store_id))
  );
-- A member may edit or withdraw their own request while it's pending, and can't decide it.
create policy "member_update" on public.team_requests for update to authenticated
  using (user_id = (select auth.uid()) and state = 'pending')
  with check (
    user_id = (select auth.uid())
    and state in ('pending', 'withdrawn') and decided_at is null and decided_note is null
    and employee_id = (select private.my_employee_id(store_id))
  );
-- The leader decides requests in their store.
create policy "leader_update" on public.team_requests for update to authenticated
  using (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.stores s where s.id = store_id and s.owner_id = (select auth.uid())));
grant select, insert, update on public.team_requests to authenticated;
