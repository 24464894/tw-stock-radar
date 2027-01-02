-- 尋牛 TradeNiu：每晚自選日報信。
--
-- 用法：Supabase 的 SQL Editor → New query → 整份貼上 → Run。
-- 要先跑過 schema.sql 和 005_alert_mail.sql。可以重複執行，不會動到既有的會員、警示寄信的設定和金鑰。
-- 還沒跑之前，網站和警示信照常，只是看不到日報的開關。
--
-- 這一份只新增東西，不改原本的資料表和函式：
--   * mailer.daily          誰打開了日報、寄到哪一天。每個會員都要自己打開，預設沒有人會收到。
--   * mailer.daily_config   最多幾個人可以收日報（seats，預設 150）。
--   * 兩個內部的小函式，和 mail_daily_ 開頭的七個函式：寄信程式用三個（要金鑰），網站用四個。
--
-- 寄信程式多看得到的，只有打開日報的會員的信箱和自選清單。看不到持股。
-- 每天的寄信上限跟警示信共用 (mailer.config.daily_cap)，日報最多用到三分之二，剩下的留給警示信。
-- 換成可以寄更多封的寄信服務以後，要讓更多人收：
--   update mailer.daily_config set seats = 500 where id;

begin;

do $$
begin
  if to_regclass('mailer.members') is null or to_regprocedure('mailer.check_key(text)') is null then
    raise exception '請先跑 supabase/schema.sql 和 supabase/migrations/005_alert_mail.sql';
  end if;
end $$;

create table if not exists mailer.daily_config (
  id boolean primary key default true check (id),
  seats int not null default 150 check (seats between 0 and 100000)
);
insert into mailer.daily_config (id) values (true) on conflict (id) do nothing;

-- 信箱確認過沒有，跟警示信共用 mailer.members.confirmed_email：同一個信箱只要確認一次
create table if not exists mailer.daily (
  user_id uuid primary key references auth.users (id) on delete cascade,
  enabled boolean not null default false,
  enabled_at timestamptz not null default now(),
  confirm_token uuid not null default gen_random_uuid() unique,
  confirm_email text,
  confirm_sent timestamptz,
  confirm_count int not null default 0,
  off_token uuid not null default gen_random_uuid() unique,   -- 信裡「停止日報」的連結
  state jsonb not null default '{}',                -- 公告寄到哪一則
  done_date date,                                   -- 這個交易日已經寄過
  last_sent timestamptz,
  undo jsonb                                        -- 寄失敗時退回去用
);

revoke all on mailer.daily, mailer.daily_config from public, anon, authenticated;
alter table mailer.daily enable row level security;
alter table mailer.daily_config enable row level security;

-- ---------------------------------------------------------------- 內部

-- 有幾個人佔了名額。打開後一直沒有確認信箱的，過七天就不算，免得名額被佔住
create or replace function mailer.daily_taken(p_except uuid default null) returns int
language sql stable set search_path = '' as $$
  select count(*)::int
  from mailer.daily d
  join auth.users u on u.id = d.user_id
  join public.profiles p on p.id = d.user_id
  left join mailer.members m on m.user_id = d.user_id
  where d.enabled and not p.disabled and d.user_id is distinct from p_except
    and (m.confirmed_email = u.email or d.enabled_at > now() - interval '7 days');
$$;

-- 警示信那邊正在請這個會員確認同一個信箱，日報就不用再寄一封確認信
create or replace function mailer.alert_is_confirming(m mailer.members, p_email text) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(m.enabled and m.confirm_email = p_email and m.confirm_sent > now() - interval '7 days', false);
$$;

revoke execute on function mailer.daily_taken(uuid), mailer.alert_is_confirming(mailer.members, text) from public, anon, authenticated;

-- ---------------------------------------------------------------- 寄信程式用（要金鑰）

