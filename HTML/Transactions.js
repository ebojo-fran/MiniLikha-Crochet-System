/* ==========================================================
   CONFIG — point these at your backend. No data lives here.
   ========================================================== */
const API_BASE = '/api';
const ENDPOINTS = {
  transactions: `${API_BASE}/transactions`,          // GET  -> Transaction[]
  productTypes: `${API_BASE}/product-types`,         // GET  -> string[]
  orderStatuses: `${API_BASE}/order-statuses`,       // GET  -> string[]
  updateStatus: id => `${API_BASE}/transactions/${encodeURIComponent(id)}/status`, // PATCH { status }
};

/* Table columns: map each to the field name your database returns. */
const COLUMNS = [
  { key: 'id',          label: 'Order ID' },
  { key: 'date',        label: 'Date',     format: formatDate },
  { key: 'customer',    label: 'Customer' },
  { key: 'product',     label: 'Product' },
  { key: 'productType', label: 'Type' },
  { key: 'quantity',    label: 'Qty',      className: 'num' },
  { key: 'total',       label: 'Total',    className: 'num', format: formatMoney },
  { key: 'status',      label: 'Status',   render: renderStatusCell },
];

/* ==========================================================
   STATE
   ========================================================== */
const state = {
  transactions: [],
  statuses: [],
  typeFilter: 'All',
  dateFilter: '',
};

const els = {
  typeFilter: document.getElementById('typeFilter'),
  dateFilter: document.getElementById('dateFilter'),
  clearDate:  document.getElementById('clearDate'),
  head:       document.getElementById('tableHead'),
  body:       document.getElementById('tableBody'),
  message:    document.getElementById('tableMessage'),
};

/* ==========================================================
   API
   ========================================================== */
async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.status === 204 ? null : res.json();
}

async function loadData() {
  showMessage('Loading transactions…');
  try {
    const [transactions, types, statuses] = await Promise.all([
      request(ENDPOINTS.transactions),
      request(ENDPOINTS.productTypes),
      request(ENDPOINTS.orderStatuses),
    ]);
    state.transactions = transactions ?? [];
    state.statuses = statuses ?? [];
    populateTypeOptions(types ?? []);
    render();
  } catch (err) {
    console.error(err);
    showMessage('Couldn’t load transactions. Check the server connection and refresh.', true);
  }
}

async function updateStatus(id, status, selectEl) {
  const tx = state.transactions.find(t => String(t.id) === String(id));
  if (!tx) return;
  const previous = tx.status;

  tx.status = status;            // optimistic update
  selectEl.disabled = true;
  try {
    await request(ENDPOINTS.updateStatus(id), {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  } catch (err) {
    console.error(err);
    tx.status = previous;        // roll back
    selectEl.value = previous;
    alert('Status wasn’t saved. Try again.');
  } finally {
    selectEl.disabled = false;
  }
}

/* ==========================================================
   FILTERING
   ========================================================== */
function getFiltered() {
  return state.transactions.filter(t => {
    const matchType = state.typeFilter === 'All' || t.productType === state.typeFilter;
    // Compare only YYYY-MM-DD so ISO timestamps from the DB still match
    const matchDate = !state.dateFilter || String(t.date).slice(0, 10) === state.dateFilter;
    return matchType && matchDate;
  });
}

/* ==========================================================
   RENDERING
   ========================================================== */
function populateTypeOptions(types) {
  const frag = document.createDocumentFragment();
  types.forEach(type => {
    const opt = document.createElement('option');
    opt.value = type;
    opt.textContent = type;
    frag.appendChild(opt);
  });
  els.typeFilter.appendChild(frag);
}

function renderHead() {
  const tr = document.createElement('tr');
  COLUMNS.forEach(col => {
    const th = document.createElement('th');
    th.textContent = col.label;
    if (col.className) th.className = col.className;
    tr.appendChild(th);
  });
  els.head.replaceChildren(tr);
}

function renderBody() {
  const rows = getFiltered();
  const frag = document.createDocumentFragment();

  rows.forEach(tx => {
    const tr = document.createElement('tr');
    COLUMNS.forEach(col => {
      const td = document.createElement('td');
      if (col.className) td.className = col.className;
      if (col.render) {
        td.appendChild(col.render(tx));
      } else {
        const value = tx[col.key];
        td.textContent = col.format ? col.format(value) : (value ?? '—');
      }
      tr.appendChild(td);
    });
    frag.appendChild(tr);
  });

  els.body.replaceChildren(frag);

  if (state.transactions.length === 0) {
    showMessage('No transactions yet.');
  } else if (rows.length === 0) {
    showMessage('No transactions match these filters.');
  } else {
    hideMessage();
  }
}

function renderStatusCell(tx) {
  const select = document.createElement('select');
  select.className = 'input status-select';
  select.setAttribute('aria-label', `Status for order ${tx.id}`);

  // Include the current status even if it's missing from the status list
  const options = state.statuses.includes(tx.status)
    ? state.statuses
    : [tx.status, ...state.statuses];

  options.forEach(status => {
    const opt = document.createElement('option');
    opt.value = status;
    opt.textContent = status;
    select.appendChild(opt);
  });
  select.value = tx.status;
  select.addEventListener('change', e => updateStatus(tx.id, e.target.value, select));
  return select;
}

function render() {
  els.clearDate.hidden = !state.dateFilter;
  renderBody();
}

function showMessage(text, isError = false) {
  els.message.textContent = text;
  els.message.classList.toggle('error', isError);
  els.message.hidden = false;
}

function hideMessage() {
  els.message.hidden = true;
}

/* ==========================================================
   FORMATTERS
   ========================================================== */
function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return isNaN(d) ? value : d.toLocaleDateString();
}

function formatMoney(value) {
  if (value == null || value === '') return '—';
  const n = Number(value);
  return isNaN(n) ? value : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/* ==========================================================
   EVENTS + INIT
   ========================================================== */
els.typeFilter.addEventListener('change', e => {
  state.typeFilter = e.target.value;
  render();
});

els.dateFilter.addEventListener('change', e => {
  state.dateFilter = e.target.value;
  render();
});

els.clearDate.addEventListener('click', () => {
  state.dateFilter = '';
  els.dateFilter.value = '';
  render();
});

renderHead();
loadData();