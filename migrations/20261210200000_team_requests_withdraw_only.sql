-- A team member can withdraw a pending request but no longer edit it: otherwise they could change
-- its details between the leader reading it and approving it, and the leader would approve
-- something they never saw. To change a request, withdraw it and ask again.
drop policy "member_update" on public.team_requests;
create policy "member_withdraw" on public.team_requests for update to authenticated
  using (user_id = (select auth.uid()) and state = 'pending')
  with check (
    user_id = (select auth.uid())
    and state = 'withdrawn' and decided_at is null and decided_note is null
  );
