import {
  clearReportsCache,
  fetchInventoryValuationReport,
  fetchLowStockReport,
  fetchMaterialConsumptionReport,
  fetchOrderFulfillmentReport,
  fetchProductionCapacityReport,
  fetchReportKpis,
  fetchStockMovementsReport,
  formatManilaDateLabel,
  getManilaTodayStr,
  MANILA_TZ,
  resolveDatePreset,
} from '../src/lib/reportsApi.js';

/* ============================================================================
   Report Definitions
   ============================================================================ */
const PAGE_SIZE = 15;

const REPORTS = {
  'inventory-valuation': {
    title: 'Inventory Valuation & Stock Summary',
    chartTitle: 'Stock Status Breakdown',
    tableTitle: 'Inventory Valuation Details',
    isSnapshot: true,
    categoryLabel: 'Category',
    statusLabel: 'Status',
    showCategory: true,
    showStatus: true,
    defaultSort: { key: 'stockValue', dir: 'desc' },
    columns: [
      { key: 'itemName', label: 'Item', type: 'text', wrap: true },
      { key: 'itemType', label: 'Type', type: 'text' },
      { key: 'variation', label: 'Variation', type: 'text' },
      { key: 'quantity', label: 'Quantity', type: 'number', format: fmtNum },
      { key: 'unitPrice', label: 'Unit Price', type: 'number', format: fmtPeso },
      { key: 'stockValue', label: 'Stock Value', type: 'number', format: fmtPeso },
      { key: 'status', label: 'Status', type: 'badge' },
    ],
    totals: rows => ({
      itemName: `Total (${rows.length} ${rows.length === 1 ? 'row' : 'rows'})`,
      quantity: fmtNum(rows.reduce((s, r) => s + r.quantity, 0)),
      stockValue: fmtPeso(rows.reduce((s, r) => s + r.stockValue, 0)),
    }),
  },
  'low-stock': {
    title: 'Low-Stock & Reorder Alert',
    chartTitle: 'Stock on Hand vs. Reorder Threshold',
    tableTitle: 'Items Needing Restock',
    isSnapshot: true,
    categoryLabel: 'Category',
    statusLabel: 'Status',
    showCategory: true,
    showStatus: true,
    defaultSort: { key: 'gap', dir: 'desc' },
    columns: [
      { key: 'itemName', label: 'Item', type: 'text', wrap: true },
      { key: 'itemType', label: 'Type', type: 'text' },
      { key: 'currentStock', label: 'Current Stock', type: 'number', format: fmtNum },
      { key: 'threshold', label: 'Threshold', type: 'number', format: fmtNum },
      { key: 'gap', label: 'Gap', type: 'number', format: fmtNum },
      { key: 'suggestedRestock', label: 'Suggested Restock', type: 'number', format: fmtNum },
    ],
    totals: rows => ({
      itemName: `Total (${rows.length} ${rows.length === 1 ? 'item' : 'items'})`,
      gap: fmtNum(rows.reduce((s, r) => s + r.gap, 0)),
      suggestedRestock: fmtNum(rows.reduce((s, r) => s + r.suggestedRestock, 0)),
    }),
  },
  'material-consumption': {
    title: 'Raw Material Consumption & Production',
    chartTitle: 'Top Consumed Materials',
    tableTitle: 'Material Consumption Breakdown',
    isSnapshot: false,
    showCategory: false,
    showStatus: false,
    defaultSort: { key: 'unitsConsumed', dir: 'desc' },
    columns: [
      { key: 'materialName', label: 'Material', type: 'text', wrap: true },
      { key: 'unitsConsumed', label: 'Units Consumed', type: 'number', format: fmtNum },
      { key: 'remainingBalance', label: 'Remaining Balance', type: 'number', format: fmtNum },
      { key: 'productsUsed', label: 'Products That Used It', type: 'text', wrap: true },
    ],
    totals: rows => ({
      materialName: `Total (${rows.length} ${rows.length === 1 ? 'material' : 'materials'})`,
      unitsConsumed: fmtNum(rows.reduce((s, r) => s + r.unitsConsumed, 0)),
    }),
  },
  'production-capacity': {
    title: 'Production Capacity (BOM Readiness)',
    chartTitle: 'Max Producible Units per Product',
    tableTitle: 'BOM Capacity & Bottlenecks',
    isSnapshot: true,
    categoryLabel: 'Category',
    showCategory: true,
    showStatus: false,
    defaultSort: { key: 'maxProducible', dir: 'asc' },
    columns: [
      { key: 'productName', label: 'Product', type: 'text', wrap: true },
      { key: 'maxProducible', label: 'Max Producible Units', type: 'number', format: fmtNum },
      { key: 'bottleneckMaterial', label: 'Bottleneck Material', type: 'text', wrap: true },
      { key: 'bottleneckStock', label: 'Bottleneck Stock', type: 'number', format: fmtNum },
      { key: 'requiredPerUnit', label: 'Required / Unit', type: 'number', format: fmtNum },
    ],
    rowClass: r => (r.maxProducible === 0 ? 'row-zero-capacity' : ''),
  },
  'order-fulfillment': {
    title: 'Order Fulfillment & Status',
    chartTitle: 'Orders by Status',
    tableTitle: 'Order Fulfillment Details',
    isSnapshot: false,
    categoryLabel: 'Category',
    statusLabel: 'Order Status',
    showCategory: true,
    showStatus: true,
    defaultSort: { key: 'date', dir: 'desc' },
    columns: [
      { key: 'orderId', label: 'Order ID', type: 'text', mono: true },
      { key: 'date', label: 'Date', type: 'date', format: fmtDateTime },
      { key: 'customer', label: 'Customer', type: 'text', wrap: true },
      { key: 'orderType', label: 'Type', type: 'badge' },
      { key: 'status', label: 'Status', type: 'badge' },
      { key: 'total', label: 'Total', type: 'number', format: fmtPeso },
      { key: 'turnaround', label: 'Turnaround', type: 'text' },
    ],
    totals: rows => ({
      orderId: `Total (${rows.length} ${rows.length === 1 ? 'order' : 'orders'})`,
      total: fmtPeso(rows.reduce((s, r) => s + r.total, 0)),
    }),
  },
  'stock-movements': {
    title: 'Product & Material Movement Audit Log',
    chartTitle: 'Movements by Change Type',
    tableTitle: 'Stock Movement Audit Trail',
    isSnapshot: false,
    serverPaginated: true,
    categoryLabel: 'Item Type',
    statusLabel: 'Change Type',
    showCategory: true,
    showStatus: true,
    defaultSort: { key: 'timestamp', dir: 'desc' },
    columns: [
      { key: 'timestamp', label: 'Timestamp', type: 'date', format: fmtDateTime },
      { key: 'itemType', label: 'Item Type', type: 'text' },
      { key: 'itemName', label: 'Item Name', type: 'text', wrap: true },
      { key: 'variation', label: 'Variation', type: 'text' },
      { key: 'changeType', label: 'Change Type', type: 'badge' },
      { key: 'quantityBefore', label: 'Before', type: 'number', format: fmtNum },
      { key: 'quantityChange', label: 'Change', type: 'number', format: fmtSignedNum },
      { key: 'quantityAfter', label: 'After', type: 'number', format: fmtNum },
      { key: 'performedBy', label: 'Performed By', type: 'text', mono: true },
    ],
  },
};

