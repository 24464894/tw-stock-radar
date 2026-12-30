// 一檔股票可以去的每一頁。線圖、財報、季節性上面那排按鈕都從這裡來（畫面在 ui/stockNav.js）。
// 新功能如果是「看一檔股票」的，加一行在這裡，舊的頁面就會一起出現按鈕，不用一頁一頁改。

/** 台股代號都是數字開頭，英文開頭的是美股 */
export const isUs = code => /^[A-Z]/.test(code || '');

const at = encodeURIComponent;
/** feature 是連動表 (featureMap.js) 裡的哪一個功能，跟 id 一樣就不用寫 */
export const STOCK_PAGES = [
  { id: 'chart', label: '線圖', href: c => `#/chart/${at(c)}` },
  { id: 'fund', label: '財報與估值', href: c => `#/fund/${at(c)}` },
  { id: 'season', label: '季節性', href: c => `#/season/${at(c)}` },
  { id: 'simulate', feature: 'strategy', label: '回測', href: c => `#/paper/test?code=${at(c)}` },
  { id: 'holdings', label: '記持股', href: c => `#/holdings?code=${at(c)}` },
  { id: 'paper', label: '模擬下單', href: c => `#/paper?code=${at(c)}` },
  { id: 'community', label: '交流', href: c => `#/community?code=${at(c)}` },
];
/** 打開曬單的對話框，先選好從哪裡帶、哪一檔。from：holdings 我的持股、paper 模擬交易 */
export const shareHref = (from, code) => `#/community/new?from=${from}&code=${at(code)}`;
/** 點一檔股票要去哪裡：台股去線圖，美股去美股頁 */
export const stockHref = code => (isUs(code) ? `#/us/${at(code)}` : `#/chart/${at(code)}`);
