-- 台股選股雷達：警示寄信。
--
-- 要先跑過 schema.sql 和 002_user_docs.sql。用法一樣：SQL Editor 貼上 → Run。
-- 可以重複執行，不會動到既有的資料、金鑰和會員的設定。還沒跑之前網站照常運作，只是看不到寄信開關。
--
-- 注意：跑過 007_mail_strategies.sql 之後如果又重跑這一份，要再跑一次 007，不然策略警示又不會寄。
--
-- 寄信程式 (mailer/send.py，在 GitHub Actions 跑) 不用 service_role / secret key。
-- 它只有一把自己的金鑰，只能呼叫下面三個 mail_* 函式，看得到的只有：
--   有打開寄信、帳號沒停用的會員的信箱、警示、自選清單。改得了的只有寄信進度。
-- 資料庫只存金鑰的雜湊。產生（或換）金鑰：
--   select mailer.new_key();        -- 結果只會出現這一次，貼到 GitHub Secrets 的 MAIL_DB_KEY
-- 一開始只有管理員能用。確定沒問題後開放給所有會員：
--   update mailer.config set open = true;
-- 全部停寄：
--   update mailer.config set key_hash = null;

do $$
begin
  if to_regclass('public.user_docs') is null then
    raise exception '請先跑 supabase/migrations/002_user_docs.sql';
  end if;
end $$;

-- 不在 public 裡，所以網頁的 API 碰不到這些資料表，只能透過最下面的函式
create schema if not exists mailer;
revoke all on schema mailer from public;

create table if not exists mailer.config (
  id boolean primary key default true check (id),
  key_hash bytea,                                   -- 寄信程式的金鑰，只存雜湊；null = 停寄
  open boolean not null default false,              -- false = 只有管理員能用
  daily_cap int not null default 300 check (daily_cap between 1 and 450),  -- Gmail 個人帳號一天 500 封，留一些給重設密碼信
  last_run timestamptz
);
insert into mailer.config (id) values (true) on conflict (id) do nothing;

create table if not exists mailer.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  confirmed_email text,                             -- 按過確認信的信箱；換信箱就要再確認一次
  confirm_token uuid not null default gen_random_uuid() unique,
  confirm_email text,                               -- 確認信寄到哪個信箱
  confirm_sent timestamptz,
  confirm_count int not null default 0,
  off_token uuid not null default gen_random_uuid() unique,   -- 信裡「停止寄信」的連結
  state jsonb not null default '{}',                -- 每個警示上次檢查到哪裡
  done_date date,                                   -- 這個交易日已經處理過
  last_sent timestamptz,
  undo jsonb                                        -- 寄失敗時退回去用
);

create table if not exists mailer.days (
  day date primary key,
  sent int not null default 0
);

revoke all on all tables in schema mailer from public, anon, authenticated;
alter table mailer.config enable row level security;
alter table mailer.members enable row level security;
alter table mailer.days enable row level security;

-- ---------------------------------------------------------------- 只有站長在 SQL Editor 用

create or replace function mailer.new_key() returns text
language plpgsql volatile set search_path = '' as $$
declare
  k text := 'mail_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  update mailer.config set key_hash = sha256(convert_to(k, 'UTF8')) where id;
  return k;
end $$;

-- ---------------------------------------------------------------- 內部

