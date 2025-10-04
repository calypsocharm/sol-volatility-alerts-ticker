// ===== Config & Defaults =====
const DEFAULTS = {
  enabled: true,                   // alerts enabled
  thresholdPercent: 0.75,
  windowMinutes: 15,
  checkIntervalMinutes: 0.5,       // poll more frequently for ticker
  coinId: 'solana',
  vsCurrency: 'usd',
  maxHistoryPoints: 2880,
  minAlertCooldownMinutes: 5,
  soundEnabled: false,
  soundVolume: 0.6,
  // Ticker settings
  tickerEnabled: true,
  badgeMode: 'price',              // 'price' | 'change'
  badgeDecimals: 0                 // decimals for badge when mode='price'
};

// Keys in storage
const SKEY = {
  SETTINGS: 'settings',
  HISTORY: 'priceHistory', // [{t: ms, p: number}]
  LAST_ALERT_AT: 'lastAlertAt',
  LAST_PRICE: 'lastPrice'
};

// ===== Offscreen Audio =====
async function ensureOffscreen() {
  if (chrome.offscreen && chrome.offscreen.hasDocument) {
    const exists = await chrome.offscreen.hasDocument();
    if (exists) return;
    await chrome.offscreen.createDocument({
      url: 'offscreen.html',
      reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
      justification: 'Play short chime when SOL alert triggers.'
    });
  }
}

async function playChime(volume = 0.6) {
  try {
    await ensureOffscreen();
    await chrome.runtime.sendMessage({ type: 'PLAY_CHIME', volume });
  } catch (e) { /* ignore */ }
}

// ===== Helpers =====
const getSettings = async () => {
  const { [SKEY.SETTINGS]: s } = await chrome.storage.sync.get(SKEY.SETTINGS);
  return { ...DEFAULTS, ...(s || {}) };
};

const setSettings = async (updates) => {
  const s = await getSettings();
  const next = { ...s, ...updates };
  await chrome.storage.sync.set({ [SKEY.SETTINGS]: next });
  return next;
};

const getHistory = async () => {
  const { [SKEY.HISTORY]: h } = await chrome.storage.local.get(SKEY.HISTORY);
  return Array.isArray(h) ? h : [];
};

const saveHistory = async (history) => {
  await chrome.storage.local.set({ [SKEY.HISTORY]: history });
};

const saveLastAlertAt = async (ms) => {
  await chrome.storage.local.set({ [SKEY.LAST_ALERT_AT]: ms });
};

const getLastAlertAt = async () => {
  const { [SKEY.LAST_ALERT_AT]: t } = await chrome.storage.local.get(SKEY.LAST_ALERT_AT);
  return typeof t === 'number' ? t : 0;
};

const setLastPrice = async (p) => {
  await chrome.storage.local.set({ [SKEY.LAST_PRICE]: p });
};

const getLastPrice = async () => {
  const { [SKEY.LAST_PRICE]: p } = await chrome.storage.local.get(SKEY.LAST_PRICE);
  return typeof p === 'number' ? p : null;
};

const priceUrl = (coinId, vsCurrency) =>
  `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(coinId)}&vs_currencies=${encodeURIComponent(vsCurrency)}&include_24hr_change=true`;

const fetchCurrent = async (coinId, vsCurrency) => {
  const resp = await fetch(priceUrl(coinId, vsCurrency), { cache: 'no-store' });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  const entry = data?.[coinId];
  const price = entry?.[vsCurrency];
  const change24h = entry?.[`${vsCurrency}_24h_change`];
  if (typeof price !== 'number') throw new Error('Price missing');
  return { price, change24h: typeof change24h === 'number' ? change24h : null };
};

const clampHistory = (history, maxPoints) => {
  if (history.length > maxPoints) return history.slice(history.length - maxPoints);
  return history;
};

const findReferencePoint = (history, windowMinutes) => {
  const cutoff = Date.now() - windowMinutes * 60 * 1000;
  let ref = null;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].t <= cutoff) { ref = history[i]; break; }
  }
  return ref || history[0] || null;
};