-- 這個交易日還沒寄日報的會員。kind = confirm（要先確認信箱）或 daily。上次沒輪到的排前面
create or replace function public.mail_daily_due(p_key text, p_date date, p_limit int default 1000) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  out jsonb;
begin
  perform mailer.check_key(p_key);
  select coalesce(jsonb_agg(to_jsonb(q)), '[]') into out from (
    select d.user_id as ref, u.email,
           case when m.confirmed_email = u.email then 'daily' else 'confirm' end as kind,
           case when m.confirmed_email = u.email then d.off_token else d.confirm_token end as token,
           case when m.confirmed_email = u.email then d.state end as state,
           case when m.confirmed_email = u.email then w.codes end as codes
    from mailer.daily d
    join auth.users u on u.id = d.user_id
    join public.profiles p on p.id = d.user_id
    left join mailer.members m on m.user_id = d.user_id
    left join public.watchlists w on w.user_id = d.user_id
    where d.enabled and not p.disabled and u.email is not null
      and ((select c.open from mailer.config c) or p.role = 'admin')
      and case when m.confirmed_email = u.email then d.done_date is null or d.done_date < p_date
               else not mailer.alert_is_confirming(m, u.email)
                    and (d.confirm_sent is null or d.confirm_email is distinct from u.email
                         or (d.confirm_count < 3 and d.confirm_sent < now() - interval '7 days')) end
    order by d.last_sent nulls first, d.enabled_at, d.user_id
    limit least(greatest(p_limit, 1), 1000)
  ) q;
  return out;
end $$;

-- 寄之前先登記，所以同一天重跑不會寄第二封。
-- p_kind：confirm 確認信；alone 單獨一封日報；with 放在警示信裡一起寄，不另外算一封。
-- 回傳 ok / skip（處理過了，或剛剛才關掉）/ cap（今天留給日報的額度用完了）
create or replace function public.mail_daily_claim(p_key text, p_ref uuid, p_date date, p_kind text, p_state jsonb default '{}') returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  d mailer.daily;
  m mailer.members;
  addr text;
  c int;
begin
  perform mailer.check_key(p_key);
  if p_kind is null or p_kind not in ('confirm', 'alone', 'with') or p_date is null or p_date > mailer.today() + 1
     or jsonb_typeof(p_state) is distinct from 'object' or length(p_state::text) > 2000 then
    raise exception '參數不對' using errcode = 'check_violation';
  end if;
  select * into d from mailer.daily where user_id = p_ref for update;
  if not found or not d.enabled then return 'skip'; end if;
  select email into addr from auth.users where id = p_ref;
  if addr is null then return 'skip'; end if;
  select * into m from mailer.members where user_id = p_ref;

  if p_kind = 'confirm' then
    if m.confirmed_email = addr or mailer.alert_is_confirming(m, addr)
       or (d.confirm_email = addr and d.confirm_sent > now() - interval '7 days') then return 'skip'; end if;
  elsif m.confirmed_email is distinct from addr or d.done_date >= p_date then
    return 'skip';
  end if;

  if p_kind <> 'with' then
    insert into mailer.days as t (day, sent) values (mailer.today(), 1)
      on conflict (day) do update set sent = t.sent + 1
      where t.sent < (select daily_cap - daily_cap / 3 from mailer.config)
      returning t.sent into c;
    if c is null then return 'cap'; end if;
  end if;

  if p_kind = 'confirm' then
    update mailer.daily set
      undo = jsonb_build_object('kind', p_kind, 'email', confirm_email, 'sent', confirm_sent, 'count', confirm_count),
      confirm_count = case when confirm_email = addr then confirm_count + 1 else 1 end,
      confirm_email = addr, confirm_sent = now()
      where user_id = p_ref;
  else
    update mailer.daily set
      undo = jsonb_build_object('kind', p_kind, 'state', state, 'done', done_date, 'last', last_sent),
      state = p_state, done_date = p_date, last_sent = now()
      where user_id = p_ref;
  end if;
  return 'ok';
end $$;