/* ============================================================================
   Formatters & Escaping
   ============================================================================ */
const pesoFormatter = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const numFormatter = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });

function fmtPeso(v) {
  const n = Number(v);
  return Number.isFinite(n) ? pesoFormatter.format(n) : '—';
}
function fmtNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? numFormatter.format(n) : '—';
}
function fmtSignedNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return `${n > 0 ? '+' : ''}${numFormatter.format(n)}`;
}
function fmtDateTime(v) {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: MANILA_TZ,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d);
}
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}
function badgeClass(val) {
  const s = String(val ?? '').toLowerCase();
  if (['in stock', 'completed', 'restock', 'creation'].includes(s)) return 'badge-green';
  if (['low stock', 'processing', 'order placed', 'pending', 'in production', 'adjustment'].includes(s)) return 'badge-amber';
  if (['out of stock', 'cancelled', 'deletion'].includes(s)) return 'badge-red';
  if (['customizable', 'production'].includes(s)) return 'badge-pink';
  return 'badge-gray';
}

/* ============================================================================
   State & URL Sync
   ============================================================================ */
const $ = id => document.getElementById(id);

const state = {
  report: 'inventory-valuation',
  preset: 'thisMonth',
  customStart: '',
  customEnd: '',
  category: 'All',
  status: 'All',
  search: '',
  sortKey: 'stockValue',
  sortDir: 'desc',
  page: 1,
  printAllRows: false,
  activeData: null,
  kpis: null,
  loadToken: 0,
};

function readStateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const rep = params.get('report');
  if (rep && REPORTS[rep]) state.report = rep;
  const preset = params.get('preset');
  if (['today', 'last7', 'thisMonth', 'custom'].includes(preset)) state.preset = preset;
  state.customStart = params.get('start') || '';
  state.customEnd = params.get('end') || '';
  state.category = params.get('category') || 'All';
  state.status = params.get('status') || 'All';
  state.search = params.get('q') || '';
  const cfg = REPORTS[state.report];
  state.sortKey = params.get('sort') || cfg.defaultSort.key;
  state.sortDir = params.get('dir') === 'asc' || params.get('dir') === 'desc' ? params.get('dir') : cfg.defaultSort.dir;
  const p = Number(params.get('page'));
  state.page = Number.isInteger(p) && p > 0 ? p : 1;
}

function writeStateToUrl() {
  const params = new URLSearchParams();
  params.set('report', state.report);
  params.set('preset', state.preset);
  if (state.preset === 'custom') {
    if (state.customStart) params.set('start', state.customStart);
    if (state.customEnd) params.set('end', state.customEnd);
  }
  if (state.category !== 'All') params.set('category', state.category);
  if (state.status !== 'All') params.set('status', state.status);
  if (state.search.trim()) params.set('q', state.search.trim());
  params.set('sort', state.sortKey);
  params.set('dir', state.sortDir);
  if (state.page > 1) params.set('page', String(state.page));
  const nextUrl = `${window.location.pathname}?${params.toString()}`;
  window.history.replaceState(null, '', nextUrl);
}

function getActiveRange() {
  return resolveDatePreset(state.preset, state.customStart, state.customEnd);
}

function getDateRangeLabel(range) {
  if (range.startDate === range.endDate) return formatManilaDateLabel(range.startDate);
  return `${formatManilaDateLabel(range.startDate)} – ${formatManilaDateLabel(range.endDate)}`;
}

/* ============================================================================
   UI Sync Helpers
   ============================================================================ */
function syncControlsFromState() {
  const cfg = REPORTS[state.report];
  const range = getActiveRange();

  $('report-select').value = state.report;
  $('date-preset').value = state.preset;
  $('date-start').value = range.startDate;
  $('date-end').value = range.endDate;
  $('custom-date-wrap').hidden = state.preset !== 'custom';
  $('custom-date-end-wrap').hidden = state.preset !== 'custom';
  $('table-search').value = state.search;

  $('category-filter-wrap').hidden = !cfg.showCategory;
  if (cfg.showCategory) $('category-filter-label').textContent = cfg.categoryLabel || 'Category';

  $('status-filter-wrap').hidden = !cfg.showStatus;
  if (cfg.showStatus) $('status-filter-label').textContent = cfg.statusLabel || 'Status';

  const periodText = cfg.isSnapshot ? 'as of now' : getDateRangeLabel(range);
  $('report-subtitle').textContent = `${cfg.title} · ${periodText}`;
  $('chart-title').textContent = cfg.chartTitle;
  $('chart-subtitle').textContent = cfg.isSnapshot ? 'Snapshot as of now' : getDateRangeLabel(range);
  $('table-title').textContent = cfg.tableTitle;
}

function populateSelect(selectEl, allLabel, options, currentVal) {
  const opts = [`<option value="All">${esc(allLabel)}</option>`];
  options.forEach(opt => {
    const label = opt === 'finished_good' ? 'Finished Good' : opt === 'raw_material' ? 'Raw Material' : opt;
    opts.push(`<option value="${esc(opt)}">${esc(label)}</option>`);
  });
  selectEl.innerHTML = opts.join('');
  selectEl.value = options.includes(currentVal) ? currentVal : 'All';
  return selectEl.value;
}

/* ============================================================================
   Data Fetching & Orchestration
   ============================================================================ */
