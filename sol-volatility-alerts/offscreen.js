
let audioEl;
window.addEventListener('DOMContentLoaded', () => {
  audioEl = document.getElementById('chime');
});
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'PLAY_CHIME' && audioEl) {
    try {
      audioEl.volume = Math.min(1, Math.max(0, Number(msg.volume ?? 0.6)));
      audioEl.currentTime = 0;
      audioEl.play();
    } catch(e) { /* ignore */ }
  }
});
