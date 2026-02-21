if (window.__KIOSK_INIT) {
  console.debug('kiosk.js already initialized');
  // avoid double binding without breaking the page
  // simply return and do nothing
  // eslint-disable-next-line no-unused-expressions
  (()=>{})();
} else { window.__KIOSK_INIT = true; }
const form = document.getElementById('order-form');
const notice = document.getElementById('notice');
const submitBtn = document.getElementById('submitBtn');
const itemsTableBody = document.querySelector('#itemsTable tbody');
const orderTotalSpan = document.getElementById('orderTotal');
const addItemBtn = document.getElementById('addItemBtn');
const addItemMsg = document.getElementById('addItemMsg');
import { LocalOrders } from './localorders.js';
import { Config } from './config.js';

document.getElementById('name').value = localStorage.getItem('name') || '';
document.getElementById('gradeLevel').value = localStorage.getItem('gradeLevel') || '';
document.getElementById('section').value = localStorage.getItem('section') || '';

function getPriceMap() { return Config.getPriceMap(); }
function isAvailableMap() { return Config.getAvailabilityMap(); }
function getPrice(key) { const p = getPriceMap(); return Number(p[key] || 0); }
function renderProductOptions() {
  const sel = document.getElementById('productSelect');
  if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = '<option value="">Select…</option>';
  const products = Config.getProducts();
  for (const p of products) {
    const opt = document.createElement('option');
    opt.value = p.key;
    opt.textContent = `${p.key} — ${Number(p.price).toFixed(2)} BD${p.available ? '' : ' (Unavailable)'}`;
    if (!p.available) opt.disabled = true;
    sel.appendChild(opt);
  }
  sel.value = prev || '';
}
renderProductOptions();
if (Config.channel) {
  Config.channel.onmessage = () => {
    renderProductOptions();
    renderItems();
  };
}

let items = [];
// Restore items from localStorage
try {
  const saved = localStorage.getItem('kiosk_items');
  if (saved) items = JSON.parse(saved) || [];
} catch {}

// Connection badge + queue
const connBadge = document.getElementById('connBadge');
function setConn(status) {
  if (!connBadge) return;
  if (status) { connBadge.textContent = 'Online'; connBadge.classList.add('status-ok'); connBadge.classList.remove('status-bad'); }
  else { connBadge.textContent = 'Offline'; connBadge.classList.add('status-bad'); connBadge.classList.remove('status-ok'); }
}
function updateConnFromNavigator() {
  if (typeof navigator !== 'undefined' && 'onLine' in navigator) {
    setConn(!!navigator.onLine);
  } else {
    // Assume online when not known, but do not probe network
    setConn(true);
  }
}
updateConnFromNavigator();
window.addEventListener('online', updateConnFromNavigator);
window.addEventListener('offline', updateConnFromNavigator);

function loadQueue() {
  try { return JSON.parse(localStorage.getItem('queued_orders') || '[]'); } catch { return []; }
}
function saveQueue(q) {
  try { localStorage.setItem('queued_orders', JSON.stringify(q)); } catch {}
}
async function flushQueue() {
  const q = loadQueue();
  if (!q.length) return;
  for (let i = 0; i < q.length; i++) {
    const payload = q[i];
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) { q.splice(i,1); i--; }
    } catch { /* still offline */ }
  }
  saveQueue(q);
}
setInterval(flushQueue, 6000); flushQueue();

function escapeHtml(s){return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;', "'":'&#39;'}[c]));}
function renderItems() {
  itemsTableBody.innerHTML = '';
  let orderTotal = 0;
  items.forEach((it, idx) => {
    const unit = getPrice(it.orderType) || 0;
    const line = unit * it.quantity;
    orderTotal += line;
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td style="text-align:left">${escapeHtml(it.orderType)}</td>
      <td><input type="number" min="1" value="${it.quantity}" data-idx="${idx}" class="qty-input"/></td>
      <td style="text-align:center">${unit.toFixed(2)} BD</td>
      <td style="text-align:center">${line.toFixed(2)} BD</td>
      <td style="text-align:center"><button type="button" data-remove="${idx}" class="pill">Remove</button></td>
    `;
    itemsTableBody.appendChild(tr);
  });
  orderTotalSpan.textContent = items.length ? orderTotal.toFixed(2) + ' BD' : '—';
  // Persist items locally so switching pages keeps state
  try { localStorage.setItem('kiosk_items', JSON.stringify(items)); } catch {}
  submitBtn.disabled = !(
    document.getElementById('name').value &&
    document.getElementById('gradeLevel').value &&
    document.getElementById('section').value &&
    items.length > 0
  );
}

itemsTableBody.addEventListener('input', (e) => {
  if (e.target.classList.contains('qty-input')) {
    const idx = Number(e.target.getAttribute('data-idx'));
    const val = Math.max(1, Number(e.target.value || 1));
    items[idx].quantity = val;
    renderItems();
  }
});
itemsTableBody.addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (btn && btn.hasAttribute('data-remove')) {
    const idx = Number(btn.getAttribute('data-remove'));
    items.splice(idx, 1);
    renderItems();
  }
});
addItemBtn.addEventListener('click', () => {
  const type = document.getElementById('productSelect').value;
  const qty = Math.max(1, Number(document.getElementById('productQty').value || 1));
  if (!type) {
    addItemMsg.textContent = 'Please select a product';
    setTimeout(()=>addItemMsg.textContent='',1500);
    return;
  }
  const avail = isAvailableMap();
  if (avail[type] === false) {
    addItemMsg.textContent = 'This item is unavailable';
    setTimeout(()=>addItemMsg.textContent='',1500);
    return;
  }
  // If item exists, increment quantity for convenience
  const existing = items.find(i => i.orderType === type);
  if (existing) existing.quantity += qty;
  else items.push({ orderType: type, quantity: qty });
  renderItems();
});

['name','gradeLevel','section'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => {
    localStorage.setItem(id, document.getElementById(id).value);
    renderItems();
  });
});
renderItems();

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  notice.textContent = '';
  submitBtn.disabled = true;
  const payload = {
    name: document.getElementById('name').value,
    gradeLevel: document.getElementById('gradeLevel').value,
    section: document.getElementById('section').value,
    items: items.map(i => ({ orderType: i.orderType, quantity: i.quantity }))
  };
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new Error('offline');
    }
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const text = await res.text().catch(()=> '');
      throw new Error('Submit failed: ' + (text || res.status));
    }
    items = [];
    form.reset();
    renderItems();
    notice.textContent = 'Order submitted!';
    setTimeout(() => notice.textContent = '', 2500);
  } catch (err) {
    notice.style.color = 'red';
    notice.textContent = 'Offline: order stored locally and queued.';
    // Also save locally so dashboard can show it in client-only mode
    LocalOrders.add(payload, getPriceMap());
    const q = loadQueue(); q.push(payload); saveQueue(q);
    setTimeout(() => { notice.textContent = ''; notice.style.color = 'green'; }, 3000);
  } finally { setTimeout(() => { submitBtn.disabled = false; }, 1200); }
});
