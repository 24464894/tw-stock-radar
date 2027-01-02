// 「資料」頁：資料來源、指標說明、免責聲明、聯絡方式。
import { term } from '../i18n.js';
import { esc } from './html.js';
import { iexCredit } from './stockNav.js';
import { hasToken } from '../longHistory.js';
import { askLong, aboutLong, finmindCredit, tokenGuide, tokenHelp } from './longDialog.js';

function backfill(meta) {
  const b = meta?.backfill;
  if (!b) return '';
  const market = { TWSE: '上市', TPEx: '上櫃' };
  const gaps = Object.entries(b.gaps || {}).filter(([, d]) => d.length).map(([m, d]) => `${market[m] || esc(m)} ${d.map(esc).join('、')}`);
  return `<div class="card">
    <h3>歷史資料</h3>
    <p class="muted">官方開放資料每天只提供當天。${Object.entries(b.since || {}).map(([m, d]) => `${market[m] || esc(m)}從 ${esc(d)}`).join('、') || `從 ${esc(b.first_date)}`}到本站開始抓資料之前的部分，來自其他人每天保存、同樣以政府資料開放授權條款釋出的官方檔案：</p>
    <ul>${(b.archives || []).map(a => `<li><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.name)}</a></li>`).join('')}</ul>
    ${gaps.length ? `<div class="note">這幾天沒有存檔，本站的資料少一根 K 線：${gaps.join('；')}。線圖有載入多年歷史時會補上，沒有時會在那裡標出來。</div>` : ''}
  </div>`;
}

