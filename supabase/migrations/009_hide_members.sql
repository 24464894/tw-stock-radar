-- 尋牛 TradeNiu：管理後台可以隱藏會員。
--
-- 用法：Supabase 的 SQL Editor → New query → 整份貼上 → Run。
-- 要先跑過 supabase/schema.sql 和 supabase/strategies.sql。可以重複執行，不會刪掉或改到既有的會員和策略。
-- 還沒跑之前，管理後台照常運作，只是沒有「隱藏」。
--
-- 隱藏一個會員會：
--   * 停用他（登入不了、讀寫不到自己的資料，寄信也會停），跟原本的「停用」一樣。
--   * 他公開的策略和指標不在公開清單裡，直接打開網址也看不到。只有管理員打得開，上面會寫已隱藏。
--   * 他不在管理後台的列表和人數裡，除非管理員選「顯示已隱藏」。
-- 取消隱藏就全部恢復。隱藏前本來就停用的，取消後還是停用。東西都還在，沒有刪除。
--
-- 這一份跟 schema.sql、strategies.sql 裡的內容一樣，給已經跑過那兩份的資料庫用。

begin;

do $$ begin
  if to_regprocedure('public.admin_set_disabled(uuid, boolean)') is null or to_regclass('public.shared_strategies') is null then
    raise exception '請先執行 supabase/schema.sql 和 supabase/strategies.sql，再執行這一份';
  end if;
end $$;

-- 隱藏：停用，而且不出現在管理後台的列表和人數裡。disabled_before_hide 記住隱藏前是不是本來就停用，取消隱藏時還原。
alter table public.profiles add column if not exists hidden boolean not null default false;
alter table public.profiles add column if not exists disabled_before_hide boolean not null default false;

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

-- 隱藏或取消隱藏一批會員，回傳改了幾個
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

-- 作者被停用或隱藏的，只有管理員看得到，status 是 hidden
create or replace function public.get_shared_strategy(target uuid)
returns table (id uuid, name text, description text, author text, source text, settings jsonb, lang_version int,
               status text, updated_at timestamptz, mine boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.description, public.public_author_name(p.display_name), s.source, s.settings, s.lang_version,
         case when s.status = 'public' and p.disabled then 'hidden' else s.status end, s.updated_at, coalesce(s.user_id = auth.uid(), false)
  from public.shared_strategies s
  join public.profiles p on p.id = s.user_id
  where s.id = target
    and ((s.status = 'public' and not p.disabled) or (select public.is_admin()));
$$;

revoke execute on function public.admin_list_users(), public.admin_set_hidden(uuid[], boolean) from public, anon;
grant execute on function public.admin_list_users(), public.admin_set_hidden(uuid[], boolean) to authenticated;

commit;

-- 讓網頁的 API 馬上認得新函式
notify pgrst, 'reload schema';

-- 跑完應該看到一列：可以隱藏會員了
select '可以隱藏會員了' as 結果, (select count(*) from public.profiles) as 會員數, (select count(*) from public.profiles where hidden) as 已隱藏;
