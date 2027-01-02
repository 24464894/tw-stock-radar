-- 尋牛 TradeNiu：交流區（會員曬單、留言、檢舉、封鎖，和站長的管理）。
--
-- 用法：Supabase 的 SQL Editor → New query → 整份貼上 → Run。
-- 要先跑過 supabase/schema.sql（會員帳號）。可以重複執行，不會刪掉或改到既有的資料。
-- 還沒跑之前網站照常運作，交流區那一頁會寫「還沒開放」。
-- 整份包在一個交易裡：中間有任何一步失敗就全部不算數。
--
-- 權限設計 (Row Level Security)：
--   * 六張表都不開放直接讀寫，只能走下面的函式。沒登入的人只能讀，不能寫。
--   * 會員只能刪自己的貼文和留言。貼出後不能改內容，避免先貼正常的、有人留言後再換成廣告。
--   * 對外只有顯示名稱和一個五碼的識別碼，不會回傳 Email 或會員編號。
--   * 網站沒辦法核對真的買賣，所以沒有「已驗證」這種欄位；source 只是說數字從哪裡帶進來。
--   * 停用、隱藏、被禁止發言的人，貼文和留言會一起藏起來，他們的檢舉也不算。管理後台按「隱藏」就是停用。
--   * 沒有價格、付款、訂閱或分潤的欄位。免費分享跟收費薦股在法規上差很多，加之前先問律師。
--
-- 上限：註冊滿一天才能發言；每人每天 5 篇貼文、30 則留言、20 次檢舉；三個會員檢舉就先隱藏，等站長看。

begin;

do $$ begin
  if to_regprocedure('public.is_active()') is null then
    raise exception '請先執行 supabase/schema.sql（會員帳號），再執行這一份';
  end if;
end $$;

-- ---------------------------------------------------------------- 資料表

create table if not exists public.community_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  code text not null check (code ~ '^[0-9][0-9A-Z]{3,7}$'),                    -- 只收台股
  source text not null check (source in ('holdings', 'paper', 'manual')),      -- 我的持股、模擬交易、自己填
  state text not null check (state in ('open', 'closed')),                     -- 還持有、已賣出
  day date not null check (day >= '1990-01-01'),                               -- 報酬率算到哪一天；已賣出是賣出那天
  days int check (days between 0 and 20000),                                   -- 持有幾天，不知道就空白
  ret numeric(9, 2) not null check (ret between -100 and 10000),               -- 報酬率 %
  cost numeric(14, 4) check (cost > 0 and cost <= 1000000),                    -- 以下三個作者勾了才有
  price numeric(14, 4) check (price > 0 and price <= 1000000),
  qty bigint check (qty between 1 and 1000000000),
  body text not null default '' check (char_length(body) <= 500),
  status text not null default 'public' check (status in ('public', 'hidden', 'removed')),   -- hidden：檢舉太多先藏起來
  cleared boolean not null default false,                                      -- 站長看過沒問題，之後不再自動隱藏
  removed_reason text check (char_length(removed_reason) <= 200),
  created_at timestamptz not null default now(),
  check ((cost is null) = (price is null)),
  -- 有寫價格的話，報酬率要對得起來（賣出要扣手續費和稅，所以可以低一點）
  check (cost is null or ret between (price / cost - 1) * 100 - 10 and (price / cost - 1) * 100 + 0.5)
);
create index if not exists community_posts_recent_idx on public.community_posts (created_at desc);
create index if not exists community_posts_code_idx on public.community_posts (code, created_at desc);
create index if not exists community_posts_user_idx on public.community_posts (user_id, created_at desc);

