-- 尋牛 TradeNiu：我的持股的雲端同步。
--
-- 每個會員只讀得到自己的；能進 Supabase 後台的人看得到全部，網站上有寫明。
--
-- 要先跑過 002_user_docs.sql。用法一樣：SQL Editor 貼上 → Run。可以重複執行，不會動到既有的資料。
-- 還沒跑之前網站照常運作，我的持股存在每台裝置的瀏覽器；跑完重新登入就會自動帶進帳號。

do $$
begin
  if to_regclass('public.user_docs') is null then
    raise exception '請先跑 supabase/migrations/002_user_docs.sql';
  end if;
end $$;

-- 多收一種文件：holdings（我的持股：自己記的買賣）。每人一份，數量限制沿用 limit_user_docs()
alter table public.user_docs drop constraint if exists user_docs_kind_check;
alter table public.user_docs add constraint user_docs_kind_check check (kind in ('drawings', 'layout', 'alerts', 'paper', 'holdings'));

-- 跑完會看到這一行
select '我的持股同步已就緒' as 結果;
