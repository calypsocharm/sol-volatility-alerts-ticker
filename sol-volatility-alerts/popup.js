const SKEY = { SETTINGS: 'settings', HISTORY: 'priceHistory' };

const $ = (s) => document.querySelector(s);

function drawSparkline(canvas, points) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0,0,w,h);
  if (!points || points.length < 2) return;
  const xs = points.map(p => p.t);
  const ys = points.map(p => p.p);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const pad = 4;
  ctx.beginPath();
  for (let i=0;i<points.length;i++) {
    const x = pad + ( (points[i].t - minX) / (maxX - minX || 1) ) * (w - pad*2);
    const y = h - pad - ( (points[i].p - minY) / (maxY - minY || 1) ) * (h - pad*2);
    (i? ctx.lineTo(x,y) : ctx.moveTo(x,y));
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#7ee787';
  ctx.stroke();
}

async function load() {
  const [{ [SKEY.SETTINGS]: s }, { [SKEY.HISTORY]: h }] = await Promise.all([
    chrome.storage.sync.get(SKEY.SETTINGS),
    chrome.storage.local.get(SKEY.HISTORY)
  ]);
  const cfg = s || {};
  const history = (h || []);
  const latest = history[history.length-1];
  const prev = history[0];
  const price = latest ? latest.p : '—';
  const change = (latest && prev) ? ((latest.p - prev.p) / prev.p * 100) : null;

  $('#price').textContent = (typeof price === 'number') ? `$${price.toLocaleString(undefined,{maximumFractionDigits:4})}` : '—';
  $('#delta').textContent = (change != null) ? `${change>=0?'+':''}${change.toFixed(2)}% since first sample` : '';
  $('#ts').textContent = latest ? (new Date(latest.t)).toLocaleTimeString() : '';

  const canvas = $('#spark');
  drawSparkline(canvas, history.slice(-120)); // last ~1 hr @ 0.5m
}

document.addEventListener('DOMContentLoaded', () => {
  $('#openOptions').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
  load();
});