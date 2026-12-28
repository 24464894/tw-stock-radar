// 找頁面上看得到的中文，英文版的測試用
/** 頁面上看得到的中文，連輸入框的提示和 title 也算。標了 lang="zh-Hant" 的是原文（公告、換語言按鈕），不算 */
export const chinese = page => page.evaluate(() => {
  const han = /[\u3400-\u9fff]/, out = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.nodeType === 3 ? n.parentElement : n;
    if (el.closest('[lang="zh-Hant"], script, style')) continue;
    if (n.nodeType === 3) { if (han.test(n.data)) out.push(n.data.trim().slice(0, 80)); continue; }
    for (const a of ['title', 'aria-label', 'placeholder', 'alt']) if (han.test(el.getAttribute(a) || '')) out.push(`${a}: ${el.getAttribute(a).slice(0, 80)}`);
  }
  if (han.test(document.title)) out.push(`document.title: ${document.title}`);
  return [...new Set(out)];
});
