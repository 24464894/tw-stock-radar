// 顏色的「名字」。實際的顏色只寫在 css/theme.css，這裡和其他計算檔案都不寫色碼。
//   HTML 和 SVG 可以直接用這些值；canvas 要先經過 ui/theme.js 的 paint() 換成色碼。
export const PAL = [1, 2, 3, 4, 5, 6, 7].map(i => `var(--c${i})`);   // 類別色，照固定順序用；在深色底上驗過色盲可分辨
export const UP = 'var(--up)', DOWN = 'var(--down)', TEXT = 'var(--text)', MUTED = 'var(--muted)', ALERT = PAL[3];
/** 加上透明度，只給 canvas 用 */
export const alpha = (color, a) => `${color}/${a}`;
