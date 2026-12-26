// 「模擬」頁的外框：選策略回測 / 自己下單 兩個分頁，用網址切換（規則在 route.js）。
export function paperFrame(root, tab) {
  if (!root.querySelector('[data-pane]')) {
    root.innerHTML = `<nav class="seg-tabs pp-tabs" aria-label="模擬交易分頁"><a class="seg-btn" href="#/paper" data-tab="sim" data-hook="paper-tab-sim">選策略回測</a><a class="seg-btn" href="#/paper/manual" data-tab="manual" data-hook="paper-tab-manual">自己下單</a></nav>
      <div data-pane="sim"></div><div data-pane="manual"></div>`;
  }
  root.querySelectorAll('[data-tab]').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
  const pane = k => root.querySelector(`[data-pane="${k}"]`);
  for (const k of ['sim', 'manual']) pane(k).hidden = k !== tab;
  return { sim: pane('sim'), manual: pane('manual') };
}
