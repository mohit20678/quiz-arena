'use strict';

/* ------------------------------------------------------------------
   WebSocket helper: auto-connect, queue early messages, auto-reconnect.
   Admin uses /ws/admin (cookie required); students use /ws/student.
   ------------------------------------------------------------------ */
class Net {
  constructor(path, onMessage, onStatus) {
    this.path = path;
    this.onMessage = onMessage;
    this.onStatus = onStatus || (() => {});
    this.queue = [];
    this.retry = 0;
    this.stopped = false;
    this.ws = null;
    this.connect();
  }

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws;
    try {
      ws = new WebSocket(`${proto}://${location.host}${this.path}`);
    } catch (_) {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.retry = 0;
      this.onStatus('open');
      const queued = this.queue.splice(0);
      queued.forEach((m) => this.send(m));
    };

    ws.onmessage = (event) => {
      try {
        this.onMessage(JSON.parse(event.data));
      } catch (err) {
        console.error('Could not read server message:', err);
      }
    };

    ws.onclose = () => {
      this.onStatus('closed');
      if (!this.stopped) this.scheduleRetry();
    };

    ws.onerror = () => {}; // onclose handles reconnecting
  }

  scheduleRetry() {
    this.retry += 1;
    const delay = Math.min(500 * this.retry, 4000);
    setTimeout(() => { if (!this.stopped) this.connect(); }, delay);
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
    } else {
      this.queue.push(obj);
    }
  }

  close() {
    this.stopped = true;
    if (this.ws) this.ws.close();
  }
}

/* Detects another tab of the same page in the same browser. Works even if
   the server has not been restarted, so it catches a quickly opened tab. */
function watchSecondTabs(channelName, onConflict) {
  let channel;
  try { channel = new BroadcastChannel(channelName); } catch (_) { return; }
  const id = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;
  let fired = false;

  const fire = () => {
    if (fired) return;
    fired = true;
    try { channel.postMessage({ type: 'conflict', id }); } catch (_) { /* ignore */ }
    onConflict();
  };

  channel.onmessage = (event) => {
    const data = event.data || {};
    if (data.id === id) return;
    if (data.type === 'hello' || data.type === 'conflict') fire();
  };

  channel.postMessage({ type: 'hello', id });
  window.addEventListener('pagehide', () => {
    try { channel.postMessage({ type: 'bye', id }); } catch (_) { /* ignore */ }
  });
}

/* ------------------------------------------------------------------
   One line-icon set (18px, 1.5px stroke) for every page.
   ------------------------------------------------------------------ */
const ICON_PATHS = {
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0"/><path d="M16 5a3 3 0 0 1 0 6"/><path d="M18 14a5 5 0 0 1 3 6"/>',
  game: '<rect x="2" y="7" width="20" height="12" rx="4"/><path d="M7 12v4M5 14h4"/><circle cx="16" cy="12" r="1"/><circle cx="18" cy="15" r="1"/>',
  alert: '<path d="M12 3 2 20h20L12 3z"/><path d="M12 9v5"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  repeat: '<path d="M4 9a8 8 0 0 1 13-3l3 3"/><path d="M20 15a8 8 0 0 1-13 3l-3-3"/>',
  check: '<path d="M5 13l4 4L19 7"/>',
  star: '<path d="m12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9L12 3z"/>',
  trophy: '<path d="M7 4h10v6a5 5 0 0 1-10 0V4z"/><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3"/><path d="M12 15v4M9 20h6"/>',
  hourglass: '<path d="M6 3h12M6 21h12M7 3v4l5 5-5 5v4M17 3v4l-5 5 5 5v4"/>',
};

function icon(name, cls = 'icon') {
  const path = ICON_PATHS[name] || ICON_PATHS.check;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon);
  });
});

