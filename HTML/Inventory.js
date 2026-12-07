import { mountNavigation } from './navigationClient.js';

/* ------------------------------------------------------------------
 * API configuration
 * All data comes from your backend. Adjust the base URL / paths to match
 * your server. Expected response shapes:
 *
 *  GET    /api/products                 -> Product[]
 *         { sku, name, type, status, stock, minStock,
 *           variations: [{ name, stock, image? }] }
 *  GET    /api/raw-materials            -> RawMaterial[]
 *         { id, name, category, currentStock, reorderLevel, status,
 *           variations: [{ name, stock, image? }] }
 *  GET    /api/product-types            -> string[]
 *  GET    /api/raw-material-categories  -> string[]
 *  PUT    /api/products/:sku            body: Product       -> Product (optional)
 *  DELETE /api/products/:sku
 *  PUT    /api/raw-materials/:id        body: RawMaterial   -> RawMaterial (optional)
 *  DELETE /api/raw-materials/:id
 * ------------------------------------------------------------------ */
const API = {
  base: '/api',
  products: '/products',
  materials: '/raw-materials',
  productTypes: '/product-types',
  materialCategories: '/raw-material-categories',
};

async function request(path, options = {}) {
  const response = await fetch(API.base + path, {
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    credentials: 'same-origin',
    ...options,
  });
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

/* ------------------------------ State ------------------------------ */
const state = {
  section: 'finished',        // 'finished' | 'materials'
  categoryFilter: 'All',
  statusFilter: 'All',
  products: [],
  materials: [],
  productTypes: [],
  materialCategories: [],
  loading: true,
  loadError: null,
  editTarget: null,           // { owner, index }
  removeTarget: null,         // { owner, index }
};

/* ----------------------------- Helpers ----------------------------- */
const $ = selector => document.querySelector(selector);
const body = $('#inventoryBody');

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
));

const splitMinimum = (minimum, count) => Math.ceil(minimum / Math.max(1, count));
const ownerId = owner => owner.kind === 'product' ? owner.item.sku : owner.item.id;
const ownerTotal = owner => owner.kind === 'product' ? owner.item.stock : owner.item.currentStock;
const ownerMinimum = owner => owner.kind === 'product' ? owner.item.minStock : owner.item.reorderLevel;
const variationMinimum = owner => splitMinimum(ownerMinimum(owner), owner.item.variations.length);

function getStockStatus(stock, minimum) {
  if (stock === 0) return 'Out of Stock';
  if (stock <= minimum) return 'Low Stock';
  return 'In Stock';
}

const statusKey = status => status === 'In Stock' ? 'in' : status === 'Low Stock' ? 'low' : 'out';

/* --------------------------- Small components ---------------------- */
const typeBadge = type => `<span class="badge badge-type">${escapeHtml(type)}</span>`;
const statusBadge = status => `<span class="badge badge-${statusKey(status)}">${escapeHtml(status)}</span>`;

function levelBar(stock, minimum) {
  const status = getStockStatus(stock, minimum);
  const ceiling = Math.max(1, minimum * 2);
  const pct = Math.min(100, Math.round((stock / ceiling) * 100));
  return `<div class="bar" role="img" aria-label="${escapeHtml(status)}"><div class="bar-fill ${statusKey(status)}" style="width:${pct}%"></div></div>`;
}

const ICON_EDIT = '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 112.828 2.828L11.828 15.828a2 2 0 01-.879.515L7 17l.657-3.95A2 2 0 019 13z"/></svg>';
const ICON_TRASH = '<svg fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>';

/* ------------------------- Derived data ---------------------------- */
function getOwners() {
  if (state.section === 'finished') {
    return state.products
      .filter(p => p.status === 'Active')
      .filter(p => state.categoryFilter === 'All' || p.type === state.categoryFilter)
      .map(item => ({ kind: 'product', item }));
  }
  return state.materials
    .filter(m => state.categoryFilter === 'All' || m.category === state.categoryFilter)
    .map(item => ({ kind: 'material', item }));
}

function getFilteredOwners() {
  return getOwners()
    .map(owner => {
      const minimum = variationMinimum(owner);
      const rows = (owner.item.variations || [])
        .map((variation, index) => ({ variation, index }))
        .filter(({ variation }) => state.statusFilter === 'All' || getStockStatus(variation.stock, minimum) === state.statusFilter);
      return { owner, rows };
    })
    .filter(({ rows }) => rows.length > 0);
}

