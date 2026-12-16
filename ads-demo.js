/* STRIKE ARENA — temporary homepage ad preview.
 * Demo-only creative. It does not load third-party ads or track players.
 */
(() => {
  'use strict';
  if (window.__SA_DEMO_AD__) return;
  window.__SA_DEMO_AD__ = true;

  const style = document.createElement('style');
  style.textContent = `
    #sa-demo-ad {
      position:absolute; z-index:30; left:50%; bottom:22px;
      transform:translateX(-50%); width:min(560px,calc(100% - 36px));
      min-height:104px; box-sizing:border-box; overflow:hidden;
      display:flex; align-items:center; gap:16px; padding:16px 20px;
      border:1px solid rgba(92,190,255,.42); border-radius:17px;
      color:#f8fafc; text-align:start; direction:ltr;
      background:linear-gradient(112deg,rgba(5,15,31,.97),rgba(10,43,72,.94) 54%,rgba(13,19,37,.97));
      box-shadow:0 12px 42px rgba(0,0,0,.42),0 0 26px rgba(14,165,233,.13);
      backdrop-filter:blur(12px); animation:saAdIn .55s ease both;
      font-family:inherit;
    }
    #sa-demo-ad:before { content:"";position:absolute;inset:-80% auto -80% -25%;width:35%;
      transform:rotate(24deg);background:linear-gradient(90deg,transparent,rgba(125,211,252,.12),transparent);
      animation:saAdSweep 5s ease-in-out infinite;pointer-events:none }
    #sa-demo-ad .sa-ad-mark { flex:0 0 58px;height:58px;display:grid;place-items:center;
      border:1px solid rgba(125,211,252,.55);border-radius:15px;
      background:linear-gradient(145deg,#0c4a6e,#111827);color:#7dd3fc;
      font-size:23px;font-weight:1000;letter-spacing:-2px;text-shadow:0 0 18px #38bdf8 }
    #sa-demo-ad .sa-ad-copy { min-width:0;flex:1;position:relative }
    #sa-demo-ad .sa-ad-label { display:inline-block;margin-bottom:5px;padding:3px 7px;
      border:1px solid rgba(125,211,252,.35);border-radius:5px;color:#7dd3fc;
      font-size:9px;font-weight:900;letter-spacing:1.4px }
    #sa-demo-ad .sa-ad-title { font-size:clamp(14px,2vw,19px);font-weight:1000;line-height:1.2;
      letter-spacing:.4px;color:#fff }
    #sa-demo-ad .sa-ad-sub { margin-top:5px;color:#cbd5e1;font-size:11px;line-height:1.45 }
    #sa-demo-ad .sa-ad-close { align-self:flex-start;position:relative;border:0;background:transparent;
      color:#94a3b8;font-size:20px;cursor:pointer;padding:0 2px;line-height:1 }
    @keyframes saAdIn { from{opacity:0;transform:translate(-50%,12px)}to{opacity:1;transform:translate(-50%,0)} }
    @keyframes saAdSweep { 0%,35%{left:-35%}70%,100%{left:125%} }
    @media(max-width:620px){#sa-demo-ad{bottom:12px;min-height:88px;padding:12px;gap:11px}
      #sa-demo-ad .sa-ad-mark{flex-basis:46px;height:46px;font-size:19px}
      #sa-demo-ad .sa-ad-sub{font-size:10px}}
  `;
  document.head.appendChild(style);

  function mount() {
    const menu = document.getElementById('menu');
    if (!menu || document.getElementById('sa-demo-ad')) return;
    const ad = document.createElement('aside');
    ad.id = 'sa-demo-ad';
    ad.setAttribute('aria-label', 'STRIKE ARENA temporary advertisement preview');
    ad.innerHTML = `
      <div class="sa-ad-mark" aria-hidden="true">SA</div>
      <div class="sa-ad-copy">
        <span class="sa-ad-label">ADVERTISEMENT · DEMO</span>
        <div class="sa-ad-title">STRIKE ARENA — ENTER THE BATTLE</div>
        <div class="sa-ad-sub">Temporary ad preview · معاينة إعلان مؤقتة</div>
      </div>
      <button class="sa-ad-close" type="button" aria-label="Close ad preview" title="Close">×</button>
    `;
    ad.querySelector('.sa-ad-close').addEventListener('click', () => ad.remove());
    menu.appendChild(ad);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once:true });
  } else mount();
})();
