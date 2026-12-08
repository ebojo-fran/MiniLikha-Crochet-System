import { mountNavigation } from './navigationClient.js';

/* ---------- Configuration ----------
 * Point these at your backend. Nothing on this page is hard-coded;
 * every row comes from these endpoints.
 *
 * GET /api/customers
 *   -> [{ id, name, email, contactNumber, totalOrders, totalSpent, lastOrder,
 *         address: { street, barangay, city, province, region, postalCode } }]
 *
 * GET /api/customers/:id/transactions
 *   -> [{ id, date, items: [{ product, variation, quantity, amount }] }]
 */
const API = {
  customers: '/api/customers',
  customerTransactions: id => `/api/customers/${encodeURIComponent(id)}/transactions`,
};

/* ---------- DOM refs ---------- */
const customerRows = document.getElementById('customer-rows');
const modal = document.getElementById('order-modal');
const modalTitle = document.getElementById('order-modal-title');
const modalCustomerId = document.getElementById('modal-customer-id');
const modalTxCount = document.getElementById('modal-transaction-count');
const orderRows = document.getElementById('order-rows');

let customers = [];
let detailsController = null;

/* ---------- Helpers ---------- */
const peso = value => `₱${Number(value ?? 0).toLocaleString('en-PH')}`;

// Builds an element with text set via textContent, so database values are never parsed as HTML.
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function td(className, ...children) {
  const cell = el('td', className);
  children.forEach(child => cell.append(child));
  return cell;
}

function stateRow(tbody, colspan, message, isError = false) {
  const row = el('tr', isError ? 'state-row error' : 'state-row');
  const cell = el('td', '', message);
  cell.colSpan = colspan;
  row.append(cell);
  tbody.replaceChildren(row);
}

async function getJSON(url, signal) {
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal });
  if (!res.ok) throw new Error(`Request to ${url} failed with status ${res.status}`);
  return res.json();
}

/* ---------- Customers table ---------- */
function renderAddress(address = {}) {
  const wrap = document.createDocumentFragment();
  wrap.append(
    el('div', 'address-street', address.street ?? ''),
    el('div', 'address-area', `Brgy. ${address.barangay ?? ''}, ${address.city ?? ''}`),
    el('div', 'address-region', `${address.province ?? ''}, ${address.region ?? ''} · ${address.postalCode ?? ''}`),
  );
  return wrap;
}

function renderCustomers() {
  if (customers.length === 0) {
    stateRow(customerRows, 9, 'No customers found');
    return;
  }

  const fragment = document.createDocumentFragment();
  customers.forEach(c => {
    const row = el('tr');

    const email = el('a', 'email-link', c.email);
    email.href = `mailto:${c.email}`;

    const viewBtn = el('button', 'btn-view', 'View');
    viewBtn.type = 'button';
    viewBtn.dataset.customerId = c.id;

    row.append(
      td('cell-id', c.id ?? ''),
      td('cell-name', c.name ?? ''),
      td('cell-address', renderAddress(c.address)),
      td('cell-nowrap', email),
      td('cell-nowrap cell-tabular', c.contactNumber ?? ''),
      td('text-right cell-num', c.totalOrders ?? 0),
      td('text-right cell-amount', peso(c.totalSpent)),
      td('text-right cell-muted', c.lastOrder ?? ''),
      td('text-center', viewBtn),
    );
    fragment.append(row);
  });
  customerRows.replaceChildren(fragment);
}

async function loadCustomers() {
  stateRow(customerRows, 9, 'Loading customers…');
  try {
    customers = await getJSON(API.customers);
    renderCustomers();
  } catch (error) {
    console.error(error);
    stateRow(customerRows, 9, 'Customers could not be loaded. Refresh the page to try again.', true);
  }
}

/* ---------- Order details modal ---------- */
function renderOrders(orders) {
  modalTxCount.textContent = orders.length;

  if (orders.length === 0) {
    stateRow(orderRows, 5, 'No transaction details found');
    return;
  }

  const fragment = document.createDocumentFragment();
  orders
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .forEach(order => {
      (order.items ?? []).forEach(item => {
        const row = el('tr');
        row.append(
          td('cell-date', order.date ?? ''),
          td('cell-product', item.product ?? ''),
          td('cell-variation', item.variation ?? ''),
          td('text-right cell-num', item.quantity ?? 0),
          td('text-right cell-amount', peso(item.amount)),
        );
        fragment.append(row);
      });
    });
  orderRows.replaceChildren(fragment);
}

async function openCustomer(customer) {
  // Cancel a previous request if the user opens another customer quickly.
  detailsController?.abort();
  detailsController = new AbortController();

  modalTitle.textContent = `${customer.name} · Order Details`;
  modalCustomerId.textContent = customer.id;
  modalTxCount.textContent = '…';
  stateRow(orderRows, 5, 'Loading transactions…');
  modal.showModal();

  try {
    const orders = await getJSON(API.customerTransactions(customer.id), detailsController.signal);
    renderOrders(orders);
  } catch (error) {
    if (error.name === 'AbortError') return;
    console.error(error);
    modalTxCount.textContent = '—';
    stateRow(orderRows, 5, 'Transactions could not be loaded. Close this window and try again.', true);
  }
}

function closeModal() {
  detailsController?.abort();
  modal.close();
}

/* ---------- Events ---------- */
customerRows.addEventListener('click', event => {
  const btn = event.target.closest('.btn-view');
  if (!btn) return;
  const customer = customers.find(c => String(c.id) === btn.dataset.customerId);
  if (customer) openCustomer(customer);
});

modal.addEventListener('click', event => {
  // Close on the close button or on a click on the backdrop.
  if (event.target.closest('[data-close-modal]') || event.target === modal) closeModal();
});

modal.addEventListener('close', () => detailsController?.abort());

/* ---------- Init ---------- */
mountNavigation('customer-management').catch(error => console.error(error));
loadCustomers();