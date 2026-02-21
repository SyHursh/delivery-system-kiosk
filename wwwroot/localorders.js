// Local Orders store fallback (client-only mode)
const LOCAL_ORDERS_KEY = 'local_orders';
const ORDERS_CH = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('orders') : null;
function lsRead(key, def) { try { return JSON.parse(localStorage.getItem(key) || JSON.stringify(def)); } catch { return def; } }
function lsWrite(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch {} }
function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random()*16|0, v = c === 'x' ? r : (r&0x3|0x8); return v.toString(16);
  });
}
export const LocalOrders = {
  load() { return lsRead(LOCAL_ORDERS_KEY, []); },
  save(list) { lsWrite(LOCAL_ORDERS_KEY, list); if (ORDERS_CH) ORDERS_CH.postMessage({ type:'sync' }); },
  add(payload, prices) {
    const items = (payload.items||[]).map(i => {
      const unit = prices[i.orderType] || 0;
      const qty = Math.max(1, Number(i.quantity||1));
      return { orderType: i.orderType, quantity: qty, unitPriceBd: unit, lineTotalBd: unit*qty };
    });
    if (!items.length) return null;
    const total = items.reduce((a,b)=>a+(b.lineTotalBd||0),0);
    const order = {
      id: uuid(),
      name: payload.name||'',
      gradeLevel: payload.gradeLevel||'',
      section: payload.section||'',
      items,
      totalBd: total,
      status: 'Pending',
      createdAt: new Date().toISOString()
    };
    const list = LocalOrders.load();
    list.unshift(order);
    LocalOrders.save(list);
    return order;
  },
  updateStatus(id, status) {
    const list = LocalOrders.load();
    const i = list.findIndex(o => o.id === id);
    if (i>=0) { list[i].status = status; LocalOrders.save(list); }
  },
  updateSection(id, section) {
    const list = LocalOrders.load();
    const i = list.findIndex(o => o.id === id);
    if (i>=0) { list[i].section = section; LocalOrders.save(list); }
  },
  channel: ORDERS_CH
};
