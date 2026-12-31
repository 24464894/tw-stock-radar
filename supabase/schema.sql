-- 台股選股雷達：會員帳號資料庫 (Supabase)
--
-- 用法：在 Supabase 專案的 SQL Editor 把整份貼上，按 Run 執行一次。
-- 可以重複執行（改版時再貼一次即可），不會刪掉既有資料。
--
-- 權限設計 (Row Level Security)：
--   * 一般會員只能讀寫自己的自選清單、自己的選股條件，只能改自己的顯示名稱。
--   * 角色 (role) 和停用狀態 (disabled) 只有管理員能透過下面的 admin_* 函式改。
--   * 被停用的帳號讀寫不到任何自己的資料，也登入不了。
--   * 網頁只會拿到 anon (publishable) key；service_role key 絕對不要放進網頁或 repo。
--
-- 第一個管理員：先在網站註冊，再到 SQL Editor 執行
--   update public.profiles set role = 'admin' where email = '你的信箱';

-- ---------------------------------------------------------------- 資料表

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text check (display_name is null or char_length(display_name) <= 40),
  role text not null default 'user' check (role in ('user', 'admin')),
  disabled boolean not null default false,
  created_at timestamptz not null default now()
);

-- 隱藏：停用，而且不出現在管理後台的列表和人數裡。disabled_before_hide 記住隱藏前是不是本來就停用，取消隱藏時還原。
alter table public.profiles add column if not exists hidden boolean not null default false;
alter table public.profiles add column if not exists disabled_before_hide boolean not null default false;

create table if not exists public.watchlists (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  codes text[]                      -- null = 還沒存過（第一次登入時會帶入這台裝置的清單）
    check (cardinality(codes) <= 200
           and (cardinality(codes) = 0 or array_to_string(codes, ',') ~ '^[0-9A-Z]{1,8}(,[0-9A-Z]{1,8})*$')),
  updated_at timestamptz not null default now()
);

create table if not exists public.saved_screens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  conds jsonb not null
    check (jsonb_typeof(conds) = 'array' and jsonb_array_length(conds) <= 30 and length(conds::text) <= 8000),
  market text not null default 'all' check (market in ('all', 'TWSE', 'TPEx')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists saved_screens_user_idx on public.saved_screens (user_id);

-- ---------------------------------------------------------------- 小工具函式

-- 目前登入的人是不是「沒被停用的管理員」
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role = 'admin' and not disabled);
$$;

-- 目前登入的人是不是「沒被停用的會員」
create or replace function public.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and not disabled);
$$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- 每人最多存 50 組選股條件
create or replace function public.limit_saved_screens() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.saved_screens where user_id = new.user_id) >= 50 then
    raise exception '每個帳號最多存 50 組選股條件' using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- 有人註冊時自動建立 profile 和空的自選清單
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, nullif(btrim(left(new.raw_user_meta_data ->> 'display_name', 40)), ''))
  on conflict (id) do nothing;
  insert into public.watchlists (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end $$;

-- 會員改信箱時同步到 profiles
create or replace function public.handle_user_email_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

drop trigger if exists watchlists_touch on public.watchlists;
create trigger watchlists_touch before update on public.watchlists
  for each row execute function public.touch_updated_at();

drop trigger if exists saved_screens_touch on public.saved_screens;
create trigger saved_screens_touch before update on public.saved_screens
  for each row execute function public.touch_updated_at();

drop trigger if exists saved_screens_limit on public.saved_screens;
create trigger saved_screens_limit before insert on public.saved_screens
  for each row execute function public.limit_saved_screens();

-- 在跑這份檔案之前就註冊的帳號也補上 profile
insert into public.profiles (id, email)
  select id, email from auth.users on conflict (id) do nothing;
insert into public.watchlists (user_id)
  select id from auth.users on conflict (user_id) do nothing;

-- ---------------------------------------------------------------- 權限 (RLS)

alter table public.profiles enable row level security;
alter table public.watchlists enable row level security;
alter table public.saved_screens enable row level security;

-- 未登入 (anon) 什麼都碰不到；登入後只開放需要的動作。
revoke all on public.profiles, public.watchlists, public.saved_screens from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (display_name) on public.profiles to authenticated;   -- 只能改顯示名稱，改不了 role / disabled
grant select, insert, update on public.watchlists to authenticated;
grant select, insert, update, delete on public.saved_screens to authenticated;

drop policy if exists "profiles: 看自己，管理員看全部" on public.profiles;
create policy "profiles: 看自己，管理員看全部" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists "profiles: 改自己的顯示名稱" on public.profiles;
create policy "profiles: 改自己的顯示名稱" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and (select public.is_active()))
  with check (id = (select auth.uid()));

drop policy if exists "watchlists: 只碰自己的" on public.watchlists;
create policy "watchlists: 只碰自己的" on public.watchlists
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active()))
  with check (user_id = (select auth.uid()) and (select public.is_active()));

drop policy if exists "saved_screens: 只碰自己的" on public.saved_screens;
create policy "saved_screens: 只碰自己的" on public.saved_screens
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active()))
  with check (user_id = (select auth.uid()) and (select public.is_active()));