create or replace function mailer.check_key(p_key text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if p_key is null or not exists (
    select 1 from mailer.config where key_hash is not null and key_hash = sha256(convert_to(p_key, 'UTF8'))) then
    raise exception '寄信金鑰不對' using errcode = 'insufficient_privilege';
  end if;
end $$;

create or replace function mailer.today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Taipei')::date $$;

revoke execute on all functions in schema mailer from public, anon, authenticated;

-- ---------------------------------------------------------------- 寄信程式用（要金鑰）

-- 還沒處理的會員。kind = confirm（要先確認信箱）或 digest（可以寄警示）
create or replace function public.mail_due(p_key text, p_date date, p_limit int default 100) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  out jsonb;
begin
  perform mailer.check_key(p_key);
  update mailer.config set last_run = now() where id;   -- Supabase 的 API 不准 update 沒有 where
  select coalesce(jsonb_agg(to_jsonb(q)), '[]') into out from (
    select m.user_id as ref, u.email,
           case when m.confirmed_email = u.email then 'digest' else 'confirm' end as kind,
           case when m.confirmed_email = u.email then m.off_token else m.confirm_token end as token,
           case when m.confirmed_email = u.email then m.state end as state,
           case when m.confirmed_email = u.email then d.data -> 'items' end as items,
           case when m.confirmed_email = u.email then w.codes end as codes
    from mailer.members m
    join auth.users u on u.id = m.user_id
    join public.profiles p on p.id = m.user_id
    left join public.user_docs d on d.user_id = m.user_id and d.kind = 'alerts' and d.key = 'all'
    left join public.watchlists w on w.user_id = m.user_id
    where m.enabled and not p.disabled and u.email is not null
      and ((select c.open from mailer.config c) or p.role = 'admin')
      and case when m.confirmed_email = u.email then m.done_date is null or m.done_date < p_date
               else m.confirm_sent is null or m.confirm_email is distinct from u.email
                    or (m.confirm_count < 3 and m.confirm_sent < now() - interval '7 days') end
    order by m.last_sent nulls first, m.user_id
    limit least(greatest(p_limit, 1), 200)
  ) q;
  return out;
end $$;

-- 寄之前先登記，所以同一天重跑不會寄第二封。回傳 ok / skip（別人處理過了）/ cap（今天寄滿了）
create or replace function public.mail_claim(p_key text, p_ref uuid, p_date date, p_kind text, p_state jsonb default '{}') returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  m mailer.members;
  addr text;
  c int;
begin
  perform mailer.check_key(p_key);
  if p_kind not in ('confirm', 'digest', 'quiet') or p_date is null or p_date > mailer.today() + 1
     or jsonb_typeof(p_state) is distinct from 'object' or length(p_state::text) > 700000 then
    raise exception '參數不對' using errcode = 'check_violation';
  end if;
  select * into m from mailer.members where user_id = p_ref for update;
  if not found or not m.enabled then return 'skip'; end if;    -- 剛剛才關掉的也不寄
  select email into addr from auth.users where id = p_ref;
  if addr is null then return 'skip'; end if;

  if p_kind = 'confirm' then
    if m.confirmed_email = addr or (m.confirm_email = addr and m.confirm_sent > now() - interval '7 days') then return 'skip'; end if;
  elsif m.confirmed_email is distinct from addr or m.done_date >= p_date then
    return 'skip';
  end if;

  if p_kind <> 'quiet' then
    insert into mailer.days as t (day, sent) values (mailer.today(), 1)
      on conflict (day) do update set sent = t.sent + 1
      where t.sent < (select daily_cap from mailer.config)
      returning t.sent into c;
    if c is null then return 'cap'; end if;
  end if;

  if p_kind = 'confirm' then
    update mailer.members set
      undo = jsonb_build_object('kind', 'confirm', 'email', confirm_email, 'sent', confirm_sent, 'count', confirm_count),
      confirm_count = case when confirm_email = addr then confirm_count + 1 else 1 end,
      confirm_email = addr, confirm_sent = now()
      where user_id = p_ref;
  else
    update mailer.members set
      undo = case when p_kind = 'digest' then jsonb_build_object('kind', 'digest', 'state', state, 'done', done_date, 'last', last_sent) end,
      state = p_state, done_date = p_date,
      last_sent = case when p_kind = 'digest' then now() else last_sent end
      where user_id = p_ref;
  end if;
  return 'ok';
end $$;

-- 寄信伺服器明確說沒收：退回登記，下次再試
create or replace function public.mail_release(p_key text, p_ref uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  u jsonb;
begin
  perform mailer.check_key(p_key);
  select undo into u from mailer.members where user_id = p_ref for update;
  if u is null then return; end if;
  if u ->> 'kind' = 'confirm' then
    update mailer.members set confirm_email = u ->> 'email', confirm_sent = (u ->> 'sent')::timestamptz,
      confirm_count = (u ->> 'count')::int, undo = null where user_id = p_ref;
  else
    update mailer.members set state = u -> 'state', done_date = (u ->> 'done')::date,
      last_sent = (u ->> 'last')::timestamptz, undo = null where user_id = p_ref;
  end if;
  update mailer.days set sent = greatest(sent - 1, 0) where day = mailer.today();
end $$;

-- ---------------------------------------------------------------- 會員用

-- 目前的狀態。沒登入也能問，只會知道開放了沒有
create or replace function public.mail_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cfg mailer.config;
  m mailer.members;
  addr text;
  out jsonb;
begin
  select * into cfg from mailer.config;
  out := jsonb_build_object('available', (cfg.open and cfg.key_hash is not null) or public.is_admin());
  if not public.is_active() then return out; end if;
  select * into m from mailer.members where user_id = auth.uid();
  select email into addr from auth.users where id = auth.uid();
  out := out || jsonb_build_object('email', addr, 'on', coalesce(m.enabled, false),
    'confirmed', coalesce(m.confirmed_email = addr, false),
    'confirm_sent', coalesce(m.confirm_email = addr and m.confirm_sent is not null, false),
    'last_sent', m.last_sent);
  if public.is_admin() then
    out := out || jsonb_build_object('admin', jsonb_build_object('key', cfg.key_hash is not null, 'open', cfg.open,
      'last_run', cfg.last_run, 'cap', cfg.daily_cap,
      'sent_today', coalesce((select sent from mailer.days where day = mailer.today()), 0),
      'members', (select count(*) from mailer.members where enabled)));
  end if;
  return out;
end $$;

create or replace function public.mail_set(p_on boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.is_active() then
    raise exception '請先登入' using errcode = 'insufficient_privilege';
  end if;
  if not coalesce(p_on, false) then
    update mailer.members set enabled = false where user_id = auth.uid();
    return;
  end if;
  if not ((select open from mailer.config) or public.is_admin()) then
    raise exception '寄信功能還沒開放' using errcode = 'insufficient_privilege';
  end if;
  insert into mailer.members as m (user_id, enabled) values (auth.uid(), true)
    on conflict (user_id) do update set enabled = true, state = '{}'   -- 重新打開就從現在算起
    where not m.enabled;
end $$;

-- 信裡的連結用，不用登入。連結上的代碼每人不同、猜不到，也只能做這一件事
create or replace function public.mail_confirm(p_token uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  update mailer.members m set confirmed_email = u.email, confirm_token = gen_random_uuid(), confirm_count = 0
    from auth.users u
    where u.id = m.user_id and m.confirm_token = p_token and m.enabled
      and m.confirm_email = u.email and m.confirm_sent > now() - interval '30 days';
  return found;
end $$;

create or replace function public.mail_off(p_token uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  update mailer.members set enabled = false where off_token = p_token;
  return found;
end $$;

-- ---------------------------------------------------------------- 誰能呼叫

revoke execute on function
  public.mail_due(text, date, int), public.mail_claim(text, uuid, date, text, jsonb), public.mail_release(text, uuid),
  public.mail_status(), public.mail_set(boolean), public.mail_confirm(uuid), public.mail_off(uuid)
  from public, anon, authenticated;
grant execute on function
  public.mail_due(text, date, int), public.mail_claim(text, uuid, date, text, jsonb), public.mail_release(text, uuid)
  to anon;
grant execute on function public.mail_set(boolean) to authenticated;
grant execute on function public.mail_status(), public.mail_confirm(uuid), public.mail_off(uuid) to anon, authenticated;
