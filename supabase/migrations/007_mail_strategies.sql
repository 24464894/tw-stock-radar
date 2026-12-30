-- 台股選股雷達：策略和指標的警示也寄信。
--
-- 要先跑過 strategies.sql 和 005_alert_mail.sql。用法一樣：SQL Editor 貼上 → Run。
-- 可以重複執行，不會動到既有的資料、金鑰和會員的設定。還沒跑之前，其他警示照常寄信，策略警示只在打開網站時檢查。
--
-- 寄信程式多看得到一樣東西：會員自己「設了警示、而且警示開著」的策略內容，才能每晚幫他檢查。
-- 沒有打開寄信、沒有設警示的策略，寄信程式還是看不到。管理員在網站上也一樣看不到。
-- 策略是會員寫的程式，寄信程式把它放進隔離的容器裡跑（mailer/scan.mjs），容器裡沒有網路、密碼和金鑰。

do $$
begin
  if to_regclass('public.strategies') is null or to_regprocedure('mailer.check_key(text)') is null then
    raise exception '請先跑 supabase/strategies.sql 和 supabase/migrations/005_alert_mail.sql';
  end if;
end $$;

-- 這個會員設了警示的策略。編號找不到就用名字找，跟網站一樣
create or replace function mailer.alert_strategies(p_user uuid, p_items jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'source', s.source, 'settings', s.settings)), '[]')
  from public.strategies s
  where s.user_id = p_user and exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]' end) a
    where a ->> 'kind' = 'strategy' and a ->> 'on' = 'true' and (a ->> 'strategy' = s.id::text or a ->> 'name' = s.name));
$$;
revoke execute on function mailer.alert_strategies(uuid, jsonb) from public, anon, authenticated;

-- 跟 005 一樣，只多了 strategies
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
           case when m.confirmed_email = u.email then w.codes end as codes,
           case when m.confirmed_email = u.email then mailer.alert_strategies(m.user_id, d.data -> 'items') end as strategies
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

-- 跟 005 一樣，只多了 scripts：網站靠它知道策略警示會不會寄
create or replace function public.mail_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  cfg mailer.config;
  m mailer.members;
  addr text;
  out jsonb;
begin
  select * into cfg from mailer.config;
  out := jsonb_build_object('available', (cfg.open and cfg.key_hash is not null) or public.is_admin(), 'scripts', true);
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

-- 權限跟 005 一樣（create or replace 會留著，這裡再寫一次以防萬一）
revoke execute on function public.mail_due(text, date, int), public.mail_status() from public, anon, authenticated;
grant execute on function public.mail_due(text, date, int) to anon;
grant execute on function public.mail_status() to anon, authenticated;