/* ------------------------------------------------------------------
   Shared display helpers.
   ------------------------------------------------------------------ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

const initial = (name) => (String(name || '?').trim().charAt(0) || '?').toUpperCase();
const rankIcon = (rank) => `#${rank}`;
const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function showScreen(id) {
  $$('.screen').forEach((screen) => screen.classList.toggle('active', screen.id === id));
}

function setNetStatus(ok) {
  const dot = $('#netDot');
  if (dot) dot.classList.toggle('on', ok);
}

function showToast(message, kind = 'error') {
  let host = $('#toastHost');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toastHost';
    host.className = 'toast-host';
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateX(16px)';
    el.style.transition = 'opacity .25s ease, transform .25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

function animateNumber(el, to, duration = 700) {
  if (!el) return;
  const from = Number(el.dataset.value || 0);
  el.dataset.value = String(to);
  if (prefersReducedMotion() || from === to) {
    el.textContent = String(to);
    return;
  }
  const start = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = String(Math.round(from + (to - from) * eased));
    if (t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function updateTimer(endsAt, bar, text, durationSeconds) {
  if (!bar || !endsAt) return;
  const remaining = Math.max(0, endsAt - Date.now());
  const total = Number(durationSeconds || bar.dataset.duration || 30) * 1000;
  bar.style.width = `${total > 0 ? Math.min(100, (remaining / total) * 100) : 0}%`;
  bar.classList.toggle('urgent', remaining <= 5000);
  if (text) text.textContent = String(Math.ceil(remaining / 1000));
}

/* Leaderboard rows show "correct / total", e.g. 8/10, plus points. */
function leaderboardHTML(board, highlightId, options = {}) {
  const list = (board || []).slice(0, options.limit || (board || []).length);
  if (!list.length) return '<div class="empty">No groups yet.</div>';
  return `<ol class="lb-list ${options.compact ? 'compact' : ''}">${list.map((p) => {
    const showFraction = p.correct !== undefined && (options.total !== undefined || p.total !== undefined);
    const total = Number(options.total ?? p.total ?? 0);
    return `
    <li class="lb-row ${p.id === highlightId ? 'is-me' : ''} ${p.rank <= 3 ? 'podium-row' : ''}">
      <span class="lb-rank">${rankIcon(p.rank)}</span>
      <span class="avatar sm">${escapeHTML(initial(p.name))}</span>
      <span class="lb-name">
        <strong>${escapeHTML(p.name)}</strong>
        <small>${escapeHTML(p.rollNumber || '')}${p.team ? ` · ${escapeHTML(p.team)}` : ''}</small>
      </span>
      ${showFraction ? `<span class="score-frac"><b>${p.correct}/${total}</b><small>correct</small></span>` : ''}
      <span class="lb-points">${p.score} pts</span>
    </li>`;
  }).join('')}</ol>`;
}

function podiumHTML(board, total = 0) {
  const top = (board || []).slice(0, 3);
  const slots = [0, 1, 2].map((i) => top[i] || { name: 'Empty', score: 0, correct: 0 });
  // Visual order: 2nd, 1st (centre, taller), 3rd.
  return [1, 0, 2].map((idx) => {
    const p = slots[idx];
    const cls = ['first', 'second', 'third'][idx];
    return `<div class="pod ${cls}">
      <div class="medal">#${idx + 1}</div>
      <div class="pname">${escapeHTML(p.name)}</div>
      <div class="pscore">${p.correct}/${total || p.total || 0}</div>
      <div class="pcorrect">${p.score} pts</div>
    </div>`;
  }).join('');
}

function launchConfetti(host, count = 70) {
  if (!host || prefersReducedMotion()) return;
  host.innerHTML = '';
  const colors = ['#2b7cf6', '#e5c06b', '#3ab58a', '#b4bac3', '#67b8d6'];
  for (let i = 0; i < count; i++) {
    const piece = document.createElement('i');
    piece.className = 'confetti-piece';
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = colors[i % colors.length];
    piece.style.animationDelay = `${Math.random() * 0.9}s`;
    piece.style.animationDuration = `${2 + Math.random() * 2}s`;
    piece.style.opacity = String(0.6 + Math.random() * 0.4);
    host.appendChild(piece);
  }
  setTimeout(() => { host.innerHTML = ''; }, 5200);
}

function downloadCSV(filename, rows) {
  const escapeCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const csv = rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
