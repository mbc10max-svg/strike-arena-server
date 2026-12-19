/* STRIKE ARENA — in-game wallet, cosmetic shop and optional H5 game ads. */
(function () {
  'use strict';

  const cfg = window.SA_AD_CONFIG || {};
  let rewardAdPending = false;

  function todayKey() {
    const d = new Date();
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }

  function safePersist() {
    try { if (typeof persist === 'function') persist(); } catch (e) {}
    updateWalletUI();
  }

  function walletBalance() {
    return Math.max(0, Math.floor(Number(meta.coins) || 0));
  }

  function updateWalletUI() {
    const balance = walletBalance().toLocaleString();
    const menu = document.getElementById('menuCoinAmount');
    const store = document.getElementById('storeCoinBalance');
    if (menu) menu.textContent = balance;
    if (store) store.textContent = balance;
  }

  function rarityPrice(kind, rarity) {
    const table = {
      outfit: { rare: 450, epic: 800, legendary: 1150, mythic: 1500 },
      armor: { rare: 350, epic: 650, legendary: 950, mythic: 1300 },
      wskin: { rare: 300, epic: 600, legendary: 900, mythic: 1250 }
    };
    return (table[kind] && table[kind][rarity]) || 500;
  }

  function rarityLabel(rarity) {
    try {
      const info = typeof RARITY_INFO !== 'undefined' && RARITY_INFO[rarity];
      return info ? info.label : 'عنصر تجميلي';
    } catch (e) {
      return 'عنصر تجميلي';
    }
  }

  function catalog() {
    const items = [];
    const add = (kind, rows) => {
      (Array.isArray(rows) ? rows : []).forEach((item) => {
        items.push({
          kind,
          id: String(item.id),
          name: String(item.name || item.id),
          desc: String(item.desc || ''),
          rarity: item.rarity || 'rare',
          rarityLabel: rarityLabel(item.rarity || 'rare'),
          price: rarityPrice(kind, item.rarity || 'rare')
        });
      });
    };
    try {
      add('outfit', typeof VAULT_OUTFITS !== 'undefined' ? VAULT_OUTFITS : []);
      add('armor', typeof VAULT_ARMORS !== 'undefined' ? VAULT_ARMORS : []);
      add('wskin', typeof VAULT_WEAPON_SKINS !== 'undefined' ? VAULT_WEAPON_SKINS : []);
    } catch (e) {}
    return items;
  }

  function itemKey(kind, id) {
    return String(kind) + ':' + String(id);
  }

  function isOwned(kind, id) {
    if (window.SAEconomy && typeof window.SAEconomy.isOwned === 'function' && ['outfit','armor','wskin','dance','character','weapon','char'].includes(kind)) return window.SAEconomy.isOwned(kind === 'char' ? 'character' : kind, id);
    if (kind === 'dance' || kind === 'char' || kind === 'weapon') return false;
    return !!(meta.ownedItems && meta.ownedItems[itemKey(kind, id)]);
  }

  function isEquipped(kind, id) {
    if (kind === 'outfit') return settings.outfitId === id;
    if (kind === 'armor') return settings.armorSkinId === id;
    if (kind === 'wskin') return settings.weaponSkinId === id;
    if (kind === 'dance') return settings.danceId === id;
    return false;
  }

  function equip(kind, id) {
    if (kind === 'outfit') settings.outfitId = id;
    else if (kind === 'armor') settings.armorSkinId = id;
    else if (kind === 'wskin') settings.weaponSkinId = id;
    else if (kind === 'dance') settings.danceId = id;
    else return false;
    safePersist();
    try {
      if (typeof setShowroomClass === 'function') setShowroomClass(settings.classId);
      if (typeof syncAvatarUI === 'function') syncAvatarUI();
      if (typeof syncMenuDanceDock === 'function') syncMenuDanceDock();
      if (typeof renderVaultTab === 'function' && typeof Vault3D !== 'undefined') {
        renderVaultTab(Vault3D.activeTab);
      }
    } catch (e) {}
    return true;
  }

  function buy(kind, id) {
    const item = catalog().find((entry) => entry.kind === kind && entry.id === id);
    if (!item) {
      try { uiActionHint('هذا العنصر غير متاح حالياً.', 1600); } catch (e) {}
      return { ok: false, reason: 'not-found' };
    }

    if (!isOwned(kind, id)) {
      if (walletBalance() < item.price) {
        try { uiActionHint('رصيدك لا يكفي. العب مباريات أو احصل على المكافأة اليومية.', 2200); } catch (e) {}
        return { ok: false, reason: 'insufficient-funds', needed: item.price, balance: walletBalance() };
      }
      meta.coins = walletBalance() - item.price;
      meta.coinTotalSpent = (meta.coinTotalSpent || 0) + item.price;
      meta.ownedItems = meta.ownedItems || {};
      meta.ownedItems[itemKey(kind, id)] = true;
      safePersist();
      try { uiActionHint('تم شراء ' + item.name + ' بنجاح!', 1700); } catch (e) {}
    }

    equip(kind, id);
    return { ok: true, item, balance: walletBalance() };
  }

  function grantCoins(amount, reason) {
    const payout = Math.max(0, Math.floor(Number(amount) || 0));
    if (!payout) return 0;
    meta.coins = walletBalance() + payout;
    meta.coinTotalEarned = (meta.coinTotalEarned || 0) + payout;
    safePersist();
    try { uiActionHint((reason || 'مكافأة') + ' +' + payout + ' 🪙', 1800); } catch (e) {}
    return payout;
  }

  function setAdStatus(message) {
    const el = document.getElementById('storeAdStatus');
    if (el) el.textContent = message;
  }

  function adsConfigured() {
    return window.SA_ADS_READY === true && typeof window.adBreak === 'function';
  }

  function initAds() {
    const publisherId = String(cfg.publisherId || '').trim();
    const approved = cfg.approvedForH5Games === true;
    if (!approved || !/^ca-pub-\d{16}$/.test(publisherId)) {
      window.SA_ADS_READY = false;
      setAdStatus('الإعلانات غير مفعّلة بعد. يلزم حساب AdSense مقبول في H5 Games ومعرّف الناشر الخاص بك.');
      return;
    }

    // Google H5 Games Ad Placement API bootstrap.
    window.adsbygoogle = window.adsbygoogle || [];
    window.adBreak = window.adConfig = function (options) {
      window.adsbygoogle.push(options);
    };

    const tag = document.createElement('script');
    tag.async = true;
    tag.crossOrigin = 'anonymous';
    tag.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(publisherId);
    tag.setAttribute('data-ad-frequency-hint', String(cfg.frequencyHint || '120s'));
    if (cfg.testMode === true) tag.setAttribute('data-adbreak-test', 'on');
    tag.onload = function () {
      try {
        window.adConfig({
          preloadAdBreaks: 'auto',
          sound: settings.muted ? 'off' : 'on'
        });
        window.SA_ADS_READY = true;
        setAdStatus('الإعلانات جاهزة. المكافأة تُمنح عند اكتمال مشاهدة الإعلان.');
      } catch (e) {
        window.SA_ADS_READY = false;
        setAdStatus('تعذر تشغيل الإعلانات. تحقق من إعدادات AdSense.');
      }
    };
    tag.onerror = function () {
      window.SA_ADS_READY = false;
      setAdStatus('تعذر تحميل منصة الإعلانات. تحقق من اتصالك وإعدادات الناشر.');
    };
    document.head.appendChild(tag);
  }

  function requestRewardedCoins() {
    if (rewardAdPending) return;
    if (!adsConfigured()) {
      setAdStatus('ميزة الإعلانات لم تُربط بحساب AdSense H5 Games معتمد بعد؛ لم تتم إضافة أي عملات.');
      try { uiActionHint('الإعلانات غير مفعّلة حالياً.', 1900); } catch (e) {}
      return;
    }

    const today = todayKey();
    if (meta.rewardAdDate !== today) {
      meta.rewardAdDate = today;
      meta.rewardAdCount = 0;
    }
    const limit = Math.max(1, Math.floor(Number(cfg.dailyRewardLimit) || 2));
    if ((meta.rewardAdCount || 0) >= limit) {
      setAdStatus('وصلت إلى الحد اليومي لمكافآت الإعلانات. عُد غداً.');
      try { uiActionHint('استخدمت مكافآت الإعلانات اليومية.', 1800); } catch (e) {}
      return;
    }

    rewardAdPending = true;
    let rewarded = false;
    const reward = Math.max(1, Math.floor(Number(cfg.rewardCoins) || 50));
    const wasMuted = !!settings.muted;

    try {
      window.adBreak({
        type: 'reward',
        name: 'strike_arena_rewarded_coins',
        beforeAd: function () {
          try { settings.muted = true; if (typeof AudioSys !== 'undefined') AudioSys.applyVolume(); } catch (e) {}
        },
        afterAd: function () {
          try { settings.muted = wasMuted; if (typeof AudioSys !== 'undefined') AudioSys.applyVolume(); } catch (e) {}
        },
        beforeReward: function (showAdFn) {
          // The player explicitly opted in by pressing the reward button.
          if (typeof showAdFn === 'function') showAdFn();
        },
        adDismissed: function () {
          rewardAdPending = false;
          setAdStatus('تم إغلاق الإعلان قبل اكتماله؛ لم تُضف عملات.');
        },
        adViewed: function () {
          if (rewarded) return;
          rewarded = true;
          meta.rewardAdDate = today;
          meta.rewardAdCount = (meta.rewardAdCount || 0) + 1;
          grantCoins(reward, 'مكافأة الإعلان');
          const left = Math.max(0, limit - meta.rewardAdCount);
          setAdStatus('تمت إضافة ' + reward + ' عملة. تبقى لك ' + left + ' مكافأة إعلانية اليوم.');
          safePersist();
        },
        adBreakDone: function (info) {
          rewardAdPending = false;
          if (!rewarded && info && info.breakStatus !== 'viewed') {
            setAdStatus('لم يكتمل عرض إعلان هذه المرة؛ لم تُضف أي عملات. يمكنك المحاولة لاحقاً.');
          }
        }
      });
    } catch (e) {
      rewardAdPending = false;
      try { settings.muted = wasMuted; if (typeof AudioSys !== 'undefined') AudioSys.applyVolume(); } catch (err) {}
      setAdStatus('تعذر بدء الإعلان. لم تُضف أي عملات.');
    }
  }

  function playNextMatch(startMatch) {
    if (typeof startMatch !== 'function') return;
    if (!adsConfigured()) {
      startMatch();
      return;
    }
    let started = false;
    const startOnce = function () {
      if (started) return;
      started = true;
      startMatch();
    };
    const wasMuted = !!settings.muted;
    try {
      window.adBreak({
        type: 'next',
        name: 'strike_arena_next_match',
        beforeAd: function () {
          try { settings.muted = true; if (typeof AudioSys !== 'undefined') AudioSys.applyVolume(); } catch (e) {}
        },
        afterAd: function () {
          try { settings.muted = wasMuted; if (typeof AudioSys !== 'undefined') AudioSys.applyVolume(); } catch (e) {}
        },
        adBreakDone: function () {
          try { settings.muted = wasMuted; if (typeof AudioSys !== 'undefined') AudioSys.applyVolume(); } catch (e) {}
          startOnce();
        }
      });
    } catch (e) {
      try { settings.muted = wasMuted; if (typeof AudioSys !== 'undefined') AudioSys.applyVolume(); } catch (err) {}
      startOnce();
    }
  }

  function decorateVaultItems() {
    const grid = document.getElementById('vaultGrid');
    if (!grid) return;
    grid.querySelectorAll('.vault-item[data-kind][data-id]').forEach((button) => {
      const kind = button.dataset.kind;
      const id = button.dataset.id;
      if (!['outfit', 'armor', 'wskin'].includes(kind)) return;
      const item = catalog().find((entry) => entry.kind === kind && entry.id === id);
      if (!item) return;
      const owned = isOwned(kind, id);
      const selected = isEquipped(kind, id);
      const badge = button.querySelector('.vault-eq-badge');
      if (badge) badge.textContent = selected ? 'مُجهّز ✓' : (owned ? 'مملوك ✓' : '🔒 ' + item.price + ' 🪙');
      button.classList.toggle('sa-vault-locked', !owned);
    });
  }

  try {
    if (typeof renderVaultTab === 'function' && !renderVaultTab.__saWalletWrapped) {
      const baseRenderVaultTab = renderVaultTab;
      renderVaultTab = function (tab) {
        const result = baseRenderVaultTab(tab);
        decorateVaultItems();
        return result;
      };
      renderVaultTab.__saWalletWrapped = true;
    }
  } catch (e) {}

  document.addEventListener('click', function (event) {
    const button = event.target && event.target.closest
      ? event.target.closest('#vaultGrid .vault-item[data-kind][data-id]')
      : null;
    if (!button) return;
    const kind = button.dataset.kind;
    const id = button.dataset.id;
    if (!['outfit', 'armor', 'wskin'].includes(kind) || isOwned(kind, id)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    try { uiActionHint('هذا المظهر مقفل. افتح المتجر لشرائه بالعملات.', 1900); } catch (e) {}
    const storeButton = document.getElementById('storeBtn');
    if (storeButton) storeButton.click();
  }, true);

  function initStyles() {
    const style = document.createElement('style');
    style.textContent = [
      '.sa-menu-wallet{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:34px;padding:0 11px;border:1px solid rgba(255,190,70,.34);border-radius:11px;background:linear-gradient(135deg,rgba(255,184,56,.16),rgba(17,24,39,.88));color:#ffd36a;font-weight:900;font-size:12px;white-space:nowrap}',
      '.sa-store-wallet{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:8px 0 16px;padding:13px 15px;border:1px solid rgba(255,190,70,.22);border-radius:14px;background:linear-gradient(110deg,rgba(255,183,55,.12),rgba(12,20,35,.92))}',
      '.sa-wallet-balance{display:flex;align-items:center;gap:12px;color:#cbd5e1;font-size:12px;font-weight:800}',
      '.sa-wallet-balance strong{color:#ffd36a;font-size:20px;letter-spacing:.3px}',
      '.sa-reward-ad-btn{border:1px solid rgba(73,222,128,.35);background:rgba(22,163,74,.14);color:#bbf7d0;border-radius:10px;padding:9px 13px;font-weight:900;cursor:pointer}',
      '.sa-reward-ad-btn:hover{background:rgba(22,163,74,.24)}',
      '#storeAdStatus{flex-basis:100%;color:#94a3b8;font-size:11px;line-height:1.55}',
      '.sa-store-foot{align-items:center}',
      '.sa-item-price{font-size:13px;color:#ffd36a;white-space:nowrap}',
      '#storeGrid .store-equip-btn:disabled{opacity:.55;cursor:default}',
      '#vaultGrid .sa-vault-locked{filter:saturate(.7)}',
      '#vaultGrid .sa-vault-locked .vault-eq-badge{background:rgba(15,23,42,.92);color:#fbbf24}',
      '@media(max-width:620px){.sa-store-wallet{align-items:stretch}.sa-reward-ad-btn{width:100%}.sa-menu-wallet{font-size:11px;padding:0 8px}}'
    ].join('');
    document.head.appendChild(style);
  }

  window.SAMonetization = {
    catalog,
    walletBalance,
    updateWalletUI,
    isOwned,
    isEquipped,
    buy,
    grantCoins,
    requestRewardedCoins,
    playNextMatch,
    decorateVaultItems,
    adsConfigured
  };

  initStyles();
  updateWalletUI();
  initAds();

  if (window.__dailyCoinsPending) {
    const amount = window.__dailyCoinsPending;
    window.__dailyCoinsPending = 0;
    try { setTimeout(() => uiActionHint('مكافأة يومية +' + amount + ' 🪙', 1800), 700); } catch (e) {}
  }
})();