-- ---------------------------------------------------------------- 管理員函式
-- 都是 security definer：在函式裡先檢查 is_admin()，不是管理員就拒絕。

drop function if exists public.admin_list_users();   -- 多了一欄 hidden，要先刪掉舊的才能換
create function public.admin_list_users()
returns table (
  id uuid, email text, display_name text, role text, disabled boolean,
  created_at timestamptz, last_sign_in_at timestamptz, watch_count int, screen_count int, hidden boolean
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '需要管理員權限' using errcode = 'insufficient_privilege';
  end if;
  return query
    select p.id, p.email, p.display_name, p.role, p.disabled, p.created_at, u.last_sign_in_at,
           coalesce(cardinality(w.codes), 0)::int,
           (select count(*) from public.saved_screens s where s.user_id = p.id)::int, p.hidden
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.watchlists w on w.user_id = p.id
    order by p.created_at desc;
end $$;

create or replace function public.admin_set_role(target uuid, new_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '需要管理員權限' using errcode = 'insufficient_privilege';
  end if;
  if target = auth.uid() then
    raise exception '不能改自己的角色（避免把自己鎖在外面）' using errcode = 'check_violation';
  end if;
  if new_role not in ('user', 'admin') then
    raise exception '角色只能是 user 或 admin' using errcode = 'check_violation';
  end if;
  update public.profiles set role = new_role where id = target;
  if not found then raise exception '找不到這個帳號' using errcode = 'no_data_found'; end if;
end $$;

create or replace function public.admin_set_disabled(target uuid, value boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '需要管理員權限' using errcode = 'insufficient_privilege';
  end if;
  if target = auth.uid() then
    raise exception '不能停用自己' using errcode = 'check_violation';
  end if;
  update public.profiles set disabled = value, hidden = hidden and value where id = target;   -- 啟用就不再隱藏
  if not found then raise exception '找不到這個帳號' using errcode = 'no_data_found'; end if;
  -- 停用時也擋住登入並登出所有裝置。就算這段沒有權限，上面的 disabled 也已經讓他讀寫不到資料。
  begin
    update auth.users
      set banned_until = case when value then now() + interval '100 years' else null end
      where id = target;
    if value then
      delete from auth.sessions where user_id = target;
    end if;
  exception when insufficient_privilege then
    null;
  end;
end $$;

-- 隱藏或取消隱藏一批會員，回傳改了幾個。隱藏包含停用，所以他們公開的東西也會一起不見（公開的函式都不給看停用的人）。
create or replace function public.admin_set_hidden(targets uuid[], value boolean) returns int
language plpgsql security definer set search_path = '' as $$
declare
  changed uuid[];
begin
  if not public.is_admin() then
    raise exception '需要管理員權限' using errcode = 'insufficient_privilege';
  end if;
  if value and exists (select 1 from public.profiles where id = any (targets) and role = 'admin') then
    raise exception '管理員不能隱藏，請先取消管理員' using errcode = 'check_violation';
  end if;
  with done as (
    update public.profiles set hidden = value,
        disabled_before_hide = value and disabled,
        disabled = value or disabled_before_hide
      where id = any (targets) and hidden is distinct from value
      returning id)
  select coalesce(array_agg(id), '{}') into changed from done;
  -- 跟停用一樣擋住登入。就算這段沒有權限，上面的 disabled 也已經讓他們讀寫不到資料。
  begin
    update auth.users u
      set banned_until = case when p.disabled then now() + interval '100 years' else null end
      from public.profiles p where p.id = u.id and u.id = any (changed);
    if value then
      delete from auth.sessions where user_id = any (changed);
    end if;
  exception when insufficient_privilege then
    null;
  end;
  return cardinality(changed);
end $$;

create or replace function public.admin_delete_user(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '需要管理員權限' using errcode = 'insufficient_privilege';
  end if;
  if target = auth.uid() then
    raise exception '不能在後台刪除自己，請到「我的帳號」刪除' using errcode = 'check_violation';
  end if;
  delete from auth.users where id = target;   -- profiles / watchlists / saved_screens 會一起刪掉
  if not found then raise exception '找不到這個帳號' using errcode = 'no_data_found'; end if;
end $$;

-- 會員刪除自己的帳號和所有資料
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception '請先登入' using errcode = 'insufficient_privilege';
  end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke execute on function
  public.admin_list_users(), public.admin_set_role(uuid, text), public.admin_set_disabled(uuid, boolean),
  public.admin_set_hidden(uuid[], boolean), public.admin_delete_user(uuid), public.delete_my_account()
  from public, anon;
grant execute on function
  public.admin_list_users(), public.admin_set_role(uuid, text), public.admin_set_disabled(uuid, boolean),
  public.admin_set_hidden(uuid[], boolean), public.admin_delete_user(uuid), public.delete_my_account()
  to authenticated;
-- 權限規則會用到這兩個（只回答「我自己」是不是管理員 / 沒被停用）
grant execute on function public.is_admin(), public.is_active() to authenticated;
-- 觸發器用的函式不需要讓任何人直接呼叫
revoke execute on function
  public.handle_new_user(), public.handle_user_email_change(), public.limit_saved_screens()
  from public, anon, authenticated;
