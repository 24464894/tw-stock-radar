// 中文版和英文版的差別都在這裡。這一份是中文版：文字原樣回傳。
// 英文版 (site/en/) 是發佈時用 english/build.py 產生的，這個檔案會換成 english/files/js/i18n.js。
//
//   term(字)     資料檔裡的固定用詞（產業、券商、除權息…）要顯示時才包，存檔和比對一律用原來的中文
//   localize(檔) 下載的資料檔：英文版把 name 換成官方英文簡稱，原來的中文名放在 zh
export const LANG = 'zh';
export const ROOT = '';                    // 從這個網頁到網站最上層；英文版在 en/ 底下，是 '../'
export const term = s => s;
/** 策略語言的關鍵字，中英文都能用：中文版顯示中文，英文版顯示英文 */
export const word = (en, zh) => zh;
export const localize = async doc => doc;
export const byTerm = (a, b) => term(a).localeCompare(term(b), 'zh-Hant');

const KEY = 'tw-stock-radar.lang';         // index.html 開頭那一小段也會讀，要改一起改
export function rememberLang(lang = LANG) { try { localStorage.setItem(KEY, lang); } catch { /* 無痕模式：下次再選一次 */ } }
/** 網站最上層的網址。寄到信箱的連結一律用這個，再由記住的語言決定開哪一版 */
export const homeUrl = () => new URL(ROOT || '.', location.href.split(/[?#]/)[0]).href;
