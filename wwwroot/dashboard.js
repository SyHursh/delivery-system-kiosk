if (window.__DASH_INIT) { console.debug('dashboard.js already initialized'); throw new Error('dashboard already initialized'); } else { window.__DASH_INIT = true; }
import { LocalOrders } from './localorders.js';
import { Config } from './config.js';
const tbody = document.getElementById('tbody');
const totals = document.getElementById('totals');
const productTbody = document.getElementById('productTbody');
const statuses = ['Pending', 'Preparing', 'Ready', 'Completed'];
let filter = 'All';
let search = '';
let serverOnline = false;
let __SERVER_IDS = new Set();

document.querySelectorAll('[data-filter]').forEach(btn => btn.addEventListener('click', () => {
  filter = btn.getAttribute('data-filter');
  render(window.__ORDERS || []);
}));
document.getElementById('search').addEventListener('input', (e) => {
  search = e.target.value.toLowerCase();
  render(window.__ORDERS || []);
});

let __LAST_SIG = '';
function signature(orders) {
  try {
    return orders.map(o => {
      const itemsSig = (o?.items||[]).map(it => `${it?.orderType||''}:${it?.quantity||0}`).join('|');
      return `${o?.id||''}:${o?.status||''}:${o?.section||''}:${o?.totalBd||''}:${itemsSig}`;
    }).join(';');
  } catch { return String(Math.random()); }
}
function render(orders) {
  // normalize to avoid "undefined" and invalid dates
  window.__ORDERS = Array.isArray(orders) ? orders.filter(Boolean) : [];
  const sig = signature(window.__ORDERS);
  if (sig === __LAST_SIG) return;
  __LAST_SIG = sig;
  const byStatus = Object.fromEntries(statuses.map(s => [s, 0]));
  let filtered = window.__ORDERS.filter(o => (filter === 'All' || (o?.status || 'Pending') === filter));
  if (search) filtered = filtered.filter(o =>
    (o?.name||'').toLowerCase().includes(search) ||
    (o?.section||'').toLowerCase().includes(search)
  );
  let rowsHtml = '';
  for (const o of filtered) {
    const statusVal = o?.status || 'Pending';
    if (byStatus[statusVal] != null) byStatus[statusVal] = (byStatus[statusVal] || 0) + 1;
    const name = o?.name || '';
    const grade = o?.gradeLevel || '';
    const section = o?.section || '';
    const idVal = o?.id || '';
    const itemsStr = (o?.items||[]).map(it => {
      const t = (it?.orderType)||'';
      const q = it?.quantity ?? '';
      return t ? `${escapeHtml(t)} × ${q}` : '';
    }).filter(Boolean).join('<br/>');
    let createdStr = '';
    try {
      if (o?.createdAt) {
        const d = new Date(o.createdAt);
        if (!isNaN(d.getTime())) createdStr = d.toLocaleTimeString();
      }
    } catch {}
    rowsHtml += `
      <tr data-id="${escapeHtml(idVal)}">
        <td>${escapeHtml(name)}</td>
        <td>${escapeHtml(grade)}</td>
        <td>${escapeHtml(section)}</td>
        <td>${itemsStr || ''}</td>
        <td>${formatBd(o?.totalBd)}</td>
        <td class="status status-${escapeHtml(statusVal)}">${escapeHtml(statusVal)}</td>
        <td>${createdStr}</td>
        <td class="controls">
          <button class="edit-section" data-id="${escapeHtml(idVal)}">Edit Section</button>
          ${statuses.map(s => `<button class="status-btn" data-id="${escapeHtml(idVal)}" data-status="${escapeHtml(s)}" ${statusVal===s||!idVal?'disabled':''} title="${idVal?'':'Unavailable offline'}">${escapeHtml(s)}</button>`).join('')}
        </td>
      </tr>
    `;
  }
  tbody.innerHTML = rowsHtml;
  tbody.querySelectorAll('button.edit-section').forEach(btn => {
    btn.addEventListener('click', () => {
      const tr = btn.closest('tr');
      if (!tr || tr.querySelector('.section-editor')) return;
      const idVal = btn.getAttribute('data-id') || '';
      const td = tr.querySelector('td:nth-child(3)');
      const oldText = td.textContent;
      const wrap = document.createElement('div');
      wrap.className = 'section-editor';
      const inp = document.createElement('input');
      inp.value = oldText || '';
      const saveB = document.createElement('button'); saveB.textContent = 'Save';
      const cancelB = document.createElement('button'); cancelB.textContent = 'Cancel';
      td.textContent = '';
      td.appendChild(wrap);
      wrap.appendChild(inp); wrap.appendChild(saveB); wrap.appendChild(cancelB);
      cancelB.addEventListener('click', () => { td.textContent = oldText; });
      saveB.addEventListener('click', async () => {
        const value = inp.value || '';
        td.textContent = value;
        if (!idVal || (typeof navigator !== 'undefined' && (navigator.onLine === false || !serverOnline))) {
          LocalOrders.updateSection(idVal || '', value);
          render(LocalOrders.load());
          return;
        }
        try {
          await fetch('/api/orders/' + idVal + '/section', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ section: value })
          });
        } catch {
          LocalOrders.updateSection(idVal, value);
          render(LocalOrders.load());
        }
      });
    });
  });
  tbody.querySelectorAll('button.status-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      const st = btn.getAttribute('data-status');
      if (id && st) updateStatus(id, st);
    });
  });
  const totalCount = window.__ORDERS.length;
  const revenue = window.__ORDERS.reduce((a,b)=>a+(Number(b?.totalBd)||0),0);
  totals.innerHTML = `
    <div class="metric">Total Orders: <strong>${totalCount}</strong></div>
    <div class="metric">Revenue: <strong>${formatBd(revenue)}</strong></div>
    ${statuses.map(s => `<div class="metric">${s}: <strong>${byStatus[s] || 0}</strong></div>`).join('')}
  `;
  renderProductsAdmin();
}