export function renderAbout(root, meta) {
  const runs = meta?.last_run ? Object.entries(meta.last_run).map(([k, s]) =>
    `<li>${esc(k)}：${s.ok ? (s.skipped ? `略過（${esc(s.skipped)}）` : `成功 ${s.rows} 筆`) : `失敗（${esc(s.error)}）`}</li>`).join('') : '';
  root.innerHTML = `
    <div class="wrap">
      <div class="page-head"><div><h2>資料來源與說明</h2><p>最新交易日 ${esc(meta?.latest_trading_date || '—')}，產生時間 ${esc(meta?.generated_at || '—')}</p></div><a class="btn tour-open" href="#/tour" data-hook="about-tour">新手導覽</a></div>
      <div class="about-grid">
        <div>
          <div class="card" data-hook="about-finmind">
            <h3>多年歷史（用你自己的 FinMind token）</h3>
            <p class="muted">更早的台股歷史、上市股票的三大法人、多年季報和美股多年日 K，要接上你自己的免費 <a href="https://finmind.github.io/" target="_blank" rel="noopener">FinMind</a> token。你的瀏覽器會直接向 FinMind 查，資料和 token 都不會經過或存在本站，FinMind 會看到你的 IP 和查的股票。沒接的話，網站不會連到 FinMind，看到的是本站自己的資料。</p>
            <details class="tk-how" data-hook="about-guide"><summary>怎麼註冊 FinMind、拿到 token</summary>${tokenGuide()}</details>
            <p><button type="button" class="btn" data-long data-hook="about-connect"></button></p>
            <details class="small tk-more"><summary>貼上後沒有成功？</summary>${tokenHelp()}</details>
            <p class="muted small">${finmindCredit()}</p>
          </div>
          <div class="card" data-hook="about-open">
            <h3>開放資料</h3>
            <p class="muted">只使用政府資料開放平臺上的盤後開放資料，依「<a href="${esc(meta?.license?.url || 'https://data.gov.tw/license')}" target="_blank" rel="noopener">${esc(term(meta?.license?.name || '政府資料開放授權條款-第1版'))}</a>」使用：</p>
            <ul>${(meta?.sources || []).map(s => `<li>${esc(term(s.name))}（<a href="${esc(s.dataset)}" target="_blank" rel="noopener">${esc(s.dataset)}</a>）</li>`).join('')}</ul>
            <div class="note">${esc(term(meta?.coverage?.note || ''))}</div>
            <p class="muted" data-hook="about-share">線圖和回測的「分享圖」，還有盤後重點的「影片小卡」，要給大家看，所以只放這些開放資料，圖下面會寫資料來源。你用 FinMind token 查到的歷史和美股，不會放進去；公司 logo 是各公司的商標，也不放。</p>
          </div>
          <div class="card" data-hook="about-macro">
            <h3>總經公布日</h3>
            <p class="muted">只有日期，放在<a href="#/calendar">行事曆</a>。台灣的來自行政院主計總處的<a href="https://www.stat.gov.tw/News_NoticeCalendar.aspx?n=3717" target="_blank" rel="noopener">預告統計資料發布時間表</a>，還有<a href="https://www.cbc.gov.tw/tw/cp-302-197354-6795d-1.html" target="_blank" rel="noopener">中央銀行</a>，依政府資料開放授權條款-第1版使用。美國的來自<a href="https://www.bls.gov/schedule/" target="_blank" rel="noopener">勞工統計局 (BLS)</a>、<a href="https://www.bea.gov/news/schedule" target="_blank" rel="noopener">經濟分析局 (BEA)</a> 和<a href="https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm" target="_blank" rel="noopener">聯準會</a>，換成台灣時間。這些機關沒有替本站背書。</p>
          </div>
          ${backfill(meta)}
          <div class="card" data-hook="about-us">
            <h3>美股（試用）</h3>
            <p class="muted">價格和成交量只有 IEX 一家交易所的，不是全市場，也不是官方收盤價。用在<a href="#/us">美股頁</a>、搜尋、自選清單、價位警示，和持股裡美股的現價。</p>
            <p class="muted">季節性、模擬交易和持股要用多年的美股股價，得接上你自己的 FinMind token。</p>
            <p class="muted" data-hook="about-us-fin">財報是美國證管會（<a href="https://www.sec.gov/search-filings" target="_blank" rel="noopener noreferrer">SEC EDGAR</a>）的公開申報，大約一個星期更新一次。只有用美國會計準則、美元申報的公司，ETF 和台積電 ADR 這種外國公司沒有。</p>
            ${iexCredit()}
          </div>
          <div class="card" data-hook="about-us-holdings">
            <h3>持股裡的美股怎麼算</h3>
            <p class="muted">用美元記帳，再照每一天的匯率換成台幣。匯率是中央銀行公布的銀行間收盤匯率，從 2008 年起；跟你的券商或銀行換匯的匯率會差一點，可以自己填。</p>
            <p class="muted">股利是從 FinMind 的「還原收盤價」和「收盤價」反推出來的：兩個的比例在除息那天會跳一下，跳多少就是配多少。美國大公司每季的股利算得準，但一次配不到股價萬分之一的會漏掉，子公司分拆會被當成配很多股利。算出來先扣美國 30% 的稅，不對的可以自己改。</p>
            <p class="muted">拆股也是推算的：拿你填的成交價，跟那天換算過拆股的股價比。台灣的海外所得稅、匯費沒有算。</p>
          </div>
          <div class="card" data-hook="about-logo">
            <h3>公司 logo</h3>
            <p class="muted">取自各公司的官方網站，只用來讓你認出是哪一家。商標屬於各公司，不代表他們跟本站有合作，或推薦本站。沒抓到的，用名稱的第一個字代替。ETF 用發行公司的 logo。</p>
            <p class="muted">你是公司的人，想換掉或拿掉 logo，請寄到 <a href="mailto:dagudong4@gmail.com">dagudong4@gmail.com</a>。</p>
          </div>
          <div class="card" data-hook="about-ta">
            <h3>技術指標怎麼算</h3>
            <p class="muted">全部指標都由本站用每日資料自行計算，線圖也是本站自己繪製，公式可能與其他看盤軟體略有差異。分價量、成交量加權均價和成交值是用日資料估算的。</p>
            <p class="muted">K 線平常是原始股價，除息、除權當天會有缺口，均線和 KD、MACD 也會受影響。遇到分割、減資或大額除權，指標會從那一天重新算。打開「還原股價」就沒有這個問題。</p>
          </div>
          <div class="card" data-hook="about-adjust">
            <h3>還原股價怎麼算</h3>
            <p class="muted">以現在的價格為準，每次除權息以前的價格都乘上「參考價 ÷ 前一天收盤價」。例如收盤 47.1 元、除息 2.4 元，參考價是 44.7 元，以前的價格就都乘上 0.949。這樣每天的漲跌幅是對的，但以前的價格不是當天真正的成交價。減資和分割也一起換算，成交量換成現在的股數。</p>
            <p class="muted">參考價是交易所公布的。多年的要接上 FinMind token，由你的瀏覽器去查，大約從 2003 年開始有；本站自己從 2026-11-16 起每天存，上市股票的是用交易所預告的股利照公式算。查不到參考價的地方，還原股價就停在那一天，不用猜的補。</p>
            <p class="muted">選股、策略回測和模擬交易平常用原始股價，打開「用還原股價」才會換算。回測換算後，等於拿到股利就再買進同一檔。一次跑很多檔時，只能從本站開始存參考價那天算起。價位警示和自己下單一律用真正的成交價。</p>
          </div>
          <div class="card" data-hook="about-pine">
            <h3>自己寫的指標和策略</h3>
            <p class="muted">用 Pine Script 寫的指標可以直接畫在個股的 K 線圖上，由開源的 <a href="https://github.com/LuxAlgo/PineTS" target="_blank" rel="noopener">PineTS</a> 在你的瀏覽器裡計算，程式跑在隔離區，讀不到你的帳號。數字可能跟 TradingView 有一點差別。只能用同一檔的日、週、月線。</p>
            <p class="muted">遇到分割、減資，先把之前的股價換成現在的基準再算，畫在股價上的線會換回當時的價格。這跟內建指標「從那一天重新算」不一樣。</p>
            <p><a href="#/chart?ind=new">開始寫指標</a></p>
          </div>
          <div class="card" data-hook="about-ranks">
            <h3>公開策略怎麼排行</h3>
            <p class="muted"><b>最多人用</b>：登入的會員把別人公開的策略或指標複製、加到 K 線圖時，本站記一筆，只用來算人數。作者和別的會員看不到是誰，刪掉帳號就一起刪掉。</p>
            <p class="muted"><b>回測表現</b>：每個策略都用近半年、全部上市股票和 ETF、同樣的本金和成本去跑，每一檔分開算再平均，每天更新資料後重算。會員寫的程式在沒有網路的隔離區裡跑。這是過去的成績，不保證未來，也不是推薦。</p>
            <p><a href="#/strategy/public?sort=test">看回測表現排行</a></p>
          </div>
        </div>
        <div>
          <div class="card" data-hook="about-fin">
            <h3>季報怎麼看</h3>
            <p class="muted">EPS、毛利率、營業利益率和稅後純益率取自公司申報的季報，都是<b>從年初累計到最新一季</b>，每年第 1 季會重新算起。公布期間每家公司快慢不同，選股結果會列出每檔累計到哪一季。銀行、金控、保險、證券的報表沒有毛利率，欄位會空著。</p>
            <p class="muted">官方開放資料只給最新一季，本站從 2026-12-24 開始把每一季留下來，也記下第一次看到的日期。單季數字和年增率要等累積到前一季、去年同季才算得出來；單季 EPS 是累計相減，公司配股或增資時會有一點誤差。季底之後 8 個月還沒有新季報的公司，舊數字不再列入選股。</p>
          </div>
          <div class="card" data-hook="about-holdings">
            <h3>你記的持股存在哪裡</h3>
            <p class="muted">沒登入時只存在你這台裝置的瀏覽器。登入後，連同登入前記的，都會存到你的帳號：不會公開，別的會員和網站的管理頁看不到，但經營這個網站的人從資料庫後台看得到。不想讓任何人看到的話，不要登入就好。你可以隨時在<a href="#/holdings">持股頁</a>匯出或全部刪除，刪除帳號時會一起刪掉。</p>
            <p class="muted">在持股頁接上自己的 FinMind token，或按了「查股利和歷史股價」後，瀏覽器才會用你的 token 直接向 FinMind 查你記過的股票，台股、美股都一樣。它看得到股票代號、你的 token 和 IP，看不到股數、成本和金額。</p>
          </div>
          <div class="card" data-hook="about-divcal">
            <h3>股利月曆的日期從哪裡來</h3>
            <p class="muted">除息日和每股金額是證交所、櫃買中心公布的除權息預告。現金股利發放日是從公司訂除息基準日的重大訊息裡讀出來的，從有這一頁那天起每晚收集，更早的沒有；ETF 的發放日不在這份資料裡。接上你自己的 FinMind token 後，查不到的會再用它補。都沒有的就寫查不到，不會猜。</p>
            <p class="muted">「照前一年推估」是假設公司跟前一年同一天、配一樣多，實際可能不同，所以跟已經公告的分開算。<a href="#/dividends">看股利月曆</a></p>
          </div>
          <div class="card">
            <h3>免責聲明</h3>
            <p class="muted">本網站僅為公開資訊整理與技術分析工具，所有內容<strong style="color:var(--accent)">不構成投資建議</strong>，亦非證券投資顧問服務；不保證資料正確、完整或即時。投資前請自行判斷並承擔風險。</p>
          </div>
          <div class="card">
            <h3>聯絡我們</h3>
            <p class="muted">資料有錯、帳號問題或其他建議，請寄到 <a href="mailto:dagudong4@gmail.com">dagudong4@gmail.com</a>。</p>
          </div>
          ${runs ? `<div class="card"><h3>最近一次抓資料</h3><ul>${runs}</ul></div>` : ''}
        </div>
      </div>
    </div>`;
  const b = root.querySelector('[data-long]'), say = () => { root.querySelector('[data-hook=about-guide]').open = !hasToken(); b.classList.toggle('primary', !hasToken()); b.textContent = hasToken() ? '已經接上，管理 token' : '接上 FinMind token'; };
  b.onclick = async () => { await (hasToken() ? aboutLong() : askLong()); say(); };
  say();
}