create table if not exists public.community_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.community_posts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  status text not null default 'public' check (status in ('public', 'hidden', 'removed')),
  cleared boolean not null default false,
  removed_reason text check (char_length(removed_reason) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists community_comments_post_idx on public.community_comments (post_id, created_at);
create index if not exists community_comments_user_idx on public.community_comments (user_id, created_at desc);

create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  post_id uuid references public.community_posts (id) on delete cascade,
  comment_id uuid references public.community_comments (id) on delete cascade,
  reporter uuid not null references auth.users (id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 1 and 300),
  created_at timestamptz not null default now(),
  check (num_nonnulls(post_id, comment_id) = 1),
  unique (post_id, reporter),
  unique (comment_id, reporter)
);

create table if not exists public.community_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  blocked uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, blocked)
);

-- 每天用了幾次。跟貼文分開記，刪掉重貼才不會繞過上限
create table if not exists public.community_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  posts int not null default 0,
  comments int not null default 0,
  reports int not null default 0,
  primary key (user_id, day)
);

create table if not exists public.community_bans (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reason text check (char_length(reason) <= 200),
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['community_posts', 'community_comments', 'community_reports', 'community_blocks', 'community_usage', 'community_bans'] loop
    execute format('alter table public.%I enable row level security', t);      -- 沒有任何 policy：直接讀寫一律拒絕
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- 小工具（不開放給網頁呼叫）

create or replace function public.community_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Taipei')::date $$;

/* 整理文字：拿掉看不見的字和倒寫控制字元，太多空行併成一行 */
create or replace function public.community_tidy(raw text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(regexp_replace(replace(coalesce(raw, ''), E'\r', ''),
    '[\u0001-\u0008\u000b-\u001f\u007f\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]', '', 'g'), '\n[ \t\n]*\n[ \t\n]*\n', E'\n\n', 'g'), E' \t\n');
$$;

/* 不能放的東西：網址、聯絡方式、保證獲利這類字。沒問題回傳 null。擋不完，擋不到的靠檢舉。
   「群」後面接創、聯、光…的是股票名稱（群創、群聯、群光），不算。
   a 是統一全形半形、改小寫的原文；b 再拿掉所有空白，「L I N E」這種寫法也看得出來 */
create or replace function public.community_problem(raw text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  a text := lower(normalize(public.community_tidy(raw), NFKC));
  b text := regexp_replace(lower(normalize(public.community_tidy(raw), NFKC)), '\s', '', 'g');
begin
  if b ~ 'https?:|://|www\.|(line|t|telegram|wa|fb|m)\.me/|lin\.ee|bit\.ly|reurl|tinyurl|pse\.is|goo\.gl|dsc\.gg'
     or a ~ '[a-z0-9-]{2,}\.(com|net|org|tw|cc|me|io|ee|gg|co|app|xyz|top|vip|club|shop|store|site|online|info|link|ly|tv|hk|cn|biz|pro|live|life|fun|icu|dev|ai)([^a-z0-9]|$)' then
    return '不能放網址';
  end if;
  if a ~ '@\s?[a-z0-9._-]*[a-z]'                                                                -- Email、@帳號
     or b ~ '(^|[^a-z])line(id|群|帳號|社群|官方|好友|搜|@|:|=)|(加|\+|私|敲)(我|我的|個|一下|老師|助理|小編|小幫手|官方)*(line|賴|瀨)|(搜|搜尋|找)(我|我的|官方)*line|(賴|瀨)(群|id|:|帳號)|line賴'
     or b ~ 'telegram|電報群|紙飛機|whatsapp|wechat|weixin|微信|discord|(加|\+)(微|v信|vx)|私訊|私聊|密我|加好友'
     or b ~ '(加入|進|入|拉|開|免費|會員|收費|vip|投資|飆股|交流)群(?![創聯光益電環翊登運])|群組(連結|id)|(搜尋|追蹤|看)(我|我的)(ig|fb|臉書|粉專|頻道)|(^|[^a-z])(ig|fb)(:|@|=)'
     or b ~ '(^|[^0-9])(\+?886-?|0)9[0-9]{2}-?[0-9]{3}-?[0-9]{3}([^0-9]|$)' then
    return '不能放聯絡方式或群組';
  end if;
  if b ~ '(?<!(不|沒|無|非|沒有))保證(獲利|賺|回本|漲|報酬)|(?<!(不|沒|無|非|沒有))穩賺|包賺|必賺|零風險|代操|帶單|報明牌|免費飆股|飆股推薦|(內線|內幕)消息|(?<!not)(?<!no)guaranteed?(profit|return|gain|win)|risk-?freeprofit' then
    return '不能寫保證獲利、代操、帶單這類內容';
  end if;
  return null;
end $$;

/* 對外的名字。沒取名、像 Email、藏了聯絡方式、或冒充站長的，一律顯示「匿名會員」 */
create or replace function public.community_name(raw text, staff boolean) returns text
language sql immutable set search_path = '' as $$
  select case
    when public.community_tidy(raw) = '' or raw ~ '[@＠]' or public.community_problem(raw) is not null then '匿名會員'
    when not staff and lower(regexp_replace(normalize(public.community_tidy(raw), NFKC), '\s', '', 'g')) ~ '站長|管理員|管理者|版主|官方|客服|尋牛|tradeniu|admin|official' then '匿名會員'
    else left(regexp_replace(public.community_tidy(raw), '\s+', ' ', 'g'), 40) end;
$$;

/* 五碼識別碼：同名的人分得出來，也看得出是不是同一個人。倒推不回會員編號 */
create or replace function public.community_tag(uid uuid) returns text
language sql immutable set search_path = '' as $$ select upper(left(md5('tradeniu:' || uid::text), 5)) $$;

/* 這個人的東西現在要不要藏起來：停用、被禁止發言、或目前登入的人封鎖了他 */
create or replace function public.community_author_hidden(uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles p where p.id = uid and p.disabled)
      or exists (select 1 from public.community_bans b where b.user_id = uid)
      or exists (select 1 from public.community_blocks k where k.user_id = auth.uid() and k.blocked = uid);
$$;

/* 給看得到的人（站長、作者自己）看的狀態：本來公開，但作者被停用、隱藏或禁止發言，別人其實看不到，就寫 author */
create or replace function public.community_shown(status text, uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case when $1 = 'public' and (exists (select 1 from public.profiles p where p.id = $2 and p.disabled)
                                      or exists (select 1 from public.community_bans b where b.user_id = $2)) then 'author' else $1 end;
$$;

/* 能不能發言。不能就回傳原因：login 沒登入、banned 被禁止、new 註冊不到一天 */
create or replace function public.community_why_not() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not public.is_active() then 'login'
    when exists (select 1 from public.community_bans where user_id = auth.uid()) then 'banned'
    when not public.is_admin() and (select created_at from public.profiles where id = auth.uid()) > now() - interval '1 day' then 'new' end;
$$;

create or replace function public.community_must_speak() returns void
language plpgsql stable security definer set search_path = '' as $$
declare why text := public.community_why_not();
begin
  if why = 'login' then raise exception '請先登入' using errcode = 'insufficient_privilege'; end if;
  if why = 'banned' then raise exception '你目前不能在交流區發言，有疑問請寫信給站長' using errcode = 'insufficient_privilege'; end if;
  if why = 'new' then raise exception '註冊滿一天才能發言，這是為了擋詐騙帳號' using errcode = 'insufficient_privilege'; end if;
end $$;

/* 今天的次數加一。超過就丟錯，整個動作都不算 */
create or replace function public.community_use(what text) returns void
language plpgsql security definer set search_path = '' as $$
declare u public.community_usage;
begin
  insert into public.community_usage as t (user_id, day, posts, comments, reports)
    values (auth.uid(), public.community_today(), (what = 'post')::int, (what = 'comment')::int, (what = 'report')::int)
    on conflict (user_id, day) do update
      set posts = t.posts + excluded.posts, comments = t.comments + excluded.comments, reports = t.reports + excluded.reports
    returning * into u;
  if u.posts > 5 then raise exception '今天已經貼了 5 篇，明天再來' using errcode = 'check_violation'; end if;
  if u.comments > 30 then raise exception '今天已經留了 30 則言，明天再來' using errcode = 'check_violation'; end if;
  if u.reports > 20 then raise exception '今天檢舉太多次了，請明天再試' using errcode = 'check_violation'; end if;
end $$;

-- ---------------------------------------------------------------- 讀

/* 貼文清單，沒登入也能看，一頁 20 篇，新的在前面。
   p_code 只看一檔股票；p_mine 只看自己的（包含被隱藏、被下架的）；p_id 只看一篇 */
create or replace function public.community_list(p_code text default null, p_mine boolean default false, p_page int default 0, p_id uuid default null)
returns table (id uuid, code text, source text, state text, day date, days int, ret numeric, cost numeric, price numeric, qty bigint, body text,
               author text, tag text, staff boolean, mine boolean, comments int, status text, removed_reason text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.id, s.code, s.source, s.state, s.day, s.days, s.ret, s.cost, s.price, s.qty, s.body,
         public.community_name(p.display_name, p.role = 'admin'), public.community_tag(s.user_id), p.role = 'admin', coalesce(s.user_id = auth.uid(), false),
         (select count(*) from public.community_comments c where c.post_id = s.id and c.status = 'public' and not public.community_author_hidden(c.user_id))::int,
         public.community_shown(s.status, s.user_id), s.removed_reason, s.created_at
  from public.community_posts s
  join public.profiles p on p.id = s.user_id
  where (p_id is null or s.id = p_id)
    and (p_code is null or s.code = p_code)
    and (not coalesce(p_mine, false) or s.user_id = auth.uid())
    and case when (coalesce(p_mine, false) or p_id is not null) and s.user_id = auth.uid() then (select public.is_active())
             when p_id is not null and (select public.is_admin()) then true
             else s.status = 'public' and not public.community_author_hidden(s.user_id) end
  order by s.created_at desc, s.id
  limit 20 offset least(greatest(coalesce(p_page, 0), 0), 500) * 20;
$$;

/* 一篇貼文底下的留言，舊的在前面。看不到貼文的人也看不到留言 */
create or replace function public.community_thread(p_post uuid)
returns table (id uuid, body text, author text, tag text, staff boolean, mine boolean, status text, removed_reason text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.body, public.community_name(p.display_name, p.role = 'admin'), public.community_tag(c.user_id), p.role = 'admin',
         coalesce(c.user_id = auth.uid(), false), public.community_shown(c.status, c.user_id), c.removed_reason, c.created_at
  from public.community_comments c
  join public.profiles p on p.id = c.user_id
  where c.post_id = p_post
    and exists (select 1 from public.community_list(null, false, 0, p_post))
    and case when c.user_id = auth.uid() then (select public.is_active())
             when (select public.is_admin()) then true
             else c.status = 'public' and not public.community_author_hidden(c.user_id) end
  order by c.created_at, c.id
  limit 300;
$$;

/* 我現在能不能發言、今天還剩幾次、別人會看到什麼名字 */
create or replace function public.community_me()
returns table (why text, reason text, name text, tag text, posts_left int, comments_left int)
language sql stable security definer set search_path = '' as $$
  select public.community_why_not(), (select b.reason from public.community_bans b where b.user_id = p.id),
         public.community_name(p.display_name, p.role = 'admin'), public.community_tag(p.id),
         greatest(5 - coalesce(u.posts, 0), 0), greatest(30 - coalesce(u.comments, 0), 0)
  from public.profiles p
  left join public.community_usage u on u.user_id = p.id and u.day = public.community_today()
  where p.id = auth.uid() and not p.disabled;
$$;

-- ---------------------------------------------------------------- 寫

create or replace function public.community_post(p_code text, p_source text, p_state text, p_day date, p_days int, p_ret numeric,
  p_cost numeric default null, p_price numeric default null, p_qty bigint default null, p_body text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  words text := public.community_tidy(p_body);
  bad text;
  result uuid;
begin
  perform public.community_must_speak();
  if char_length(words) > 500 then raise exception '想法最多 500 個字' using errcode = 'check_violation'; end if;
  bad := public.community_problem(words);
  if bad is not null then raise exception '%', bad using errcode = 'check_violation'; end if;
  if p_day > public.community_today() then raise exception '日期不能是以後' using errcode = 'check_violation'; end if;
  perform public.community_use('post');
  if exists (select 1 from public.community_posts s where s.user_id = auth.uid() and s.created_at > now() - interval '1 day'
             and ((s.code = p_code and s.source = p_source and s.state = p_state and s.day = p_day and s.ret = round(p_ret, 2)) or (words <> '' and s.body = words))) then
    raise exception '今天已經貼過一樣的了' using errcode = 'check_violation';
  end if;
  insert into public.community_posts (user_id, code, source, state, day, days, ret, cost, price, qty, body)
    values (auth.uid(), p_code, p_source, p_state, p_day, p_days, p_ret, p_cost, p_price, p_qty, words)
    returning id into result;
  return result;
end $$;

create or replace function public.community_comment(p_post uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  words text := public.community_tidy(p_body);
  bad text;
  result uuid;
begin
  perform public.community_must_speak();
  if char_length(words) not between 1 and 300 then raise exception '留言要有內容，最多 300 個字' using errcode = 'check_violation'; end if;
  bad := public.community_problem(words);
  if bad is not null then raise exception '%', bad using errcode = 'check_violation'; end if;
  -- 作者封鎖了我，也不能再留言
  if not exists (select 1 from public.community_posts s where s.id = p_post and s.status = 'public' and not public.community_author_hidden(s.user_id)
                 and not exists (select 1 from public.community_blocks k where k.user_id = s.user_id and k.blocked = auth.uid())) then
    raise exception '這篇貼文現在不能留言' using errcode = 'no_data_found';
  end if;
  perform public.community_use('comment');
  if (select count(*) from public.community_comments c where c.post_id = p_post) >= 300 then
    raise exception '這篇的留言已經滿了' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.community_comments c where c.user_id = auth.uid() and c.body = words and c.created_at > now() - interval '1 day' and char_length(words) > 10) then
    raise exception '今天已經貼過一樣的了' using errcode = 'check_violation';
  end if;
  insert into public.community_comments (post_id, user_id, body) values (p_post, auth.uid(), words) returning id into result;
  return result;
end $$;

/* 只刪得掉自己的。p_kind：post 或 comment */
create or replace function public.community_delete(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception '請先登入' using errcode = 'insufficient_privilege'; end if;
  if p_kind = 'post' then delete from public.community_posts where id = p_id and user_id = auth.uid();
  else delete from public.community_comments where id = p_id and user_id = auth.uid(); end if;
  if not found then raise exception '找不到這則內容' using errcode = 'no_data_found'; end if;
end $$;

/* 找出這則是誰寫的，順便確定目前的人看得到它（不開放給網頁呼叫） */
create or replace function public.community_owner(p_kind text, p_id uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare who uuid;
begin
  if not public.is_active() then raise exception '請先登入' using errcode = 'insufficient_privilege'; end if;
  if p_kind = 'post' then select user_id into who from public.community_posts where id = p_id and (status = 'public' or public.is_admin());
  else select user_id into who from public.community_comments where id = p_id and (status = 'public' or public.is_admin()); end if;
  if who is null then raise exception '找不到這則內容' using errcode = 'no_data_found'; end if;
  return who;
end $$;

create or replace function public.community_report(p_kind text, p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if public.community_owner(p_kind, p_id) = auth.uid() then raise exception '不用檢舉自己的，直接刪掉就好' using errcode = 'check_violation'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 1 and 300 then raise exception '請寫檢舉原因，最多 300 個字' using errcode = 'check_violation'; end if;
  perform public.community_use('report');
  if p_kind = 'post' then
    insert into public.community_reports (post_id, reporter, reason) values (p_id, auth.uid(), btrim(p_reason))
      on conflict (post_id, reporter) do update set reason = excluded.reason, created_at = now();
  else
    insert into public.community_reports (comment_id, reporter, reason) values (p_id, auth.uid(), btrim(p_reason))
      on conflict (comment_id, reporter) do update set reason = excluded.reason, created_at = now();
  end if;
  -- 三個不同的人檢舉就先藏起來。剛註冊的、被禁止發言的不算，免得有人開新帳號來洗
  select count(*) into n from public.community_reports r join public.profiles p on p.id = r.reporter
    where (r.post_id = p_id or r.comment_id = p_id) and not p.disabled and p.created_at <= now() - interval '1 day'
      and not exists (select 1 from public.community_bans b where b.user_id = r.reporter);
  if n >= 3 then
    if p_kind = 'post' then update public.community_posts set status = 'hidden' where id = p_id and status = 'public' and not cleared;
    else update public.community_comments set status = 'hidden' where id = p_id and status = 'public' and not cleared; end if;
  end if;
end $$;

/* 封鎖寫這則的人：我看不到他，他也不能在我的貼文留言。他不會收到通知 */
create or replace function public.community_block(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare who uuid := public.community_owner(p_kind, p_id);
begin
  if who = auth.uid() then raise exception '不能封鎖自己' using errcode = 'check_violation'; end if;
  if (select count(*) from public.community_blocks where user_id = auth.uid()) >= 500 then raise exception '最多封鎖 500 個人' using errcode = 'check_violation'; end if;
  insert into public.community_blocks (user_id, blocked) values (auth.uid(), who) on conflict do nothing;
end $$;
create or replace function public.community_blocked() returns table (id uuid, name text, tag text, created_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select k.id, public.community_name(p.display_name, p.role = 'admin'), public.community_tag(k.blocked), k.created_at
  from public.community_blocks k join public.profiles p on p.id = k.blocked
  where k.user_id = auth.uid() and (select public.is_active()) order by k.created_at desc;
$$;
create or replace function public.community_unblock(p_id uuid) returns void
language sql security definer set search_path = '' as $$ delete from public.community_blocks where id = p_id and user_id = auth.uid(); $$;

-- ---------------------------------------------------------------- 站長

/* 被檢舉、被隱藏、已下架的貼文和留言，等著處理的在前面。不會說是誰檢舉的。
   作者已經被停用或隱藏的不列：那些早就沒有人看得到，恢復帳號後會再出現 */
create or replace function public.admin_community()
returns table (kind text, id uuid, post_id uuid, code text, body text, author text, tag text, author_email text, banned boolean,
               status text, removed_reason text, report_count int, reasons text[], created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '需要管理員權限' using errcode = 'insufficient_privilege'; end if;
  return query
    select x.kind, x.id, x.post_id, x.code, x.body, public.community_name(p.display_name, p.role = 'admin'), public.community_tag(x.user_id), p.email,
           exists (select 1 from public.community_bans b where b.user_id = x.user_id), x.status, x.removed_reason, coalesce(r.n, 0)::int, coalesce(r.why, '{}'), x.created_at
    from (select 'post'::text as kind, s.id, s.id as post_id, s.code, s.body, s.user_id, s.status, s.removed_reason, s.created_at from public.community_posts s
          union all
          select 'comment', c.id, c.post_id, s.code, c.body, c.user_id, c.status, c.removed_reason, c.created_at from public.community_comments c join public.community_posts s on s.id = c.post_id) x
    join public.profiles p on p.id = x.user_id
    left join lateral (select count(*) as n, (array_agg(y.reason order by y.created_at desc))[1:20] as why
                       from public.community_reports y where y.post_id = x.id or y.comment_id = x.id) r on true
    where (r.n > 0 or x.status <> 'public') and not p.disabled
    order by (x.status <> 'removed') desc, r.n desc, x.created_at desc
    limit 200;
end $$;

/* p_removed：true 下架；false 恢復，清掉檢舉，之後不再自動隱藏 */
create or replace function public.admin_community_set(p_kind text, p_id uuid, p_removed boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  why text := case when p_removed then nullif(left(btrim(coalesce(p_reason, '')), 200), '') end;
  now_is text := case when p_removed then 'removed' else 'public' end;
begin
  if not public.is_admin() then raise exception '需要管理員權限' using errcode = 'insufficient_privilege'; end if;
  if p_kind = 'post' then update public.community_posts set status = now_is, removed_reason = why, cleared = not p_removed where id = p_id;
  else update public.community_comments set status = now_is, removed_reason = why, cleared = not p_removed where id = p_id; end if;
  if not found then raise exception '找不到這則內容' using errcode = 'no_data_found'; end if;
  if not p_removed then delete from public.community_reports where post_id = p_id or comment_id = p_id; end if;
end $$;

/* 禁止寫這則的人發言，他的貼文和留言會一起藏起來。帳號的其他功能照常 */
create or replace function public.admin_community_ban(p_kind text, p_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare who uuid;
begin
  if not public.is_admin() then raise exception '需要管理員權限' using errcode = 'insufficient_privilege'; end if;
  who := public.community_owner(p_kind, p_id);
  if exists (select 1 from public.profiles where id = who and role = 'admin') then raise exception '不能禁止管理員發言' using errcode = 'check_violation'; end if;
  insert into public.community_bans (user_id, reason) values (who, nullif(left(btrim(coalesce(p_reason, '')), 200), ''))
    on conflict (user_id) do update set reason = excluded.reason;
end $$;
create or replace function public.admin_community_banned() returns table (id uuid, name text, tag text, email text, reason text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '需要管理員權限' using errcode = 'insufficient_privilege'; end if;
  return query select b.user_id, public.community_name(p.display_name, false), public.community_tag(b.user_id), p.email, b.reason, b.created_at
    from public.community_bans b join public.profiles p on p.id = b.user_id order by b.created_at desc;
end $$;
create or replace function public.admin_community_unban(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '需要管理員權限' using errcode = 'insufficient_privilege'; end if;
  delete from public.community_bans where user_id = p_id;
end $$;

-- ---------------------------------------------------------------- 誰能呼叫

do $$
declare f regprocedure;
begin
  -- 先全部收回，再開放需要的
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname like 'community\_%' or p.proname like 'admin\_community%') loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.community_list(text, boolean, int, uuid)', 'public.community_thread(uuid)']::regprocedure[] loop
    execute format('grant execute on function %s to anon, authenticated', f);      -- 沒登入也能看
  end loop;
  foreach f in array array['public.community_me()', 'public.community_post(text, text, text, date, int, numeric, numeric, numeric, bigint, text)',
    'public.community_comment(uuid, text)', 'public.community_delete(text, uuid)', 'public.community_report(text, uuid, text)', 'public.community_block(text, uuid)',
    'public.community_blocked()', 'public.community_unblock(uuid)', 'public.admin_community()', 'public.admin_community_set(text, uuid, boolean, text)',
    'public.admin_community_ban(text, uuid, text)', 'public.admin_community_banned()', 'public.admin_community_unban(uuid)']::regprocedure[] loop
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

commit;

-- 讓網頁的 API 馬上認得新函式
notify pgrst, 'reload schema';

-- 跑完會看到這一行
select '交流區已就緒' as 結果;