async function updateStatus(id, status) {
  if (!id) return;
  if (typeof navigator !== 'undefined' && (navigator.onLine === false || !serverOnline)) {
    LocalOrders.updateStatus(id, status);
    render(LocalOrders.load());
    if (__SERVER_IDS.has(id)) enqueueAdminAction({ type: 'status', id, value: status });
    return;
  }
  try {
    await fetch('/api/orders/' + id + '/status', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
  } catch {
    LocalOrders.updateStatus(id, status);
    render(LocalOrders.load());
    if (__SERVER_IDS.has(id)) enqueueAdminAction({ type: 'status', id, value: status });
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;', "'":'&#39;'}[c]));
}
function formatBd(n) {
  if (n == null || isNaN(n)) return '';
  return Number(n).toFixed(2) + ' BD';
}

let pollTimer = null;
function renderLocalIfAny() {
  const data = LocalOrders.load();
  // Migration: give ids to orders missing id
  let mutated = false;
  for (const o of data) {
    if (!o.id) { o.id = (crypto?.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2)); mutated = true; }
  }
  if (mutated) LocalOrders.save(data);
  if (Array.isArray(data) && data.length) render(data);
}
async function fetchOnce() {
  try {
    const res = await fetch('/api/orders');
    const data = await res.json();
    serverOnline = true;
    markServerIds(data);
    render(data);
  } catch { serverOnline = false; renderLocalIfAny(); }
}
function startPolling(intervalMs) {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(fetchOnce, intervalMs);
}
// Immediate render from local storage, then fast polling right away
renderLocalIfAny();
startPolling(1500);
fetchOnce();
function startSseIfOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    const es = new EventSource('/events');
    es.onopen = () => {
      serverOnline = true;
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    };
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data);
        markServerIds(data);
        serverOnline = true;
        render(data);
      } catch {}
    };
    es.onerror = () => {
      serverOnline = false;
      es.close();
      startPolling(2000);
    };
  } catch {
    startPolling(2000);
  }
}
startSseIfOnline();
window.addEventListener('online', () => { fetchOnce(); startSseIfOnline(); });
if (LocalOrders.channel) {
  LocalOrders.channel.onmessage = () => renderLocalIfAny();
}

