-- 台股選股雷達：會員自己寫的策略，和公開策略區
--
-- 用法：在 Supabase 的 SQL Editor 把整份貼上，按 Run。
-- 要先跑過 supabase/schema.sql（會員帳號）。可以重複執行，不會刪掉或改到既有資料。
-- 整份包在一個交易 (transaction) 裡：中間有任何一步失敗就全部不算數，不會留下做一半的東西。
--
-- 權限設計 (Row Level Security)：
--   * 每個策略一開始都是私人的：只有作者能讀、寫、刪，別的會員和網站的管理員都讀不到內容。
--   * 舊版本由資料庫自動保存，會員只能讀和跟著策略一起刪，不能竄改。
--   * 作者按「公開」時，會把當下那一版「複製一份」到 shared_strategies。別人只讀得到這份複本，
--     之後的修改和舊版本都不會自動公開；作者隨時可以取消公開。
--   * 公開的內容只能透過下面的函式讀，函式只回傳顯示名稱，不會回傳 Email 或會員編號。
--   * 會員可以檢舉，管理員可以下架。管理員一樣讀不到沒有公開的策略。
--   * 被停用的帳號讀寫不到，他公開的策略也會一起隱藏。
--   * 會員複製或加到線圖，只記一筆用來算人數，作者和別的會員看不到是誰。
--   * 沒有價格、付款或分潤的欄位：只做免費公開。
--
-- 容量上限：每人 30 個策略、每個策略留最近 20 個舊版本、每份內容最多 6000 字。

begin;

do $$ begin
  if to_regprocedure('public.is_active()') is null then
    raise exception '請先執行 supabase/schema.sql（會員帳號），再執行這一份';
  end if;
end $$;

-- ---------------------------------------------------------------- 資料表

create table if not exists public.strategies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  source text not null check (char_length(source) between 1 and 6000),
  settings jsonb not null default '{}'
    check (jsonb_typeof(settings) = 'object' and octet_length(settings::text) <= 2000),
  lang_version int not null default 1 check (lang_version between 1 and 1000),
  version int not null default 1,          -- 內容每改一次加 1，由資料庫管理
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists strategies_user_idx on public.strategies (user_id, updated_at desc);

create table if not exists public.strategy_versions (
  strategy_id uuid not null references public.strategies (id) on delete cascade,
  version int not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  source text not null,
  settings jsonb not null,
  lang_version int not null,
  created_at timestamptz not null default now(),
  primary key (strategy_id, version)
);
create index if not exists strategy_versions_user_idx on public.strategy_versions (user_id);

-- 公開的複本。一個策略最多一份。
create table if not exists public.shared_strategies (
  id uuid primary key default gen_random_uuid(),   -- 公開網址用的編號，跟私人策略的編號不同
  strategy_id uuid not null unique references public.strategies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  description text not null default '' check (char_length(description) <= 500),
  source text not null,
  settings jsonb not null,
  lang_version int not null,
  version int not null,                            -- 公開的是私人策略的第幾版
  status text not null default 'public' check (status in ('public', 'removed')),
  removed_reason text check (char_length(removed_reason) <= 200),
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists shared_strategies_user_idx on public.shared_strategies (user_id);
create index if not exists shared_strategies_recent_idx on public.shared_strategies (updated_at desc) where status = 'public';

create table if not exists public.strategy_reports (
  shared_id uuid not null references public.shared_strategies (id) on delete cascade,
  reporter uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 1 and 300),
  created_at timestamptz not null default now(),
  primary key (shared_id, reporter)
);
create index if not exists strategy_reports_reporter_idx on public.strategy_reports (reporter, created_at);

-- ---------------------------------------------------------------- 觸發器

-- 每人最多 30 個。先鎖住同一個人的新增動作，避免同時送很多筆繞過上限。
create or replace function public.strategies_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('strategies'), hashtext(new.user_id::text));
  if (select count(*) from public.strategies where user_id = new.user_id) >= 30 then
    raise exception '每個帳號最多存 30 個策略，請先刪掉一些' using errcode = 'check_violation';
  end if;
  new.name := btrim(new.name);
  new.version := 1;
  new.created_at := now();
  new.updated_at := now();
  return new;
end $$;

-- 版本號由資料庫決定：內容或設定有變才加 1
create or replace function public.strategies_before_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.name := btrim(new.name);
  new.version := old.version
    + case when new.source is distinct from old.source or new.settings is distinct from old.settings then 1 else 0 end;
  new.updated_at := now();
  return new;
