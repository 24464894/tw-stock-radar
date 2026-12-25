-- 尋牛 TradeNiu：每晚準時叫 GitHub 更新資料。
--
-- GitHub 自己的排程 (schedule) 會延遲或漏跑，所以改由 Supabase Cron 在台北時間週一到週五 22:42、23:32 各叫一次。
-- GitHub 的排程留著當備用。兩邊都跑也沒關係：資料一樣就不存，警示信每人每個交易日只寄一封。
--
-- 用法（這個檔案裡沒有任何密碼，也不要把 token 寫進來）：
--   1. GitHub 建一個只給這個 repo 用的 fine-grained token，Repository permissions 只開 Actions: Read and write。
--   2. Supabase 的 Vault 新增一個 secret，名稱 github_actions，內容貼上 token。
--   3. SQL Editor 貼上這個檔案 → Run。可以重複執行。
--   4. 試一次（只更新資料，不寄警示信）：  select nightly.start_update(false);
--
-- 看每天有沒有成功：  select start_time, status, return_message from cron.job_run_details order by start_time desc limit 10;
-- 換 token：          到 Vault 改 github_actions 的內容就好，不用重跑這個檔案。
-- 全部停掉：          select cron.unschedule('nightly-update'); select cron.unschedule('nightly-update-backup');

create extension if not exists http with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- 不在 public 裡，網頁的 API 碰不到
create schema if not exists nightly;
revoke all on schema nightly from public;

-- 用 http 而不是 pg_net：pg_net 會先把整個請求（包括 token）存進一張資料表，http 不會。
create or replace function nightly.start_update(auto boolean default true) returns text
language plpgsql security definer set search_path = '' as $$
declare
  token text;
  code int;
begin
  select btrim(decrypted_secret, E' \t\r\n') into token from vault.decrypted_secrets where name = 'github_actions';
  if coalesce(token, '') = '' then
    raise exception 'Vault 裡沒有 github_actions，請先把 GitHub token 存進去';
  end if;
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '20000');
  select status into code from extensions.http((
    'POST',
    'https://api.github.com/repos/24464894/tw-stock-radar/actions/workflows/daily-data.yml/dispatches',
    array[
      extensions.http_header('Authorization', 'Bearer ' || token),
      extensions.http_header('Accept', 'application/vnd.github+json'),
      extensions.http_header('X-GitHub-Api-Version', '2022-11-28'),
      extensions.http_header('User-Agent', 'nightly-timer')
    ],
    'application/json',
    jsonb_build_object('ref', 'main', 'inputs', jsonb_build_object('auto', auto::text))::text
  )::extensions.http_request);
  -- 失敗要丟錯誤，cron.job_run_details 才看得到 failed。只寫代碼，不寫 GitHub 回的內容。
  if code is null or code not in (200, 204) then
    raise exception 'GitHub 回應 %：%', code, case code
      when 401 then 'token 不對或過期了' when 403 then 'token 沒有 Actions 的寫入權限'
      when 404 then 'token 看不到這個 repo，或沒有 Actions 的寫入權限'
      when 422 then 'GitHub 上的 daily-data 還沒更新成有 auto 選項的版本' else '晚一點再試' end;
  end if;
  return '已叫 GitHub 開始更新';
end $$;
revoke all on function nightly.start_update(boolean) from public, anon, authenticated;

-- Supabase 的 cron 用 UTC：14:42 = 台北 22:42，15:32 = 台北 23:32。同名的工作會直接換成新的，不會變兩個。
select cron.schedule('nightly-update', '42 14 * * 1-5', 'select nightly.start_update()');
select cron.schedule('nightly-update-backup', '32 15 * * 1-5', 'select nightly.start_update()');