/* ----------------------------- Render ------------------------------ */
function renderFilters() {
  const select = $('#categoryFilter');
  const options = state.section === 'finished' ? state.productTypes : state.materialCategories;
  select.innerHTML = '<option value="All">All Categories</option>' +
    options.map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('');
  select.value = state.categoryFilter;
}

function renderTabs() {
  document.querySelectorAll('.tab').forEach(tab => {
    const active = tab.dataset.section === state.section;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  $('#thId').textContent = state.section === 'finished' ? 'SKU' : 'Material ID';
  $('#thName').textContent = state.section === 'finished' ? 'Product' : 'Materials';
}

function renderTable() {
  if (state.loading) {
    body.innerHTML = '<tr><td colspan="9" class="empty">Loading inventory…</td></tr>';
    return;
  }
  if (state.loadError) {
    body.innerHTML = `<tr><td colspan="9" class="empty error">${escapeHtml(state.loadError)}</td></tr>`;
    return;
  }

  const groups = getFilteredOwners();
  if (groups.length === 0) {
    body.innerHTML = '<tr><td colspan="9" class="empty">No inventory items match this filter</td></tr>';
    return;
  }

  body.innerHTML = groups.map(({ owner, rows }) => {
    const minimum = variationMinimum(owner);
    const total = ownerTotal(owner);
    const totalClass = statusKey(getStockStatus(total, ownerMinimum(owner)));
    const id = ownerId(owner);
    const category = owner.kind === 'product'
      ? typeBadge(owner.item.type)
      : `<span class="muted-sm">${escapeHtml(owner.item.category)}</span>`;

    const trs = rows.map(({ variation, index }, rowIndex) => {
      const lead = variation.image
        ? `<img src="${escapeHtml(variation.image)}" alt="">`
        : '<span class="dot"></span>';
      return `
        <tr class="${rowIndex > 0 ? 'row-extra' : ''}">
          <td class="mono">${escapeHtml(id)}</td>
          <td class="name">${escapeHtml(owner.item.name)}</td>
          <td>${category}</td>
          <td class="text-right num total ${totalClass}">${total}</td>
          <td><div class="variation">${lead}${escapeHtml(variation.name)}</div></td>
          <td class="text-right num">${variation.stock}</td>
          <td class="text-center">${statusBadge(getStockStatus(variation.stock, minimum))}</td>
          <td><div class="center">${levelBar(variation.stock, minimum)}</div></td>
          <td>
            <div class="actions">
              <button class="icon-btn edit" data-action="edit" data-owner="${escapeHtml(id)}" data-index="${index}" title="Edit ${escapeHtml(variation.name)}" aria-label="Edit ${escapeHtml(variation.name)}">${ICON_EDIT}</button>
              <button class="icon-btn remove" data-action="remove" data-owner="${escapeHtml(id)}" data-index="${index}" title="Remove ${escapeHtml(variation.name)}" aria-label="Remove ${escapeHtml(variation.name)}">${ICON_TRASH}</button>
            </div>
          </td>
        </tr>`;
    }).join('');

    return trs;
  }).join('');
}

function render() {
  renderTabs();
  renderFilters();
  renderTable();
}

/* ----------------------------- Saving ------------------------------ */
async function saveOwner(owner, variations) {
  const total = variations.reduce((sum, v) => sum + v.stock, 0);

  if (owner.kind === 'product') {
    const payload = { ...owner.item, variations, stock: total };
    const saved = await request(`${API.products}/${encodeURIComponent(owner.item.sku)}`, {
      method: 'PUT', body: JSON.stringify(payload),
    });
    replaceItem(state.products, 'sku', saved || payload);
  } else {
    const payload = {
      ...owner.item,
      variations,
      currentStock: total,
      status: getStockStatus(total, owner.item.reorderLevel),
    };
    const saved = await request(`${API.materials}/${encodeURIComponent(owner.item.id)}`, {
      method: 'PUT', body: JSON.stringify(payload),
    });
    replaceItem(state.materials, 'id', saved || payload);
  }
}

function replaceItem(list, key, item) {
  const i = list.findIndex(existing => existing[key] === item[key]);
  if (i >= 0) list[i] = item;
}

function findOwner(id) {
  const owner = state.section === 'finished'
    ? state.products.find(p => p.sku === id)
    : state.materials.find(m => m.id === id);
  if (!owner) return null;
  return { kind: state.section === 'finished' ? 'product' : 'material', item: owner };
}

/* ----------------------------- Modals ------------------------------ */
const editModal = $('#editModal');
const removeModal = $('#removeModal');

function openModal(modal) { modal.hidden = false; }
function closeModal(modal) {
  modal.hidden = true;
  if (modal === editModal) state.editTarget = null;
  if (modal === removeModal) state.removeTarget = null;
}

function openEdit(owner, index) {
  const variation = owner.item.variations[index];
  state.editTarget = { owner, index };
  $('#editTitle').textContent = `Edit Variation · ${owner.item.name}`;
  $('#editName').value = variation.name;
  $('#editStock').value = variation.stock;
  $('#editError').hidden = true;
  openModal(editModal);
  $('#editName').focus();
}

function openRemove(owner, index) {
  const variation = owner.item.variations[index];
  state.removeTarget = { owner, index };
  const only = owner.item.variations.length <= 1;
  $('#removeText').innerHTML =
    `Remove <strong>${escapeHtml(variation.name)}</strong> from <strong>${escapeHtml(owner.item.name)}</strong>?` +
    (only ? '<span class="remove-warning">This is the only variation — the whole item will be removed.</span>' : '');
  $('#removeError').hidden = true;
  openModal(removeModal);
}

async function submitEdit() {
  if (!state.editTarget) return;
  const { owner, index } = state.editTarget;
  const name = $('#editName').value.trim();
  const stock = Math.max(0, Number($('#editStock').value) || 0);
  const button = $('#editSave');

  button.disabled = true;
  try {
    const variations = owner.item.variations.map((v, i) =>
      i === index ? { ...v, name: name || v.name, stock } : v);
    await saveOwner(owner, variations);
    closeModal(editModal);
    renderTable();
  } catch (error) {
    const el = $('#editError');
    el.textContent = `Couldn't save changes. ${error.message}`;
    el.hidden = false;
  } finally {
    button.disabled = false;
  }
}

async function submitRemove() {
  if (!state.removeTarget) return;
  const { owner, index } = state.removeTarget;
  const button = $('#removeConfirm');

  button.disabled = true;
  try {
    if (owner.item.variations.length <= 1) {
      if (owner.kind === 'product') {
        await request(`${API.products}/${encodeURIComponent(owner.item.sku)}`, { method: 'DELETE' });
        state.products = state.products.filter(p => p.sku !== owner.item.sku);
      } else {
        await request(`${API.materials}/${encodeURIComponent(owner.item.id)}`, { method: 'DELETE' });
        state.materials = state.materials.filter(m => m.id !== owner.item.id);
      }
    } else {
      await saveOwner(owner, owner.item.variations.filter((_, i) => i !== index));
    }
    closeModal(removeModal);
    renderTable();
  } catch (error) {
    const el = $('#removeError');
    el.textContent = `Couldn't remove this variation. ${error.message}`;
    el.hidden = false;
  } finally {
    button.disabled = false;
  }
}

/* ----------------------------- Events ------------------------------ */
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    state.section = tab.dataset.section;
    state.categoryFilter = 'All';
    render();
  });
});