end $$;

-- 每個版本留一份，只留最近 21 份（目前這份＋20 個舊的）
create or replace function public.strategies_keep_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.strategy_versions (strategy_id, version, user_id, name, source, settings, lang_version)
    values (new.id, new.version, new.user_id, new.name, new.source, new.settings, new.lang_version)
    on conflict (strategy_id, version) do nothing;
  delete from public.strategy_versions where strategy_id = new.id and version <= new.version - 21;
  return null;
end $$;

drop trigger if exists strategies_before_insert on public.strategies;
create trigger strategies_before_insert before insert on public.strategies
  for each row execute function public.strategies_before_insert();

drop trigger if exists strategies_before_update on public.strategies;
create trigger strategies_before_update before update on public.strategies
  for each row execute function public.strategies_before_update();

drop trigger if exists strategies_keep_version on public.strategies;
create trigger strategies_keep_version after insert or update on public.strategies
  for each row execute function public.strategies_keep_version();

-- ---------------------------------------------------------------- 權限 (RLS)

alter table public.strategies enable row level security;
alter table public.strategy_versions enable row level security;
alter table public.shared_strategies enable row level security;   -- 沒有任何 policy：直接讀寫一律拒絕，只能走下面的函式
alter table public.strategy_reports enable row level security;

revoke all on public.strategies, public.strategy_versions, public.shared_strategies, public.strategy_reports from anon, authenticated;
grant select, delete on public.strategies to authenticated;
grant insert (name, source, settings, lang_version) on public.strategies to authenticated;   -- 擁有者和版本號不能自己填
grant update (name, source, settings, lang_version) on public.strategies to authenticated;
grant select on public.strategy_versions to authenticated;

drop policy if exists "strategies: 只碰自己的" on public.strategies;
create policy "strategies: 只碰自己的" on public.strategies
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active()))
  with check (user_id = (select auth.uid()) and (select public.is_active()));

drop policy if exists "strategy_versions: 只看自己的" on public.strategy_versions;
create policy "strategy_versions: 只看自己的" on public.strategy_versions
  for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active()));

revoke execute on function
  public.strategies_before_insert(), public.strategies_before_update(), public.strategies_keep_version()
  from public, anon, authenticated;

-- ---------------------------------------------------------------- 公開策略：讀

-- 對外顯示的名字。沒取名字，或把 Email 當名字的，一律顯示「匿名會員」。
create or replace function public.public_author_name(raw text) returns text
language sql immutable set search_path = '' as $$
  select case when raw is null or btrim(raw) = '' or raw like '%@%' or raw like '%＠%' then '匿名會員' else btrim(raw) end;
$$;

