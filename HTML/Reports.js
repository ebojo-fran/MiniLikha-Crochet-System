/* ============================================================
   Reports page — all data comes from the API endpoints below.
   Point these at your backend routes.
   ============================================================ */
const CONFIG = {
  productsUrl: '/api/products',
  transactionsUrl: '/api/transactions',
  locale: 'en-PH',
  currency: 'PHP',
};

/* ---------- Adapters: map your DB rows to the shape this page uses ----------
   Adjust the field names here if your API returns different ones. */
function normalizeProduct(p) {
  return {
    id: String(p.id ?? p.product_id),
    name: p.name ?? p.product_name ?? '',
    category: p.category ?? p.category_name ?? 'Uncategorized',
  };
}

function normalizeTransaction(t) {
  const items = (t.items ?? t.order_items ?? []).map(i => ({
    productId: String(i.productId ?? i.product_id),
    qty: Number(i.quantity ?? i.qty ?? 0),
    price: Number(i.price ?? i.unit_price ?? 0),
  }));
  const computed = items.reduce((sum, i) => sum + i.qty * i.price, 0);
  return {
    id: t.id ?? t.transaction_id,
    date: String(t.date ?? t.created_at),
    customer: t.customer ?? t.customer_name ?? '—',
    items,
    total: t.total != null ? Number(t.total) : computed,
  };
}

/* ---------- Helpers ---------- */
const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat(CONFIG.locale, { month: 'long' }).format(new Date(2000, i, 1)));
const short = m => MONTHS[m].slice(0, 3);
const money = new Intl.NumberFormat(CONFIG.locale, { style: 'currency', currency: CONFIG.currency });
const peso = n => money.format(n);
const keyOf = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
const monthKey = date => {
  if (/^\d{4}-\d{2}/.test(date)) return date.slice(0, 7);
  const d = new Date(date);
  return keyOf(d.getFullYear(), d.getMonth());
};
const esc = s => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);