async function loadReport() {
  const token = ++state.loadToken;
  const cfg = REPORTS[state.report];
  const range = getActiveRange();

  syncControlsFromState();
  writeStateToUrl();
  $('error-banner').hidden = true;
  $('table-body').innerHTML = `<tr><td colspan="${cfg.columns.length}" class="empty-cell">Loading report data…</td></tr>`;
  $('table-foot').innerHTML = '';

  try {
    const kpiPromise = fetchReportKpis(range);
    let reportPromise;

    if (state.report === 'inventory-valuation') {
      reportPromise = fetchInventoryValuationReport();
    } else if (state.report === 'low-stock') {
      reportPromise = fetchLowStockReport();
    } else if (state.report === 'material-consumption') {
      reportPromise = fetchMaterialConsumptionReport(range);
    } else if (state.report === 'production-capacity') {
      reportPromise = fetchProductionCapacityReport();
    } else if (state.report === 'order-fulfillment') {
      reportPromise = fetchOrderFulfillmentReport(range);
    } else {
      reportPromise = fetchStockMovementsReport(range, {
        page: state.page,
        pageSize: PAGE_SIZE,
        itemType: state.category,
        changeType: state.status,
        search: state.search,
      });
    }

    const [kpis, reportData] = await Promise.all([kpiPromise, reportPromise]);
    if (token !== state.loadToken) return;

    state.kpis = kpis;
    state.activeData = reportData;

    if (cfg.showCategory) {
      state.category = populateSelect(
        $('category-filter'),
        `All ${cfg.categoryLabel === 'Item Type' ? 'Item Types' : 'Categories'}`,
        reportData.filterOptions?.categories ?? [],
        state.category
      );
    }
    if (cfg.showStatus) {
      state.status = populateSelect(
        $('status-filter'),
        `All ${cfg.statusLabel === 'Change Type' ? 'Change Types' : 'Statuses'}`,
        reportData.filterOptions?.statuses ?? [],
        state.status
      );
    }

    renderKpis(kpis, range);
    renderActiveReport();
  } catch (err) {
    if (token !== state.loadToken) return;
    console.error('Failed to load report:', err);
    $('error-message').textContent = `Couldn’t load report data: ${err.message || 'Please check your database connection.'}`;
    $('error-banner').hidden = false;
    $('chart-container').innerHTML = '<p class="empty">Chart unavailable due to a loading error.</p>';
    $('chart-text-summary').textContent = '';
    $('table-body').innerHTML = `<tr><td colspan="${cfg.columns.length}" class="empty-cell">Failed to load report rows.</td></tr>`;
    $('table-count').textContent = 'Error loading data';
    $('pagination-bar').hidden = true;
  }
}

/* ============================================================================
   KPI Rendering
   ============================================================================ */
function renderKpis(kpis, range) {
  const periodLabel = getDateRangeLabel(range);
  const topMatValue = kpis.mostConsumedMaterial
    ? kpis.mostConsumedMaterial.name
    : 'No data yet';
  const topMatHint = kpis.mostConsumedMaterial
    ? `${fmtNum(kpis.mostConsumedMaterial.quantity)} ${kpis.mostConsumedMaterial.unit} consumed (${periodLabel})`
    : 'No movement history recorded yet for this period';

  $('kpi-grid').innerHTML = `
    <article class="card kpi">
      <span class="kpi-label">Total Finished Units</span>
      <span class="kpi-value">${esc(fmtNum(kpis.totalFinishedUnits))}</span>
      <span class="kpi-hint">Active finished-goods variations · as of now</span>
    </article>
    <article class="card kpi">
      <span class="kpi-label">Low / Out-of-Stock Items</span>
      <span class="kpi-value ${kpis.lowOutOfStockTotal > 0 ? 'accent' : ''}">${esc(fmtNum(kpis.lowOutOfStockTotal))}</span>
      <span class="kpi-hint">${esc(fmtNum(kpis.lowOutOfStockFinished))} finished · ${esc(fmtNum(kpis.lowOutOfStockRaw))} raw</span>
    </article>
    <article class="card kpi">
      <span class="kpi-label">Pending / Active Orders</span>
      <span class="kpi-value">${esc(fmtNum(kpis.pendingActiveOrders))}</span>
      <span class="kpi-hint">${esc(fmtNum(kpis.totalOrdersInRange))} total orders · ${esc(periodLabel)}</span>
    </article>
    <article class="card kpi">
      <span class="kpi-label">Most Consumed Raw Material</span>
      <span class="kpi-value" title="${esc(topMatValue)}">${esc(topMatValue)}</span>
      <span class="kpi-hint">${esc(topMatHint)}</span>
    </article>
  `;
}

/* ============================================================================
   Filtering, Sorting, & Pagination
   ============================================================================ */
function getFilteredAndSortedRows() {
  const cfg = REPORTS[state.report];
  const rawRows = state.activeData?.rows ?? [];
  let rows = [...rawRows];

  if (!cfg.serverPaginated) {
    if (cfg.showCategory && state.category !== 'All') {
      if (state.report === 'order-fulfillment') {
        rows = rows.filter(r => (r.categories ?? []).includes(state.category));
      } else {
        rows = rows.filter(r => r.category === state.category);
      }
    }
    if (cfg.showStatus && state.status !== 'All') {
      rows = rows.filter(r => r.status === state.status);
    }
    const q = state.search.trim().toLowerCase();
    if (q) {
      rows = rows.filter(r =>
        cfg.columns.some(col => String(r[col.key] ?? '').toLowerCase().includes(q))
      );
    }
  }

  const col = cfg.columns.find(c => c.key === state.sortKey);
  if (col) {
    const dir = state.sortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const av = a[col.key];
      const bv = b[col.key];
      if (col.type === 'number') {
        return ((Number(av) || 0) - (Number(bv) || 0)) * dir;
      }
      if (col.type === 'date') {
        return (new Date(av || 0).getTime() - new Date(bv || 0).getTime()) * dir;
      }
      return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
    });
  }

  return rows;
}

