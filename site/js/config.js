// 會員帳號功能的設定 (Supabase)。
//
// 兩個值都在 Supabase 專案的 Project Settings → API（或 Connect）裡：
//   SUPABASE_URL      = Project URL，長得像 https://abcdefgh.supabase.co
//   SUPABASE_ANON_KEY = anon public key（或新版的 publishable key，sb_publishable_ 開頭）
//
// 這兩個本來就是公開的，可以放在網頁裡；真正擋人的是 supabase/schema.sql 裡的權限規則。
// 千萬不要放 service_role key（或 sb_secret_ 開頭的 secret key），那把鑰匙可以繞過所有權限。
//
// 專案：tw-stock-radar（東京 ap-northeast-1）
// 兩個都留空 = 不開會員功能，網站照常運作，自選清單和選股條件存在瀏覽器。
export const SUPABASE_URL = 'https://oalgkkkxfizjhgbzikbd.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_wbglCGBS60g_ZbcpjINZcA_QYF4QZ8G';
