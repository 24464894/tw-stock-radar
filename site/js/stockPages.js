// 一檔股票可以去的每一頁。線圖、財報、季節性、定期定額上面那排按鈕都從這裡來（畫面在 ui/stockNav.js）。
// 新功能如果是「看一檔股票」的，加一行在這裡，舊的頁面就會一起出現按鈕，不用一頁一頁改。

/** 台股代號都是數字開頭，英文開頭的是美股 */
export const isUs = code => /^[A-Z]/.test(code || '');
/** 美股代號：NVDA、BRK.B、JPM-D */
export const US_CODE = /^[A-Z]{1,6}(?:[.-][A-Z]{1,2})?$/;

const at = encodeURIComponent;
/** feature 是連動表 (featureMap.js) 裡的哪一個功能，跟 id 一樣就不用寫。us：'both' 台股、美股都有，true 只有美股，沒寫就是只有台股 */
export const STOCK_PAGES = [
  { id: 'chart', label: '線圖', href: c => `#/chart/${at(c)}` },
  { id: 'us', us: true, label: '線圖', href: c => `#/us/${at(c)}` },
  { id: 'fund', us: 'both', label: '財報與估值', href: c => `#/fund/${at(c)}` },
  { id: 'season', us: 'both', label: '季節性', href: c => `#/season/${at(c)}` },
  { id: 'dca', us: 'both', label: '定期定額', href: c => `#/dca/${at(c)}` },
  { id: 'simulate', us: 'both', feature: 'strategy', label: '回測', href: c => `#/paper/test?code=${at(c)}` },
  { id: 'holdings', us: 'both', label: '記持股', href: c => `#/holdings?code=${at(c)}` },
  { id: 'paper', us: 'both', label: '模擬下單', href: c => `#/paper?code=${at(c)}` },
  { id: 'community', label: '交流', href: c => `#/community?code=${at(c)}` },
];
/** 打開曬單的對話框，先選好從哪裡帶、哪一檔。from：holdings 我的持股、paper 模擬交易 */
export const shareHref = (from, code) => `#/community/new?from=${from}&code=${at(code)}`;
/** 這一檔有哪些頁可以去 */
export const pagesOf = code => STOCK_PAGES.filter(p => p.us === 'both' || Boolean(p.us) === isUs(code));
/** 點一檔股票要去哪裡：台股去線圖，美股去美股頁 */
export const stockHref = code => (isUs(code) ? `#/us/${at(code)}` : `#/chart/${at(code)}`);