/* ---------- Analytics ---------- */
function summarize(txns, productMap) {
  const prod = new Map(), cust = new Map(), cat = new Map();
  let revenue = 0, itemsSold = 0;

  for (const t of txns) {
    revenue += t.total;
    const c = cust.get(t.customer) ?? { name: t.customer, orders: 0, spent: 0 };
    c.orders += 1; c.spent += t.total;
    cust.set(t.customer, c);

    for (const i of t.items) {
      const p = productMap.get(i.productId);
      const amount = i.qty * i.price;
      itemsSold += i.qty;
      const e = prod.get(i.productId) ?? { name: p?.name || `Product ${i.productId}`, qty: 0, revenue: 0 };
      e.qty += i.qty; e.revenue += amount;
      prod.set(i.productId, e);
      const category = p?.category ?? 'Uncategorized';
      cat.set(category, (cat.get(category) ?? 0) + amount);
    }
  }

  return {
    revenue,
    itemsSold,
    orderCount: txns.length,
    customerCount: cust.size,
    products: [...prod.values()].sort((a, b) => b.revenue - a.revenue),
    customers: [...cust.values()].sort((a, b) => b.spent - a.spent),
    categories: [...cat.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
  };
}

function bucketFor(txns) {
  return {
    revenue: txns.reduce((s, t) => s + t.total, 0),
    orders: txns.length,
    items: txns.reduce((s, t) => s + t.items.reduce((a, i) => a + i.qty, 0), 0),
    customers: new Set(txns.map(t => t.customer)).size,
  };
}

/* ---------- State ---------- */
const state = {
  products: new Map(),
  transactions: [],
  byMonth: new Map(),   // 'YYYY-MM' -> transactions[]
  years: [],
  period: null,         // { year, month }
  draftYear: null,
};

/* ---------- Data loading ---------- */
async function getJSON(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  const body = await res.json();
  return Array.isArray(body) ? body : (body.data ?? []);
}

async function load() {
  try {
    const [products, transactions] = await Promise.all([
      getJSON(CONFIG.productsUrl),
      getJSON(CONFIG.transactionsUrl),
    ]);
    state.products = new Map(products.map(normalizeProduct).map(p => [p.id, p]));
    state.transactions = transactions.map(normalizeTransaction);

    state.byMonth = new Map();
    for (const t of state.transactions) {
      const k = monthKey(t.date);
      if (!state.byMonth.has(k)) state.byMonth.set(k, []);
      state.byMonth.get(k).push(t);
    }

    const keys = [...state.byMonth.keys()].sort();
    const now = new Date();
    const latest = keys.at(-1) ?? keyOf(now.getFullYear(), now.getMonth());
    state.period = { year: Number(latest.slice(0, 4)), month: Number(latest.slice(5, 7)) - 1 };
    state.years = keys.length ? [...new Set(keys.map(k => Number(k.slice(0, 4))))].sort() : [state.period.year];

    $('status').hidden = true;
    $('content').hidden = false;
    render();
  } catch (err) {
    console.error(err);
    $('status').textContent = 'Couldn’t load report data. Check the connection to the database and refresh the page.';
    $('status').classList.add('error');
  }
}

/* ---------- Rendering ---------- */
function render() {
  const { year, month } = state.period;
  const key = keyOf(year, month);
  const label = `${MONTHS[month]} ${year}`;
  const monthTxns = state.byMonth.get(key) ?? [];
  const s = summarize(monthTxns, state.products);

  // Fixed five-month trail so sparklines stay the same across filters
  const trail = [...state.byMonth.keys()].sort().slice(-5);
  const buckets = trail.map(k => bucketFor(state.byMonth.get(k)));

  const pd = new Date(year, month - 1, 1);
  const prev = bucketFor(state.byMonth.get(keyOf(pd.getFullYear(), pd.getMonth())) ?? []);
  const delta = (now, before) => {
    if (!before) return null;
    const pct = Math.round(((now - before) / before) * 100);
    return { text: `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}% vs ${short(pd.getMonth())}`, dir: pct >= 0 ? 'up' : 'down' };
  };

  $('period-label').textContent = label;
  $('filter-label').textContent = label;
  document.querySelectorAll('[data-period]').forEach(el => { el.textContent = label; });
  $('donut-title').textContent = `${MONTHS[month]} Revenue`;

  $('kpi-grid').innerHTML = [
    kpiCard("Month's Revenue", peso(s.revenue), buckets.map(b => b.revenue), delta(s.revenue, prev.revenue)),
    kpiCard('Products Sold', String(s.products.length), buckets.map(b => b.orders), { text: `${s.orderCount} orders` }),
    kpiCard('Items Sold', s.itemsSold.toLocaleString(CONFIG.locale), buckets.map(b => b.items), delta(s.itemsSold, prev.items)),
    kpiCard('Customers', String(s.customerCount), buckets.map(b => b.customers), delta(s.customerCount, prev.customers)),
  ].join('');

  $('donut').innerHTML = donut(s.categories);
  $('product-ranking').innerHTML = ranking(s.products.slice(0, 5), p => p.name, p => `${p.qty.toLocaleString(CONFIG.locale)} sold`, p => peso(p.revenue));
  $('customer-ranking').innerHTML = ranking(s.customers.slice(0, 5), c => c.name, c => `${c.orders} order${c.orders === 1 ? '' : 's'}`, c => peso(c.spent));
  $('sales-body').innerHTML = salesRows(monthTxns);

  renderMonthGrid();
}

function kpiCard(label, value, bars, hint) {
  const max = Math.max(...bars, 1);
  const spark = bars.map(v => `<span style="height:${Math.max(6, (v / max) * 100)}%"></span>`).join('');
  return `
    <article class="card kpi">
      <span class="kpi-label">${esc(label)}</span>
      <div class="kpi-row">
        <span class="kpi-value">${esc(value)}</span>
        <div class="spark" aria-hidden="true">${spark}</div>
      </div>
      <span class="kpi-hint ${hint?.dir ?? ''}">${hint ? esc(hint.text) : ''}</span>
    </article>`;
}

function donut(categories) {
  const total = categories.reduce((s, c) => s + c.value, 0);
  if (!total) return '<p class="empty">No sales recorded for this month.</p>';

  const colors = ['#F0508C', '#F7A1C1', '#B83A6B', '#FBD0DF', '#7A2A4A', '#E0E0E0'];
  const r = 52, circ = 2 * Math.PI * r;
  let offset = 0;
  const arcs = categories.map((c, i) => {
    const len = (c.value / total) * circ;
    const arc = `<circle r="${r}" cx="70" cy="70" fill="none" stroke="${colors[i % colors.length]}" stroke-width="18"
      stroke-dasharray="${len} ${circ - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 70 70)"></circle>`;
    offset += len;
    return arc;
  }).join('');

  const legend = categories.map((c, i) => `
    <li><span class="dot" style="background:${colors[i % colors.length]}"></span>
      <span class="name">${esc(c.name)}</span>
      <span class="num">${Math.round((c.value / total) * 100)}%</span></li>`).join('');

  return `
    <div class="donut-wrap">
      <svg class="donut" viewBox="0 0 140 140" role="img" aria-label="Revenue by category">${arcs}
        <text x="70" y="74" text-anchor="middle" font-size="12" font-weight="600" fill="currentColor">${esc(peso(total))}</text>
      </svg>
      <ul class="legend">${legend}</ul>
    </div>`;
}

function ranking(rows, name, sub, value) {
  if (!rows.length) return '<li class="empty">No sales recorded for this month.</li>';
  return rows.map((r, i) => `
    <li>
      <span class="rank">${i + 1}</span>
      <span class="rank-name">${esc(name(r))}<span class="rank-sub">${esc(sub(r))}</span></span>
      <span class="rank-value">${esc(value(r))}</span>
    </li>`).join('');
}

function salesRows(txns) {
  if (!txns.length) return '<tr><td colspan="5" class="empty">No sales recorded for this month.</td></tr>';
  const fmt = new Intl.DateTimeFormat(CONFIG.locale, { month: 'short', day: 'numeric', year: 'numeric' });
  return [...txns]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(t => `
      <tr>
        <td>${esc(fmt.format(new Date(t.date)))}</td>
        <td>${esc(t.id ?? '')}</td>
        <td>${esc(t.customer)}</td>
        <td class="num">${t.items.reduce((s, i) => s + i.qty, 0)}</td>
        <td class="num">${esc(peso(t.total))}</td>
      </tr>`).join('');
}

/* ---------- Period filter ---------- */
function renderMonthGrid() {
  const y = state.draftYear ?? state.period.year;
  $('draft-year').textContent = y;
  $('prev-year').disabled = y <= state.years[0];
  $('next-year').disabled = y >= state.years.at(-1);

  $('month-grid').innerHTML = MONTHS.map((m, i) => {
    const selected = y === state.period.year && i === state.period.month;
    const hasData = state.byMonth.has(keyOf(y, i));
    const cls = ['month', hasData && 'has-data', selected && 'selected'].filter(Boolean).join(' ');
    return `<button class="${cls}" data-month="${i}" aria-pressed="${selected}">${esc(short(i))}</button>`;
  }).join('');
}

function setOpen(open) {
  $('filter-panel').hidden = !open;
  $('filter-btn').setAttribute('aria-expanded', String(open));
  if (open) { state.draftYear = state.period.year; renderMonthGrid(); }
}

$('filter-btn').addEventListener('click', () => setOpen($('filter-panel').hidden));
$('prev-year').addEventListener('click', () => { state.draftYear -= 1; renderMonthGrid(); });
$('next-year').addEventListener('click', () => { state.draftYear += 1; renderMonthGrid(); });
$('month-grid').addEventListener('click', e => {
  const btn = e.target.closest('[data-month]');
  if (!btn) return;
  state.period = { year: state.draftYear, month: Number(btn.dataset.month) };
  setOpen(false);
  render();
});
document.addEventListener('mousedown', e => { if (!$('filter').contains(e.target)) setOpen(false); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });

load();