-- 寄信伺服器明確說沒收：退回登記，下次再試
create or replace function public.mail_daily_release(p_key text, p_ref uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  u jsonb;
begin
  perform mailer.check_key(p_key);
  select undo into u from mailer.daily where user_id = p_ref for update;
  if u is null then return; end if;
  if u ->> 'kind' = 'confirm' then
    update mailer.daily set confirm_email = u ->> 'email', confirm_sent = (u ->> 'sent')::timestamptz,
      confirm_count = (u ->> 'count')::int, undo = null where user_id = p_ref;
  else
    update mailer.daily set state = u -> 'state', done_date = (u ->> 'done')::date,
      last_sent = (u ->> 'last')::timestamptz, undo = null where user_id = p_ref;
  end if;
  if u ->> 'kind' <> 'with' then
    update mailer.days set sent = greatest(sent - 1, 0) where day = mailer.today();
  end if;
end $$;

-- ---------------------------------------------------------------- 會員用

-- 目前的狀態。沒登入也能問，只會知道開放了沒有
create or replace function public.mail_daily_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cfg mailer.config;
  d mailer.daily;
  m mailer.members;
  addr text;
  seats int;
  out jsonb;
begin
  select * into cfg from mailer.config;
  out := jsonb_build_object('available', (cfg.open and cfg.key_hash is not null) or public.is_admin());
  if not public.is_active() then return out; end if;
  select c.seats into seats from mailer.daily_config c;
  select * into d from mailer.daily where user_id = auth.uid();
  select * into m from mailer.members where user_id = auth.uid();
  select email into addr from auth.users where id = auth.uid();
  out := out || jsonb_build_object('email', addr, 'on', coalesce(d.enabled, false),
    'confirmed', coalesce(m.confirmed_email = addr, false),
    'confirm_sent', coalesce(d.confirm_email = addr and d.confirm_sent is not null, false) or mailer.alert_is_confirming(m, addr),
    'last_sent', d.last_sent,
    'full', not coalesce(d.enabled, false) and mailer.daily_taken(auth.uid()) >= seats);
  if public.is_admin() then
    out := out || jsonb_build_object('admin', jsonb_build_object('taken', mailer.daily_taken(), 'seats', seats));
  end if;
  return out;
end $$;

create or replace function public.mail_daily_set(p_on boolean) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  n int;
begin
  if auth.uid() is null or not public.is_active() then
    raise exception '請先登入' using errcode = 'insufficient_privilege';
  end if;
  if not coalesce(p_on, false) then
    update mailer.daily set enabled = false where user_id = auth.uid();
    return;
  end if;
  if not ((select open from mailer.config) or public.is_admin()) then
    raise exception '寄信功能還沒開放' using errcode = 'insufficient_privilege';
  end if;
  select seats into n from mailer.daily_config for update;     -- 兩個人同時搶最後一個名額，一個一個來
  if mailer.daily_taken(auth.uid()) >= n then
    raise exception '每晚自選日報的名額滿了，有人關掉就會空出來' using errcode = 'check_violation';
  end if;
  insert into mailer.daily as d (user_id, enabled) values (auth.uid(), true)
    on conflict (user_id) do update set enabled = true, enabled_at = now(), state = '{}'   -- 重新打開就從現在算起
    where not d.enabled;
end $$;

-- 信裡的連結用，不用登入。連結上的代碼每人不同、猜不到，也只能做這一件事。
-- 只記下信箱確認過了，不會順便打開警示信
create or replace function public.mail_daily_confirm(p_token uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  who uuid;
  addr text;
begin
  update mailer.daily d set confirm_token = gen_random_uuid(), confirm_count = 0
    from auth.users u
    where u.id = d.user_id and d.confirm_token = p_token and d.enabled
      and d.confirm_email = u.email and d.confirm_sent > now() - interval '30 days'
    returning d.user_id, u.email into who, addr;
  if who is null then return false; end if;
  insert into mailer.members (user_id, confirmed_email) values (who, addr)
    on conflict (user_id) do update set confirmed_email = excluded.confirmed_email;
  return true;
end $$;

create or replace function public.mail_daily_off(p_token uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  update mailer.daily set enabled = false where off_token = p_token;
  return found;
end $$;

-- ---------------------------------------------------------------- 誰能呼叫

revoke execute on function
  public.mail_daily_due(text, date, int), public.mail_daily_claim(text, uuid, date, text, jsonb), public.mail_daily_release(text, uuid),
  public.mail_daily_status(), public.mail_daily_set(boolean), public.mail_daily_confirm(uuid), public.mail_daily_off(uuid)
  from public, anon, authenticated;
grant execute on function
  public.mail_daily_due(text, date, int), public.mail_daily_claim(text, uuid, date, text, jsonb), public.mail_daily_release(text, uuid)
  to anon;
grant execute on function public.mail_daily_set(boolean) to authenticated;
grant execute on function public.mail_daily_status(), public.mail_daily_confirm(uuid), public.mail_daily_off(uuid) to anon, authenticated;

-- 讓 API 馬上認得新的函式
notify pgrst, 'reload schema';

commit;

select '每晚自選日報：好了。還沒有人打開，上線後會員要自己打開才會收到。' as 結果;