$('#categoryFilter').addEventListener('change', event => {
  state.categoryFilter = event.target.value;
  renderTable();
});

$('#statusFilter').addEventListener('change', event => {
  state.statusFilter = event.target.value;
  renderTable();
});

body.addEventListener('click', event => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const owner = findOwner(button.dataset.owner);
  if (!owner) return;
  const index = Number(button.dataset.index);
  if (button.dataset.action === 'edit') openEdit(owner, index);
  else openRemove(owner, index);
});

[editModal, removeModal].forEach(modal => {
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-close]')) closeModal(modal);
  });
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (!editModal.hidden) closeModal(editModal);
  if (!removeModal.hidden) closeModal(removeModal);
});

$('#editSave').addEventListener('click', submitEdit);
$('#removeConfirm').addEventListener('click', submitRemove);
[$('#editName'), $('#editStock')].forEach(input =>
  input.addEventListener('keydown', event => { if (event.key === 'Enter') submitEdit(); }));

/* ------------------------------ Init ------------------------------- */
async function loadData() {
  state.loading = true;
  state.loadError = null;
  render();
  try {
    const [products, materials, productTypes, materialCategories] = await Promise.all([
      request(API.products),
      request(API.materials),
      request(API.productTypes),
      request(API.materialCategories),
    ]);
    state.products = products || [];
    state.materials = materials || [];
    state.productTypes = productTypes || [];
    state.materialCategories = materialCategories || [];
  } catch (error) {
    console.error(error);
    state.loadError = `Couldn't load inventory. ${error.message}`;
  } finally {
    state.loading = false;
    render();
  }
}

mountNavigation('inventory').catch(error => console.error(error));
loadData();
