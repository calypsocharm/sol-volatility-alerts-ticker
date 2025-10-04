const SKEY = { SETTINGS: 'settings' };
const DEFAULTS = {
  enabled: false,                // alerts default off if using ticker
  thresholdPercent: 0.75,
  windowMinutes: 15,
  checkIntervalMinutes: 0.5,
  coinId: 'solana',
  soundEnabled: false,
  soundVolume: 0.6,
  tickerEnabled: true,
  badgeMode: 'price',
  badgeDecimals: 0
};

const qs = (s) => document.querySelector(s);
const applySwitch = (el, on) => { el.classList.toggle('on', !!on); };

const load = async () => {
  const { [SKEY.SETTINGS]: s } = await chrome.storage.sync.get(SKEY.SETTINGS);
  const cfg = { ...DEFAULTS, ...(s || {}) };
  applySwitch(qs('#sw-enabled'), cfg.enabled);
  qs('#threshold').value = cfg.thresholdPercent;
  qs('#window').value = cfg.windowMinutes;
  qs('#interval').value = cfg.checkIntervalMinutes;
  qs('#coin').value = cfg.coinId;
  applySwitch(qs('#sw-sound'), cfg.soundEnabled);
  qs('#volume').value = cfg.soundVolume;
  qs('#volLabel').textContent = `${Math.round(cfg.soundVolume*100)}%`;
  applySwitch(qs('#sw-ticker'), cfg.tickerEnabled);
  qs('#badgeMode').value = cfg.badgeMode;
  qs('#badgeDecimals').value = cfg.badgeDecimals;
};

const save = async () => {
  const settings = {
    enabled: qs('#sw-enabled').classList.contains('on'),
    thresholdPercent: Number(qs('#threshold').value) || 0.75,
    windowMinutes: Math.max(1, Math.floor(Number(qs('#window').value) || 15)),
    checkIntervalMinutes: Math.max(0.2, Number(qs('#interval').value) || 0.5),
    coinId: (qs('#coin').value || 'solana').trim(),
    soundEnabled: qs('#sw-sound').classList.contains('on'),
    soundVolume: Math.min(1, Math.max(0, Number(qs('#volume').value))),
    tickerEnabled: qs('#sw-ticker').classList.contains('on'),
    badgeMode: qs('#badgeMode').value,
    badgeDecimals: Math.max(0, Math.min(3, Number(qs('#badgeDecimals').value) || 0))
  };
  await chrome.storage.sync.set({ [SKEY.SETTINGS]: settings });
  alert('Saved! Reloading ticker settings will take effect on next fetch.');
};

const testNotification = async () => {
  await chrome.notifications.create(`sol-test-${Date.now()}`, {
    type: 'basic',
    iconUrl: 'icons/icon128.png',
    title: 'SOL Alerts – Test',
    message: 'If you can see this, notifications are working.'
  });
};

const testSound = async () => {
  const { [SKEY.SETTINGS]: s } = await chrome.storage.sync.get(SKEY.SETTINGS);
  const vol = (s?.soundVolume ?? 0.6);
  try {
    await chrome.runtime.sendMessage({ type: 'PLAY_CHIME', volume: vol });
  } catch(e) { /* offscreen created on demand */ }
};

document.addEventListener('DOMContentLoaded', () => {
  qs('#sw-enabled').addEventListener('click', () => applySwitch(qs('#sw-enabled'), !qs('#sw-enabled').classList.contains('on')));
  qs('#sw-sound').addEventListener('click', () => applySwitch(qs('#sw-sound'), !qs('#sw-sound').classList.contains('on')));
  qs('#sw-ticker').addEventListener('click', () => applySwitch(qs('#sw-ticker'), !qs('#sw-ticker').classList.contains('on')));
  qs('#volume').addEventListener('input', (e) => qs('#volLabel').textContent = `${Math.round(Number(e.target.value)*100)}%`);
  qs('#save').addEventListener('click', save);
  qs('#test').addEventListener('click', testNotification);
  qs('#testSound').addEventListener('click', testSound);
});