function renderActiveReport() {
  const cfg = REPORTS[state.report];
  const data = state.activeData;
  const rows = getFilteredAndSortedRows();

  renderSummaryPills(data, rows);
  renderChart(rows, data);
  renderNotes(data);
  renderTable(cfg, rows, data);
}

function renderSummaryPills(data, rows) {
  const pills = [];
  if (state.report === 'inventory-valuation' && data?.summary) {
    const totalVal = rows.reduce((s, r) => s + r.stockValue, 0);
    const finUnits = rows.filter(r => r.rawType === 'finished_good').reduce((s, r) => s + r.quantity, 0);
    const rawUnits = rows.filter(r => r.rawType === 'raw_material').reduce((s, r) => s + r.quantity, 0);
    pills.push(`<span class="pill">Est. Value: ${esc(fmtPeso(totalVal))}</span>`);
    pills.push(`<span class="pill neutral">SKUs: ${esc(fmtNum(data.summary.activeSkus))}</span>`);
    pills.push(`<span class="pill neutral">Finished: ${esc(fmtNum(finUnits))}</span>`);
    pills.push(`<span class="pill neutral">Raw: ${esc(fmtNum(rawUnits))}</span>`);
  } else if (state.report === 'order-fulfillment' && data?.summary) {
    const customCount = rows.filter(r => r.orderType === 'Customizable').length;
    const stdCount = rows.filter(r => r.orderType === 'Standard').length;
    pills.push(`<span class="pill">Orders: ${esc(fmtNum(rows.length))}</span>`);
    pills.push(`<span class="pill neutral">Customizable: ${esc(fmtNum(customCount))} · Standard: ${esc(fmtNum(stdCount))}</span>`);
    pills.push(`<span class="pill neutral">Avg Turnaround: ${esc(data.summary.avgTurnaround)}</span>`);
  } else if (state.report === 'production-capacity') {
    const blocked = rows.filter(r => r.maxProducible === 0).length;
    pills.push(`<span class="pill neutral">Products with BOM: ${esc(fmtNum(rows.length))}</span>`);
    if (blocked > 0) pills.push(`<span class="pill">${esc(fmtNum(blocked))} blocked (0 capacity)</span>`);
  }
  $('report-summary-pills').innerHTML = pills.join('');
}

function renderNotes(data) {
  const notes = data?.notes ?? [];
  const el = $('report-notes');
  if (notes.length === 0) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.innerHTML = notes.map(n => `<div>• ${esc(n)}</div>`).join('');
  el.hidden = false;
}

/* ============================================================================
   Accessible SVG / HTML Charts (with text summary)
   ============================================================================ */
function renderDonutChart(segments, centerLabel, ariaLabel) {
  const total = segments.reduce((s, seg) => s + seg.value, 0);
  if (total <= 0) {
    return { html: '<p class="empty">No data available to chart for the current selection.</p>', summary: 'No data to chart.' };
  }

  const palette = ['#16A34A', '#D97706', '#DC2626', '#F0508C', '#7A2A4A', '#6366F1', '#94A3B8'];
  const r = 60;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const arcs = segments.map((seg, i) => {
    const color = seg.color || palette[i % palette.length];
    const len = (seg.value / total) * circ;
    const circle = `<circle r="${r}" cx="84" cy="84" fill="none" stroke="${color}" stroke-width="20"
      stroke-dasharray="${len} ${Math.max(0, circ - len)}" stroke-dashoffset="${-offset}" transform="rotate(-90 84 84)"></circle>`;
    offset += len;
    return circle;
  }).join('');

  const legend = segments.map((seg, i) => {
    const color = seg.color || palette[i % palette.length];
    const pct = Math.round((seg.value / total) * 100);
    return `<li>
      <span class="dot" style="background:${color}"></span>
      <span class="name">${esc(seg.label)}</span>
      <span class="val">${esc(fmtNum(seg.value))} (${pct}%)</span>
    </li>`;
  }).join('');

  const html = `
    <div class="donut-layout">
      <svg class="donut-svg" viewBox="0 0 168 168" role="img" aria-label="${esc(ariaLabel)}">
        ${arcs}
        <text x="84" y="80" text-anchor="middle" font-size="18" font-weight="700" fill="#1F1F1F">${esc(fmtNum(total))}</text>
        <text x="84" y="98" text-anchor="middle" font-size="11" fill="#8A8A8A">${esc(centerLabel)}</text>
      </svg>
      <ul class="legend">${legend}</ul>
    </div>`;

  const summary = segments.map(s => `${s.label}: ${fmtNum(s.value)} (${Math.round((s.value / total) * 100)}%)`).join(' · ');
  return { html, summary };
}

