const CONFIG_KEY = 'product_config';
const CFG_CH = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('config') : null;
const DEFAULTS = [
  { key: "UmaiGod (Honey Soy) - Chicken Wings", price: 1.2, available: true },
  { key: "Garlic Parmesan - Chicken Wings", price: 1.2, available: true },
  { key: "Louisiana Hot - Chicken Wings", price: 1.2, available: true },
  { key: "Buffalo - Chicken Wings", price: 1.2, available: true },
  { key: "Chicken Tenders (Plain) + Ranch", price: 1.6, available: true },
  { key: "Combo: 2 pieces Wings + 3 pieces Tenders", price: 2.0, available: true }
];
function read() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return DEFAULTS.slice();
    const data = JSON.parse(raw);
    if (!Array.isArray(data) || !data.length) return DEFAULTS.slice();
    return data.map(x => ({
      key: String(x.key || ''),
      price: Number(x.price || 0),
      available: Boolean(x.available !== false)
    }));
  } catch { return DEFAULTS.slice(); }
}
function write(list) {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(list));
    if (CFG_CH) CFG_CH.postMessage({ type: 'config:update' });
  } catch {}
}
export const Config = {
  getProducts() { return read(); },
  getPriceMap() { const map = {}; for (const p of read()) map[p.key] = p.price; return map; },
  getAvailabilityMap() { const map = {}; for (const p of read()) map[p.key] = !!p.available; return map; },
  setPrice(key, price) {
    const list = read();
    const i = list.findIndex(p => p.key === key);
    if (i >= 0) list[i].price = Number(price);
    write(list);
  },
  setAvailability(key, available) {
    const list = read();
    const i = list.findIndex(p => p.key === key);
    if (i >= 0) list[i].available = !!available;
    write(list);
  },
  channel: CFG_CH
};
