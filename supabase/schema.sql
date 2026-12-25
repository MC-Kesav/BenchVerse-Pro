create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text not null, full_name text default '',
  role text not null default 'user' check (role in ('user','admin')),
  status text not null default 'pending' check (status in ('pending','active','disabled')),
  created_at timestamptz not null default now());
create table public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  action text not null check (length(action) <= 50),
  detail text not null default '' check (length(detail) <= 300),
  created_at timestamptz not null default now());

create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and status = 'active') $$;
create function public.is_active() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and status = 'active') $$;

create function public.new_user() returns trigger language plpgsql security definer set search_path = '' as
$$ begin insert into public.profiles (id, email, full_name) values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name','')); return new; end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.new_user();
insert into public.profiles (id, email) select id, email from auth.users on conflict do nothing;

alter table public.profiles enable row level security;
alter table public.audit_log enable row level security;
revoke all on public.profiles, public.audit_log from anon, authenticated;
grant select on public.profiles, public.audit_log to authenticated;
grant update (full_name) on public.profiles to authenticated;
grant insert (action, detail) on public.audit_log to authenticated;

create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
create policy profiles_rename on public.profiles for update to authenticated using (id = auth.uid() and public.is_active()) with check (id = auth.uid());
create policy log_read on public.audit_log for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy log_add on public.audit_log for insert to authenticated with check (user_id = auth.uid() and public.is_active());

-- the only way to change role or status
create function public.admin_set_user(target uuid, new_role text, new_status text) returns void language plpgsql security definer set search_path = '' as
$$ begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if target = auth.uid() then raise exception 'You cannot change your own access'; end if;
  update public.profiles set role = new_role, status = new_status where id = target;
  insert into public.audit_log (action, detail) values ('admin_set_user', target || ' ' || new_role || ' ' || new_status);
end $$;
revoke execute on function public.admin_set_user from public, anon;
grant execute on function public.admin_set_user to authenticated;
