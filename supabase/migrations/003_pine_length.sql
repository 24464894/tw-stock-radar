-- 台股選股雷達：讓帳號裡可以存比較長的 Pine Script（上限從 6,000 字放寬到 20,000 字）。
--
-- 要先跑過 supabase/strategies.sql。用法一樣：SQL Editor 貼上 → Run。可以重複執行，不會動到既有的策略。
-- 不跑也沒關係：6,000 字以內的 Pine 照樣能存、能公開；更長的可以回測，只是存不進帳號。

begin;
alter table public.strategies drop constraint if exists strategies_source_check;
alter table public.strategies add constraint strategies_source_check
  check (char_length(source) between 1 and 20000 and octet_length(source) <= 40000);
commit;

select '策略長度上限已放寬到 20000 字' as 結果;
