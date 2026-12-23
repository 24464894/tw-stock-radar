-- 測試用：在一般 PostgreSQL 裡模擬 Supabase 的 auth schema 和角色，
-- 讓 tests/test_supabase_schema.py 能檢查 supabase/schema.sql 的權限規則。
-- 只模擬 schema.sql 用到的部分，不是完整的 Supabase。

create role anon nologin;
create role authenticated nologin;

create schema auth;
grant usage on schema auth to anon, authenticated;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}',
  banned_until timestamptz,
  last_sign_in_at timestamptz,
  created_at timestamptz not null default now()
);

create table auth.sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade
);

-- Supabase 的 auth.uid() 讀 JWT 裡的 sub；這裡用 request.jwt.claim.sub 這個設定模擬。
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

-- Supabase 預設會把 public schema 的新資料表開給 anon / authenticated，
-- 這裡照做，確認 schema.sql 自己有把權限收回來。
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
