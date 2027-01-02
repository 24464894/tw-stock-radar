// 從別頁帶一個策略到策略頁（例如選股頁的條件）。只放在記憶體，拿走就清掉。
let next = null;
/** item：{ name, source, settings }，有 id 就是改那一個存好的策略，note 是打開之後要告訴使用者的話 */
export const send = (item, note) => { next = { item, note }; };
export const take = () => { const n = next; next = null; return n; };