const setBadge = async (settings, price, lastPrice, change24h) => {
  if (!settings.tickerEnabled) {
    chrome.action.setBadgeText({ text: '' });
    return;
  }
  let text = '';
  let color = '#5c5f66'; // neutral
  if (settings.badgeMode === 'price') {
    const dec = Math.max(0, Math.min(3, Number(settings.badgeDecimals) || 0));
    text = String(Number(price).toFixed(dec));
    // Chrome badge shows up to ~4 chars well; if too long, trim
    if (text.length > 4) text = text.slice(0, 4);
    if (lastPrice != null) {
      const delta = price - lastPrice;
      color = delta >= 0 ? '#16a34a' : '#ef4444';
    }
  } else {
    // change mode: show 24h change rounded
    const c = change24h != null ? change24h : 0;
    const sign = c >= 0 ? '+' : '';
    text = `${sign}${Math.round(c)}`; // e.g., +3 / -2
    color = c >= 0 ? '#16a34a' : '#ef4444';
  }
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });
  const title = `SOL: $${price.toLocaleString(undefined, { maximumFractionDigits: 4 })}` + (change24h!=null ? ` (${change24h>=0?'+':''}${change24h.toFixed(2)}% 24h)` : '');
  await chrome.action.setTitle({ title });
};

const notify = async ({ title, message, url }) => {
  const id = `sol-alert-${Date.now()}`;
  await chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title,
    message,
    priority: 2,
    requireInteraction: false
  });
  if (url) {
    const clickHandler = (nid) => {
      if (nid === id) chrome.tabs.create({ url });
      chrome.notifications.onClicked.removeListener(clickHandler);
    };
    chrome.notifications.onClicked.addListener(clickHandler);
  }
};

// ===== Core check (fetch, update history, badge, optional alerts) =====
const runCheck = async () => {
  try {
    const settings = await getSettings();
    const [{ price, change24h }, history, lastAlertAt, lastPrice] = await Promise.all([
      fetchCurrent(settings.coinId, settings.vsCurrency),
      getHistory(),
      getLastAlertAt(),
      getLastPrice()
    ]);

    const now = Date.now();
    const nextHistory = clampHistory([...history, { t: now, p: price }], settings.maxHistoryPoints);
    await Promise.all([saveHistory(nextHistory), setLastPrice(price)]);

    // Update badge (ticker)
    await setBadge(settings, price, lastPrice, change24h);

    // Alerts (optional; can be disabled by settings.enabled=false)
    if (settings.enabled) {
      const ref = findReferencePoint(nextHistory, settings.windowMinutes);
      if (ref) {
        const absChange = price - ref.p;
        const pct = (absChange / ref.p) * 100;
        if (Math.abs(pct) >= settings.thresholdPercent) {
          const minMs = settings.minAlertCooldownMinutes * 60 * 1000;
          if (now - lastAlertAt >= minMs) {
            const direction = pct > 0 ? 'up' : 'down';
            const title = `SOL ${direction} ${pct.toFixed(2)}% in ${settings.windowMinutes}m`;
            const message = `Now: $${price.toLocaleString(undefined, { maximumFractionDigits: 4 })}\nWas: $${ref.p.toLocaleString(undefined, { maximumFractionDigits: 4 })} at ${new Date(ref.t).toLocaleTimeString()}\nΔ: ${absChange >= 0 ? '+' : ''}${absChange.toFixed(2)} (${pct.toFixed(2)}%)`;
            await notify({ title, message, url: `https://www.coingecko.com/en/coins/${encodeURIComponent(settings.coinId)}` });
            if (settings.soundEnabled) await playChime(settings.soundVolume);
            await saveLastAlertAt(now);
          }
        }
      }
    }

  } catch (e) {
    // silent fail to avoid noisy errors
  }
};

// ===== Alarms wiring =====
const createOrUpdateAlarm = async () => {
  const { checkIntervalMinutes } = await getSettings();
  const name = 'checkPrice';
  await chrome.alarms.clear(name);
  await chrome.alarms.create(name, {
    delayInMinutes: 0.1,
    periodInMinutes: Math.max(0.2, Number(checkIntervalMinutes) || DEFAULTS.checkIntervalMinutes)
  });
};

chrome.runtime.onInstalled.addListener(async () => {
  await setSettings({}); // seed defaults
  await createOrUpdateAlarm();
  await runCheck();
});

chrome.runtime.onStartup.addListener(async () => {
  await createOrUpdateAlarm();
  await runCheck();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm?.name === 'checkPrice') runCheck();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && changes[SKEY.SETTINGS]) {
    const next = changes[SKEY.SETTINGS].newValue || {};
    const prev = changes[SKEY.SETTINGS].oldValue || {};
    if (next.checkIntervalMinutes !== prev.checkIntervalMinutes) {
      createOrUpdateAlarm();
    }
  }
});