function renderHorizontalBars(items, options = {}) {
  const { emptyMessage = 'No data available to chart.', valueSuffix = '', dangerZero = false } = options;
  if (!items.length) {
    return { html: `<p class="empty">${esc(emptyMessage)}</p>`, summary: emptyMessage };
  }
  const top = items.slice(0, 10);
  const max = Math.max(...top.map(i => i.value), 1);

  const html = `<div class="bar-chart" role="img" aria-label="${esc(options.ariaLabel || 'Bar chart')}">
    ${top.map(i => {
      const pct = i.value <= 0 ? 0 : Math.max(2, (i.value / max) * 100);
      const fillCls = dangerZero && i.value === 0 ? 'bar-fill danger' : 'bar-fill';
      return `<div class="bar-row">
        <span class="bar-label" title="${esc(i.label)}">${esc(i.label)}</span>
        <div class="bar-track"><div class="${fillCls}" style="width:${pct}%"></div></div>
        <span class="bar-val">${esc(fmtNum(i.value))}${esc(valueSuffix)}</span>
      </div>`;
    }).join('')}
  </div>`;

  const summary = `Showing ${top.length} of ${items.length}: ` +
    top.slice(0, 4).map(i => `${i.label} (${fmtNum(i.value)}${valueSuffix})`).join(', ') +
    (top.length > 4 ? '…' : '');
  return { html, summary };
}

function renderGroupedLowStockBars(rows) {
  if (!rows.length) {
    const msg = 'All items are currently above their reorder threshold.';
    return { html: `<p class="empty">${esc(msg)}</p>`, summary: msg };
  }
  const top = [...rows].sort((a, b) => b.gap - a.gap).slice(0, 8);
  const max = Math.max(...top.flatMap(r => [r.currentStock, r.threshold]), 1);

  const html = `
    <div class="bar-legend">
      <span><i style="background:#F0508C"></i> Stock on Hand</span>
      <span><i style="background:#CBD5E1"></i> Reorder Threshold</span>
    </div>
    <div class="bar-chart" role="img" aria-label="Stock on hand versus reorder threshold for critical items">
      ${top.map(r => {
        const stockPct = r.currentStock <= 0 ? 0 : Math.max(2, (r.currentStock / max) * 100);
        const threshPct = r.threshold <= 0 ? 0 : Math.max(2, (r.threshold / max) * 100);
        return `<div class="bar-row">
          <span class="bar-label" title="${esc(r.itemName)}">${esc(r.itemName)}</span>
          <div class="bar-track-group">
            <div class="bar-track"><div class="bar-fill ${r.currentStock === 0 ? 'danger' : ''}" style="width:${stockPct}%"></div></div>
            <div class="bar-track"><div class="bar-fill muted" style="width:${threshPct}%"></div></div>
          </div>
          <span class="bar-val">${esc(fmtNum(r.currentStock))} / ${esc(fmtNum(r.threshold))}</span>
        </div>`;
      }).join('')}
    </div>`;

  const summary = `Top critical items by gap: ` +
    top.slice(0, 3).map(r => `${r.itemName} (${fmtNum(r.currentStock)} on hand vs ${fmtNum(r.threshold)} threshold)`).join('; ');
  return { html, summary };
}