-- 公開策略清單，沒登入也能看。每頁 30 個，新的在前面。
create or replace function public.list_shared_strategies(search text default null, page int default 0)
returns table (id uuid, name text, description text, author text, updated_at timestamptz, mine boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.description, public.public_author_name(p.display_name), s.updated_at,
         coalesce(s.user_id = auth.uid(), false)
  from public.shared_strategies s
  join public.profiles p on p.id = s.user_id and not p.disabled
  where s.status = 'public'
    and (coalesce(btrim(search), '') = ''
         or position(lower(left(btrim(search), 40)) in lower(s.name || ' ' || s.description)) > 0)
  order by s.updated_at desc, s.id
  limit 30 offset least(greatest(coalesce(page, 0), 0), 1000) * 30;
$$;

-- 看一個公開策略的內容。已下架的只有管理員看得到（處理檢舉用）。
-- 作者被停用或隱藏的也只有管理員看得到，status 是 hidden。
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

-- 我自己公開了哪些
create or replace function public.my_shared_strategies()
returns table (strategy_id uuid, id uuid, description text, version int, status text, removed_reason text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.strategy_id, s.id, s.description, s.version, s.status, s.removed_reason, s.updated_at
  from public.shared_strategies s
  where s.user_id = auth.uid() and (select public.is_active());
$$;

-- ---------------------------------------------------------------- 公開策略：作者

-- 公開（或把公開的內容更新成目前這一版）。內容由資料庫自己從私人策略複製，本金不會一起公開。
create or replace function public.publish_strategy(target uuid, new_description text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  src public.strategies;
  result uuid;
begin
  if not public.is_active() then
    raise exception '請先登入' using errcode = 'insufficient_privilege';
  end if;
  select * into src from public.strategies where strategies.id = target and user_id = auth.uid();
  if not found then
    raise exception '找不到這個策略' using errcode = 'no_data_found';
  end if;
  if char_length(coalesce(new_description, '')) > 500 then
    raise exception '說明最多 500 個字' using errcode = 'check_violation';
  end if;
  insert into public.shared_strategies as t (strategy_id, user_id, name, description, source, settings, lang_version, version)
    values (src.id, src.user_id, src.name, btrim(coalesce(new_description, '')), src.source, src.settings - 'capital', src.lang_version, src.version)
    on conflict (strategy_id) do update
      set name = excluded.name, description = excluded.description, source = excluded.source, settings = excluded.settings,
          lang_version = excluded.lang_version, version = excluded.version, updated_at = now()
      where t.status = 'public'
    returning t.id into result;
  if result is null then
    raise exception '這個策略已被管理員下架，不能再公開' using errcode = 'check_violation';
  end if;
  return result;
end $$;

-- 取消公開。被下架的紀錄會留著，避免取消再公開就繞過下架。
create or replace function public.unpublish_strategy(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then
    raise exception '請先登入' using errcode = 'insufficient_privilege';
  end if;
  delete from public.shared_strategies where strategy_id = target and user_id = auth.uid() and status = 'public';
end $$;

-- ---------------------------------------------------------------- 公開策略：檢舉與下架

create or replace function public.report_shared_strategy(target uuid, new_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
begin
  if not public.is_active() then
    raise exception '請先登入才能檢舉' using errcode = 'insufficient_privilege';
  end if;
  if char_length(btrim(coalesce(new_reason, ''))) not between 1 and 300 then
    raise exception '請寫檢舉原因，最多 300 個字' using errcode = 'check_violation';
  end if;
  select user_id into owner from public.shared_strategies where id = target and status = 'public';
  if owner is null then
    raise exception '找不到這個公開策略' using errcode = 'no_data_found';
  end if;
  if owner = auth.uid() then
    raise exception '不用檢舉自己的策略，直接取消公開就好' using errcode = 'check_violation';
  end if;
  perform pg_advisory_xact_lock(hashtext('strategy_reports'), hashtext(auth.uid()::text));
  if (select count(*) from public.strategy_reports where reporter = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception '今天檢舉太多次了，請明天再試' using errcode = 'check_violation';
  end if;
  insert into public.strategy_reports (shared_id, reporter, reason) values (target, auth.uid(), btrim(new_reason))
    on conflict (shared_id, reporter) do update set reason = excluded.reason, created_at = now();
end $$;

-- 管理員：被檢舉或已下架的清單。不會告訴管理員是誰檢舉的。
create or replace function public.admin_shared_strategies()
returns table (id uuid, name text, author text, author_email text, status text, removed_reason text,
               report_count int, reasons text[], updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '需要管理員權限' using errcode = 'insufficient_privilege';
  end if;
  return query
    select s.id, s.name, public.public_author_name(p.display_name), p.email, s.status, s.removed_reason,
           coalesce(r.n, 0)::int, coalesce(r.why, '{}'), s.updated_at
    from public.shared_strategies s
    join public.profiles p on p.id = s.user_id
    left join lateral (select count(*) as n, (array_agg(x.reason order by x.created_at desc))[1:20] as why
                       from public.strategy_reports x where x.shared_id = s.id) r on true
    where r.n > 0 or s.status = 'removed'
    order by (s.status = 'public') desc, r.n desc, s.updated_at desc
    limit 200;
end $$;

-- 下架 (removed = true)、恢復 (false)。恢復時一併清掉舊的檢舉；沒有下架只想清檢舉也用 false。
create or replace function public.admin_set_shared_removed(target uuid, removed boolean, new_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception '需要管理員權限' using errcode = 'insufficient_privilege';
  end if;
  update public.shared_strategies
    set status = case when removed then 'removed' else 'public' end,
        removed_reason = case when removed then nullif(left(btrim(coalesce(new_reason, '')), 200), '') end
    where id = target;
  if not found then raise exception '找不到這個公開策略' using errcode = 'no_data_found'; end if;
  if not removed then delete from public.strategy_reports where shared_id = target; end if;
end $$;

revoke execute on function
  public.public_author_name(text), public.list_shared_strategies(text, int), public.get_shared_strategy(uuid),
  public.my_shared_strategies(), public.publish_strategy(uuid, text), public.unpublish_strategy(uuid),
  public.report_shared_strategy(uuid, text), public.admin_shared_strategies(), public.admin_set_shared_removed(uuid, boolean, text)
  from public, anon, authenticated;
grant execute on function public.list_shared_strategies(text, int), public.get_shared_strategy(uuid) to anon, authenticated;
grant execute on function
  public.my_shared_strategies(), public.publish_strategy(uuid, text), public.unpublish_strategy(uuid),
  public.report_shared_strategy(uuid, text), public.admin_shared_strategies(), public.admin_set_shared_removed(uuid, boolean, text)
  to authenticated;

-- ---------------------------------------------------------------- 排行：幾個人用過（跟 migrations/010_shared_ranking.sql 一樣）

-- 公開策略和指標有幾個人用過。一個人對同一個策略只有一列，所以按很多次也只算一次。
-- 沒有任何 policy：誰用過什麼，會員和作者都讀不到，只能從 list_shared_ranked() 拿到人數。
create table if not exists public.shared_uses (
  shared_id uuid not null references public.shared_strategies (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (shared_id, user_id)
);
create index if not exists shared_uses_user_idx on public.shared_uses (user_id);
-- 從哪一天開始算的（只有一列），網頁要寫出來。重跑不會改
create table if not exists public.shared_uses_since (
  only_row boolean primary key default true check (only_row),
  since timestamptz not null default now()
);
insert into public.shared_uses_since default values on conflict do nothing;
alter table public.shared_uses enable row level security;
alter table public.shared_uses_since enable row level security;
revoke all on public.shared_uses, public.shared_uses_since from anon, authenticated;

-- 記一次「複製」或「加到 K 線圖」。沒登入、作者自己、看不到的策略都不記，也不報錯：不要擋到使用者
create or replace function public.use_shared_strategy(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then return; end if;
  insert into public.shared_uses (shared_id, user_id)
    select s.id, auth.uid()
    from public.shared_strategies s
    join public.profiles p on p.id = s.user_id and not p.disabled
    where s.id = target and s.status = 'public' and s.user_id <> auth.uid()
    on conflict do nothing;
end $$;

-- 公開策略清單，加上順序和人數。sort：'new' 照第一次公開的時間，'used' 照幾個人用過（一樣多的，新的在前面）。
-- 停用或隱藏的會員不算人數，所以灌人數的帳號隱藏掉就會扣回來。
create or replace function public.list_shared_ranked(search text default null, page int default 0, sort text default 'new')
returns table (id uuid, name text, description text, author text, updated_at timestamptz, mine boolean,
               published_at timestamptz, users int, counted_since timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.description, public.public_author_name(p.display_name), s.updated_at,
         coalesce(s.user_id = auth.uid(), false), s.published_at, u.n, (select since from public.shared_uses_since)
  from public.shared_strategies s
  join public.profiles p on p.id = s.user_id and not p.disabled
  cross join lateral (select count(*)::int as n from public.shared_uses x
                      join public.profiles q on q.id = x.user_id and not q.disabled
                      where x.shared_id = s.id) u
  where s.status = 'public'
    and (coalesce(btrim(search), '') = ''
         or position(lower(left(btrim(search), 40)) in lower(s.name || ' ' || s.description)) > 0)
  order by case when sort = 'used' then u.n end desc nulls last, s.published_at desc, s.id
  limit 30 offset least(greatest(coalesce(page, 0), 0), 1000) * 30;
$$;

revoke execute on function public.use_shared_strategy(uuid), public.list_shared_ranked(text, int, text) from public, anon, authenticated;
grant execute on function public.list_shared_ranked(text, int, text) to anon, authenticated;
grant execute on function public.use_shared_strategy(uuid) to authenticated;

commit;

-- 讓網頁的 API 馬上認得新資料表
notify pgrst, 'reload schema';

-- 跑完應該看到一列：策略資料表已就緒
select '策略資料表已就緒' as 結果,
       (select relrowsecurity from pg_class where oid = 'public.strategies'::regclass) as 只有本人能讀,
       (select count(*) from public.strategies) as 目前策略數,
       (select count(*) from public.shared_strategies) as 公開策略數;
