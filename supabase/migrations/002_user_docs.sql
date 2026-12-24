-- 台股選股雷達：畫線、線圖版面、警示的雲端同步。
--
-- 先跑過 supabase/schema.sql 才能跑這份。用法一樣：SQL Editor 貼上 → Run。
-- 可以重複執行，不會動到既有的資料表和資料。
-- 還沒跑之前網站照常運作，畫線、版面、警示先存在每台裝置的瀏覽器；跑完重新登入就會自動帶進帳號。

create table if not exists public.user_docs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('drawings', 'layout', 'alerts')),
  key text not null check (char_length(key) between 1 and 60),
  data jsonb not null check (length(data::text) <= 100000),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, key)
);

-- 每人每種最多幾份（跟 site/js/userdata.js 的 LIMITS 一樣）
create or replace function public.limit_user_docs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  cap int := case new.kind when 'drawings' then 300 when 'layout' then 20 else 1 end;
begin
  if exists (select 1 from public.user_docs where user_id = new.user_id and kind = new.kind and key = new.key) then
    return new;   -- 改既有的那一份
  end if;
  if (select count(*) from public.user_docs where user_id = new.user_id and kind = new.kind) >= cap then
    raise exception '這個帳號的 % 已經存滿 % 份', new.kind, cap using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke execute on function public.limit_user_docs() from public, anon, authenticated;

drop trigger if exists user_docs_limit on public.user_docs;
create trigger user_docs_limit before insert on public.user_docs
  for each row execute function public.limit_user_docs();

drop trigger if exists user_docs_touch on public.user_docs;
create trigger user_docs_touch before update on public.user_docs
  for each row execute function public.touch_updated_at();

alter table public.user_docs enable row level security;
revoke all on public.user_docs from anon, authenticated;
grant select, insert, update, delete on public.user_docs to authenticated;

drop policy if exists "user_docs: 只碰自己的" on public.user_docs;
create policy "user_docs: 只碰自己的" on public.user_docs
  for all to authenticated
  using (user_id = (select auth.uid()) and (select public.is_active()))
  with check (user_id = (select auth.uid()) and (select public.is_active()));