// CSV export (server when online, otherwise client-side)
function itemsToRows(o) {
  const rows = [];
  const items = Array.isArray(o.items) ? o.items : [];
  for (const it of items) {
    rows.push({
      Id: o.id,
      Name: o.name || '',
      Grade: o.gradeLevel || '',
      Section: o.section || '',
      Item: it.orderType || '',
      Quantity: it.quantity || 0,
      UnitPriceBd: it.unitPriceBd != null ? it.unitPriceBd : '',
      LineTotalBd: it.lineTotalBd != null ? it.lineTotalBd : '',
      TotalBd: o.totalBd != null ? o.totalBd : '',
      Status: o.status || '',
      CreatedAt: o.createdAt || ''
    });
  }
  if (!items.length) {
    rows.push({
      Id: o.id, Name: o.name||'', Grade: o.gradeLevel||'', Section: o.section||'',
      Item: '', Quantity: '', UnitPriceBd: '', LineTotalBd: '',
      TotalBd: o.totalBd != null ? o.totalBd : '',
      Status: o.status||'', CreatedAt: o.createdAt||''
    });
  }
  return rows;
}
function toCsv(rows) {
  const headers = ['Id','Name','Grade','Section','Item','Quantity','UnitPriceBd','LineTotalBd','TotalBd','Status','CreatedAt'];
  const esc = v => {
    const s = String(v==null?'':v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g,'""')}"`;
    return s;
  };
  const lines = [headers.join(',')];
  for (const r of rows) lines.push(headers.map(h=>esc(r[h])).join(','));
  return lines.join('\r\n');
}
document.getElementById('exportCsvBtn')?.addEventListener('click', async () => {
  try {
    const res = await fetch('/api/orders.csv');
    if (res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'orders.csv'; a.click();
      setTimeout(()=>URL.revokeObjectURL(url), 1000);
      return;
    }
  } catch {}
  const data = window.__ORDERS && window.__ORDERS.length ? window.__ORDERS : LocalOrders.load();
  const rows = data.flatMap(itemsToRows);
  const csv = toCsv(rows);
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'orders-offline.csv'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
});

// Products admin
function renderProductsAdmin() {
  if (!productTbody) return;
  const products = Config.getProducts();
  productTbody.innerHTML = '';
  for (const p of products) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="text-align:left">${escapeHtml(p.key)}</td>
      <td><input type="number" step="0.1" min="0" value="${Number(p.price).toFixed(2)}" data-key="${escapeHtml(p.key)}" class="price-input"/></td>
      <td><input type="checkbox" ${p.available ? 'checked' : ''} data-avail="${escapeHtml(p.key)}"/></td>
    `;
    productTbody.appendChild(tr);
  }
  productTbody.querySelectorAll('.price-input').forEach(inp => {
    inp.addEventListener('change', (e) => {
      const key = e.target.getAttribute('data-key');
      const val = Number(e.target.value || 0);
      Config.setPrice(key, val);
    });
  });
  productTbody.querySelectorAll('input[type="checkbox"][data-avail]').forEach(chk => {
    chk.addEventListener('change', (e) => {
      const key = e.target.getAttribute('data-avail');
      Config.setAvailability(key, e.target.checked);
    });
  });
}
renderProductsAdmin();
if (Config.channel) {
  Config.channel.onmessage = () => renderProductsAdmin();
}

// Admin action queue for offline changes (status/section)
const ADMIN_Q_KEY = 'admin_actions';
function loadAdminQueue() {
  try { return JSON.parse(localStorage.getItem(ADMIN_Q_KEY) || '[]'); } catch { return []; }
}
function saveAdminQueue(list) {
  try { localStorage.setItem(ADMIN_Q_KEY, JSON.stringify(list)); } catch {}
}
function enqueueAdminAction(action) {
  if (!action || !action.id) return;
  const q = loadAdminQueue();
  q.push({ type: action.type, id: action.id, value: action.value });
  saveAdminQueue(q);
}
async function flushAdminQueue() {
  if (!serverOnline || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  let q = loadAdminQueue();
  if (!q.length) return;
  const remain = [];
  for (const a of q) {
    try {
      if (a.type === 'status') {
        const res = await fetch('/api/orders/' + a.id + '/status', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: a.value })
        });
        if (!res.ok) {
          if (res.status === 404) continue; // drop if missing
          remain.push(a); // retry later
        }
      } else if (a.type === 'section') {
        const res = await fetch('/api/orders/' + a.id + '/section', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ section: a.value })
        });
        if (!res.ok) {
          if (res.status === 404) continue;
          remain.push(a);
        }
      }
    } catch {
      remain.push(a);
    }
  }
  saveAdminQueue(remain);
}
setInterval(flushAdminQueue, 5000);
function markServerIds(orders) {
  try {
    __SERVER_IDS = new Set((orders||[]).map(o => o && o.id).filter(Boolean));
  } catch { __SERVER_IDS = new Set(); }
}
