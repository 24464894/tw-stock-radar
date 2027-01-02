-- 尋牛 TradeNiu：公開策略和公開指標的排行（最多人用、最新）。
--
-- 用法：Supabase 的 SQL Editor → New query → 整份貼上 → Run。
-- 要先跑過 supabase/schema.sql 和 supabase/strategies.sql。可以重複執行，不會刪掉或改到既有的會員、策略和人數。
-- 還沒跑之前，公開策略頁照常運作，只是沒有「最多人用」。「回測表現」不靠這一份。
--
-- 這一份只新增東西，不改原本的資料表：
--   * shared_uses        誰用過哪一個公開策略。登入的會員按「複製到我的策略」或「加到 K 線圖」才記一筆，一個人只算一次，作者自己不算。
--   * shared_uses_since  從哪一天開始算的。人數從跑這一份的時候開始，以前的複製沒有紀錄，補不回來。
--   * 兩個函式：use_shared_strategy 記一筆，list_shared_ranked 照順序列出來。
-- 刪掉帳號或取消公開，那些紀錄也一起刪掉。停用或隱藏的會員不算。
--
-- 這一份跟 strategies.sql 裡的內容一樣，給已經跑過那一份的資料庫用。

begin;

do $$ begin
  if to_regclass('public.shared_strategies') is null or to_regprocedure('public.is_active()') is null then
    raise exception '請先執行 supabase/schema.sql 和 supabase/strategies.sql，再執行這一份';
  end if;
end $$;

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

-- 讓網頁的 API 馬上認得新函式
notify pgrst, 'reload schema';

-- 跑完應該看到一列：排行已就緒
select '排行已就緒' as 結果, (select since from public.shared_uses_since) as 從什麼時候開始算,
       (select count(*) from public.shared_uses) as 目前幾筆, (select count(*) from public.list_shared_ranked()) as 第一頁幾個;
