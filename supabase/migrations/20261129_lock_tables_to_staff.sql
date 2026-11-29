-- ═══════════════════════════════════════════════════════════════════════════
-- SECURITY: lock every table to staff.
--
-- Many tables had policies like  FOR ALL TO authenticated USING (true)
-- = "any signed-in account may read and write everything". Because anyone can
-- sign up through Supabase, that meant anyone on the internet (plaid_connections,
-- invoices, contacts, worksites, …). The app's server uses the service-role key,
-- which ignores these policies, so the app keeps working. The only thing the
-- browser reads directly is the user's own user_roles row (the login check).
--
-- Same file works for LPBC and the Gasologist. Safe to run more than once.
-- ═══════════════════════════════════════════════════════════════════════════

-- staff = has a user_roles row with a staff role. SECURITY DEFINER so it can read
-- user_roles without looping through user_roles' own policies.
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and role in ('admin', 'bookkeeper', 'invoicing')
  )
$$;
revoke all on function public.is_staff() from public;
grant execute on function public.is_staff() to anon, authenticated;

-- Every "anyone signed in" / "anyone" policy in public → staff only.
do $$
declare p record; n int := 0;
begin
  for p in
    select schemaname, tablename, policyname, cmd
    from pg_policies
    where schemaname = 'public'
      and roles && array['authenticated', 'public']::name[]
      and (coalesce(qual, '') in ('true', '(true)') or coalesce(with_check, '') in ('true', '(true)'))
  loop
    if p.cmd in ('SELECT', 'DELETE') then
      execute format('alter policy %I on %I.%I using (public.is_staff())', p.policyname, p.schemaname, p.tablename);
    elsif p.cmd = 'INSERT' then
      execute format('alter policy %I on %I.%I with check (public.is_staff())', p.policyname, p.schemaname, p.tablename);
    else
      execute format('alter policy %I on %I.%I using (public.is_staff()) with check (public.is_staff())', p.policyname, p.schemaname, p.tablename);
    end if;
    n := n + 1;
  end loop;
  raise notice 'Locked % policies to staff only', n;
end $$;

-- Tables with RLS switched off are open to everyone: switch it on (no policy = service role only).
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' and not rowsecurity loop
    execute format('alter table public.%I enable row level security', t.tablename);
    raise notice 'Enabled RLS on %', t.tablename;
  end loop;
end $$;

-- The login check reads the signed-in user's own role.
drop policy if exists "Read own role" on public.user_roles;
create policy "Read own role" on public.user_roles for select to authenticated using (user_id = auth.uid());

-- ── Report: anything still open to non-staff (should be empty, or only intended rows) ──
select 'policy' as kind, schemaname || '.' || tablename as object, policyname as name, cmd, coalesce(qual, with_check) as rule
from pg_policies
where schemaname in ('public', 'storage')
  and roles && array['authenticated', 'public', 'anon']::name[]
  and coalesce(qual, '') not like '%is_staff%' and coalesce(with_check, '') not like '%is_staff%'
union all
select 'rls off', 'public.' || tablename, '', '', '' from pg_tables where schemaname = 'public' and not rowsecurity
order by 1, 2;