function renderChart(rows, data) {
  let result;
  if (state.report === 'inventory-valuation') {
    const segments = [
      { label: 'In Stock', value: rows.filter(r => r.status === 'In Stock').length, color: '#16A34A' },
      { label: 'Low Stock', value: rows.filter(r => r.status === 'Low Stock').length, color: '#D97706' },
      { label: 'Out of Stock', value: rows.filter(r => r.status === 'Out of Stock').length, color: '#DC2626' },
    ].filter(s => s.value > 0);
    result = renderDonutChart(segments, 'items', 'Inventory stock status breakdown');
  } else if (state.report === 'low-stock') {
    result = renderGroupedLowStockBars(rows);
  } else if (state.report === 'material-consumption') {
    result = renderHorizontalBars(
      rows.map(r => ({ label: r.materialName, value: r.unitsConsumed })),
      {
        ariaLabel: 'Top consumed raw materials',
        emptyMessage: 'No movement history recorded yet for this period.',
      }
    );
  } else if (state.report === 'production-capacity') {
    result = renderHorizontalBars(
      rows.map(r => ({ label: r.productName, value: r.maxProducible })),
      {
        ariaLabel: 'Maximum producible units per product',
        valueSuffix: ' units',
        dangerZero: true,
        emptyMessage: 'No products with bill-of-materials requirements found.',
      }
    );
  } else if (state.report === 'order-fulfillment') {
    const map = new Map();
    rows.forEach(r => map.set(r.status, (map.get(r.status) ?? 0) + 1));
    const segments = Array.from(map.entries()).map(([label, value]) => ({ label, value }));
    result = renderDonutChart(segments, 'orders', 'Orders by status');
  } else {
    const map = new Map();
    rows.forEach(r => map.set(r.changeType, (map.get(r.changeType) ?? 0) + 1));
    const items = Array.from(map.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
    result = renderHorizontalBars(items, {
      ariaLabel: 'Stock movements by change type',
      emptyMessage: 'No movement history recorded yet for this period.',
    });
  }

  $('chart-container').innerHTML = result.html;
  $('chart-text-summary').textContent = result.summary;
}

/* ============================================================================
   Table & Pagination Rendering
   ============================================================================ */
function renderTable(cfg, rows, data) {
  // Header
  $('table-head').innerHTML = `<tr>${cfg.columns.map(col => {
    const isSorted = state.sortKey === col.key;
    const ariaSort = isSorted ? (state.sortDir === 'asc' ? 'ascending' : 'descending') : 'none';
    const arrow = isSorted ? (state.sortDir === 'asc' ? '▲' : '▼') : '↕';
    const cls = col.type === 'number' ? 'num' : '';
    return `<th scope="col" class="${cls}" aria-sort="${ariaSort}">
      <button type="button" class="sort-btn" data-sort="${esc(col.key)}">
        <span>${esc(col.label)}</span>
        <span class="sort-indicator" aria-hidden="true">${arrow}</span>
      </button>
    </th>`;
  }).join('')}</tr>`;

  const totalCount = cfg.serverPaginated ? (data?.totalCount ?? rows.length) : rows.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  let visibleRows = rows;
  if (!cfg.serverPaginated && !state.printAllRows) {
    const start = (state.page - 1) * PAGE_SIZE;
    visibleRows = rows.slice(start, start + PAGE_SIZE);
  }

  const emptyMessage =
    (state.report === 'material-consumption' || state.report === 'stock-movements')
      ? 'No movement history recorded yet for this period.'
      : 'No records match the current filters.';

  if (visibleRows.length === 0) {
    $('table-body').innerHTML = `<tr><td colspan="${cfg.columns.length}" class="empty-cell">${esc(emptyMessage)}</td></tr>`;
    $('table-foot').innerHTML = '';
  } else {
    $('table-body').innerHTML = visibleRows.map(row => {
      const trCls = cfg.rowClass ? cfg.rowClass(row) : '';
      const cells = cfg.columns.map(col => {
        const raw = row[col.key];
        const formatted = col.format ? col.format(raw) : (raw ?? '—');
        const cls = [
          col.type === 'number' ? 'num' : '',
          col.wrap ? 'wrap' : '',
          col.mono ? 'mono' : '',
        ].filter(Boolean).join(' ');

        if (col.type === 'badge') {
          return `<td class="${cls}"><span class="badge ${badgeClass(raw)}">${esc(formatted)}</span></td>`;
        }
        return `<td class="${cls}">${esc(formatted)}</td>`;
      }).join('');
      return `<tr class="${trCls}">${cells}</tr>`;
    }).join('');

    // Totals row
    if (cfg.totals && rows.length > 0) {
      const totalsObj = cfg.totals(rows);
      $('table-foot').innerHTML = `<tr>${cfg.columns.map(col => {
        const cls = col.type === 'number' ? 'num' : '';
        return `<td class="${cls}">${esc(totalsObj[col.key] ?? '')}</td>`;
      }).join('')}</tr>`;
    } else {
      $('table-foot').innerHTML = '';
    }
  }

  $('table-count').textContent = `${fmtNum(totalCount)} ${totalCount === 1 ? 'record' : 'records'}`;

  const pagBar = $('pagination-bar');
  if (totalPages <= 1) {
    pagBar.hidden = true;
  } else {
    pagBar.hidden = false;
    $('pagination-info').textContent = `Page ${state.page} of ${totalPages} (${fmtNum(totalCount)} total)`;
    $('btn-prev-page').disabled = state.page <= 1;
    $('btn-next-page').disabled = state.page >= totalPages;
  }
}

/* ============================================================================
   Export CSV (UTF-8 BOM, RFC-4180 escaping, all pages) & Print
   ============================================================================ */
function escapeCsvCell(value) {
  const s = String(value ?? '');
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

async function exportCsv() {
  const cfg = REPORTS[state.report];
  const btn = $('btn-export-csv');
  btn.disabled = true;

  try {
    let rows;
    if (cfg.serverPaginated) {
      const full = await fetchStockMovementsReport(getActiveRange(), {
        itemType: state.category,
        changeType: state.status,
        search: state.search,
        fetchAll: true,
      });
      const saved = state.activeData;
      state.activeData = full;
      rows = getFilteredAndSortedRows();
      state.activeData = saved;
    } else {
      rows = getFilteredAndSortedRows();
    }

    const header = cfg.columns.map(c => escapeCsvCell(c.label)).join(',');
    const lines = rows.map(row =>
      cfg.columns.map(col => {
        const raw = row[col.key];
        const val = col.format ? col.format(raw) : (raw ?? '');
        return escapeCsvCell(val);
      }).join(',')
    );

    const csv = '\uFEFF' + [header, ...lines].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `minilikha-${state.report}-${getManilaTodayStr()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error('CSV export failed:', err);
    alert('Couldn’t export CSV. Please try again.');
  } finally {
    btn.disabled = false;
  }
}

function handlePrint() {
  const generatedAt = fmtDateTime(new Date().toISOString());
  $('print-meta').textContent = `Generated on ${generatedAt} (Asia/Manila)`;
  state.printAllRows = true;
  renderActiveReport();
  window.print();
}

window.addEventListener('afterprint', () => {
  if (state.printAllRows) {
    state.printAllRows = false;
    renderActiveReport();
  }
});

/* ============================================================================
   Events & Init
   ============================================================================ */
$('report-select').addEventListener('change', e => {
  state.report = e.target.value;
  state.category = 'All';
  state.status = 'All';
  state.search = '';
  state.page = 1;
  const def = REPORTS[state.report].defaultSort;
  state.sortKey = def.key;
  state.sortDir = def.dir;
  loadReport();
});

$('date-preset').addEventListener('change', e => {
  state.preset = e.target.value;
  state.page = 1;
  if (state.preset === 'custom') {
    const r = getActiveRange();
    state.customStart = r.startDate;
    state.customEnd = r.endDate;
  }
  loadReport();
});

$('date-start').addEventListener('change', e => {
  state.preset = 'custom';
  state.customStart = e.target.value;
  state.page = 1;
  loadReport();
});

$('date-end').addEventListener('change', e => {
  state.preset = 'custom';
  state.customEnd = e.target.value;
  state.page = 1;
  loadReport();
});

$('category-filter').addEventListener('change', e => {
  state.category = e.target.value;
  state.page = 1;
  if (REPORTS[state.report].serverPaginated) {
    loadReport();
  } else {
    writeStateToUrl();
    renderActiveReport();
  }
});

$('status-filter').addEventListener('change', e => {
  state.status = e.target.value;
  state.page = 1;
  if (REPORTS[state.report].serverPaginated) {
    loadReport();
  } else {
    writeStateToUrl();
    renderActiveReport();
  }
});

let searchTimer = null;
$('table-search').addEventListener('input', e => {
  state.search = e.target.value;
  state.page = 1;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    if (REPORTS[state.report].serverPaginated) {
      loadReport();
    } else {
      writeStateToUrl();
      renderActiveReport();
    }
  }, 200);
});

$('table-head').addEventListener('click', e => {
  const btn = e.target.closest('[data-sort]');
  if (!btn) return;
  const key = btn.dataset.sort;
  if (state.sortKey === key) {
    state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
  } else {
    state.sortKey = key;
    state.sortDir = 'asc';
  }
  writeStateToUrl();
  renderActiveReport();
});

$('btn-prev-page').addEventListener('click', () => {
  if (state.page <= 1) return;
  state.page -= 1;
  if (REPORTS[state.report].serverPaginated) loadReport();
  else { writeStateToUrl(); renderActiveReport(); }
});

$('btn-next-page').addEventListener('click', () => {
  state.page += 1;
  if (REPORTS[state.report].serverPaginated) loadReport();
  else { writeStateToUrl(); renderActiveReport(); }
});

$('btn-export-csv').addEventListener('click', exportCsv);
$('btn-print').addEventListener('click', handlePrint);

$('btn-retry').addEventListener('click', () => {
  clearReportsCache();
  loadReport();
});

readStateFromUrl();
loadReport();
