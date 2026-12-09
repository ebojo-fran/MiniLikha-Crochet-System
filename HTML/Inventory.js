import { mountNavigation } from './navigationClient.js';
import { supabase } from '../src/lib/supabaseClient.js';
import { getProducedUnitIncrease } from '../src/lib/materialConsumption.js';

const API = {
  base: '/api',
  products: '/products',
  materials: '/raw-materials',
};

const MATERIALS_REQUIRED_TABLE = 'materials_required';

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
// A variation's own Re-Order level wins; older rows without one share the item's level.
const variationThreshold = (owner, variation) => (
  Number.isFinite(variation.reorderLevel) ? variation.reorderLevel : variationMinimum(owner)
);
// Column names are matched case-insensitively (e.g. material_sku finds material_SKU) and the real key is returned.
const findField = (row, names) => {
  const keys = Object.keys(row);
  for (const name of names) {
    const key = keys.find(k => k.toLowerCase() === name.toLowerCase());
    if (key) return key;
  }
  return undefined;
};

function buildFallbackMaterialVariations(row, id, variationNameField, defaultStock, imageField) {
  const rawNames = variationNameField && row[variationNameField] != null
    ? String(row[variationNameField]).trim()
    : '';
  const names = rawNames
    ? rawNames.split(',').map(name => name.trim()).filter(Boolean)
    : ['Default'];

  if (names.length <= 1) {
    return [{
      id: `${id}-0`,
      name: names[0] || 'Default',
      stock: defaultStock,
      image: imageField ? row[imageField] || null : null,
    }];
  }

  // Split total stock across listed variations when individual variation rows aren't stored separately
  const baseStock = Math.floor(defaultStock / names.length);
  const remainder = defaultStock % names.length;
  return names.map((name, index) => ({
    id: `${id}-${index}`,
    name,
    stock: baseStock + (index < remainder ? 1 : 0),
    image: imageField ? row[imageField] || null : null,
  }));
}

function normalizeRawMaterial(row) {
  const idField = findField(row, ['id', 'raw_material_id', 'material_id', 'material_sku', 'sku']);
  const nameField = findField(row, ['name', 'material_name', 'raw_material_name', 'item_name']);
  const stockField = findField(row, [
    'current_stock', 'currentStock', 'material_stock', 'stock', 'quantity',
    'material_quantity', 'stock_quantity', 'quantity_in_stock', 'variation_quantity',
  ]);
  if (!idField || !nameField || !stockField) {
    throw new Error('A raw_materials row is missing its id, name, or stock field.');
  }

  const id = String(row[idField]);
  const variationsField = findField(row, ['variations', 'material_variations']);
  let savedVariations = variationsField ? row[variationsField] : null;
  if (typeof savedVariations === 'string') {
    try {
      savedVariations = JSON.parse(savedVariations);
    } catch (error) {
      throw new Error(`Raw material ${id} has invalid variations data.`);
    }
  }

  const reorderField = findField(row, [
    're-order_level', 'reorder_level', 'reorderLevel', 'low_stock_threshold',
    'lowstock_threshold', 'lowstock_thereshold', 'min_stock', 'minStock',
  ]);
  const categoryField = findField(row, [
    'category', 'material_category', 'raw_material_category', 'material_type',
  ]);
  const variationNameField = findField(row, [
    'material_variation', 'variation_name', 'variant_name', 'material_variant', 'variation', 'unit', 'color',
  ]);
  const imageField = findField(row, ['variation_image', 'image', 'image_url']);
  const skuField = findField(row, ['material_sku', 'sku']);
  const materialImageField = findField(row, ['material_image']);
  const defaultStock = Number(row[stockField]) || 0;
  const variations = Array.isArray(savedVariations) && savedVariations.length
    ? savedVariations.map((variation, index) => ({
      id: String(variation.id ?? `${id}-${index}`),
      name: String(variation.name ?? variation.variation_name ?? variation.variant_name ?? variation.unit ?? 'Default'),
      stock: Number(variation.stock ?? variation.quantity ?? variation.variation_quantity) || 0,
      image: variation.image ?? variation.variation_image ?? null,
      ...(variation.reorder_level ?? variation.reorderLevel) != null
        ? { reorderLevel: Number(variation.reorder_level ?? variation.reorderLevel) || 0 }
        : {},
    }))
    : buildFallbackMaterialVariations(row, id, variationNameField, defaultStock, imageField);
  const currentStock = variations.reduce((sum, variation) => sum + variation.stock, 0);
  const reorderLevel = reorderField ? Number(row[reorderField]) || 0 : 0;

  return {
    id,
    sku: skuField && row[skuField] ? String(row[skuField]) : '',
    image: materialImageField ? row[materialImageField] || null : null,
    name: String(row[nameField]),
    category: String(categoryField ? row[categoryField] || 'Uncategorized' : 'Uncategorized'),
    currentStock,
    reorderLevel,
    status: getStockStatus(currentStock, reorderLevel),
    variations,
  };
}

function normalizeFinishedGoods(rows, products) {
  const productsById = new Map(products.map(product => [String(product.product_id), product]));
  const grouped = new Map();

  products.forEach(product => {
    const productId = String(product.product_id);
    grouped.set(productId, {
      productId,
      source: product,
      sku: String(product.product_sku || productId),
      name: String(product.product_name || `Product ${productId}`),
      type: String(product.product_category || 'Uncategorized'),
      status: String(product.product_status || 'Active'),
      minStock: Number(product.lowstock_thereshold) || 0,
      variations: [],
    });
  });

  rows.forEach(row => {
    const productId = String(row.product_id);
    const product = productsById.get(productId);
    if (!grouped.has(productId)) {
      grouped.set(productId, {
        productId,
        source: product,
        sku: String(product?.product_sku || productId),
        name: String(product?.product_name || `Product ${productId}`),
        type: String(product?.product_category || 'Uncategorized'),
        status: String(product?.product_status || 'Active'),
        minStock: Number(product?.lowstock_thereshold) || 0,
        variations: [],
      });
    }
    grouped.get(productId).variations.push({
      id: row.id,
      name: String(row.variation_name || 'Default'),
      stock: Number(row.variation_quantity) || 0,
      image: row.variation_image || null,
    });
  });

  return Array.from(grouped.values()).map(product => {
    if (product.variations.length === 0) {
      const variationNames = String(product.source?.product_variations || '')
        .split(',')
        .map(name => name.trim())
        .filter(Boolean);
      product.variations = (variationNames.length ? variationNames : ['Default']).map((name, index) => ({
        id: `catalog-${product.productId}-${index}`,
        name,
        stock: 0,
        image: null,
      }));
    }

    return {
      ...product,
      stock: product.variations.reduce((sum, variation) => sum + variation.stock, 0),
    };
  });
}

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
      const rows = (owner.item.variations || [])
        .map((variation, index) => ({ variation, index }))
        .filter(({ variation }) => state.statusFilter === 'All'
          || getStockStatus(variation.stock, variationThreshold(owner, variation)) === state.statusFilter);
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
  $('#addMaterialBtn').hidden = state.section !== 'materials';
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
    const total = ownerTotal(owner);
    const totalClass = statusKey(getStockStatus(total, ownerMinimum(owner)));
    const id = ownerId(owner);
    const displayId = owner.kind === 'material' ? (owner.item.sku || id) : id;
    const category = owner.kind === 'product'
      ? typeBadge(owner.item.type)
      : `<span class="muted-sm">${escapeHtml(owner.item.category)}</span>`;

    const trs = rows.map(({ variation, index }, rowIndex) => {
      const minimum = variationThreshold(owner, variation);
      const image = variation.image || owner.item.image;
      const lead = image
        ? `<img src="${escapeHtml(image)}" alt="">`
        : '<span class="dot"></span>';
      return `
        <tr class="${rowIndex > 0 ? 'row-extra' : ''}">
          <td class="mono">${escapeHtml(displayId)}</td>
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

async function updateStockWithReason(rpcName, id, newQty, changeType, note) {
  const { error } = await supabase.rpc(rpcName, {
    p_id: Number(id),
    p_new_quantity: Number(newQty),
    p_change_type: changeType,
    p_note: note ?? null,
  });
  if (!error) return true;
  const code = String(error.code ?? '');
  const msg = String(error.message ?? '').toLowerCase();
  if (code === '42883' || code === 'PGRST202' || msg.includes('could not find the function')) {
    return false;
  }
  throw error;
}

/* --------------------- Raw Material Stock Deduction ---------------- */
async function deductRawMaterialsForProduction(productId, producedUnits) {
  const units = Number(producedUnits) || 0;
  if (units <= 0) return;

  const { data: requirements, error: reqError } = await supabase
    .from(MATERIALS_REQUIRED_TABLE)
    .select('material_id,material_name,color,quantity_required')
    .eq('product_id', productId);

  if (reqError) throw reqError;
  if (!Array.isArray(requirements) || requirements.length === 0) return;

  const { data: rawRows, error: rawError } = await supabase
    .from('raw_materials')
    .select('*');

  if (rawError) throw rawError;
  if (!Array.isArray(rawRows) || rawRows.length === 0) return;

  for (const req of requirements) {
    const qtyPerUnit = Number(req.quantity_required) || 0;
    const totalToDeduct = qtyPerUnit * units;
    if (totalToDeduct <= 0) continue;

    const reqId = String(req.material_id ?? '').trim();
    const reqName = String(req.material_name ?? '').trim().toLowerCase();
    const reqColor = String(req.color ?? '').trim().toLowerCase();

    // Find matching raw_materials row(s) by id first, then by material_name / name
    let candidates = rawRows.filter(row => {
      const idField = findField(row, ['id', 'raw_material_id', 'material_id', 'material_sku', 'sku']);
      return idField && String(row[idField]).trim() === reqId;
    });

    if (candidates.length === 0 && reqName) {
      candidates = rawRows.filter(row => {
        const nameField = findField(row, ['material_name', 'name', 'raw_material_name', 'item_name']);
        return nameField && String(row[nameField] ?? '').trim().toLowerCase() === reqName;
      });
    }

    if (candidates.length === 0) continue;

    // Prefer a row whose color/variation column matches req.color when multiple rows share the material
    let targetRow = candidates[0];
    if (reqColor && candidates.length > 1) {
      const colorMatch = candidates.find(row => {
        const varField = findField(row, ['color', 'material_variation', 'variation_name', 'variant_name', 'variation']);
        if (!varField) return false;
        const val = String(row[varField] ?? '').toLowerCase();
        return val === reqColor || val.split(',').map(s => s.trim()).includes(reqColor);
      });
      if (colorMatch) targetRow = colorMatch;
    }

    const pkField = findField(targetRow, ['id', 'raw_material_id', 'material_id']);
    const stockField = findField(targetRow, [
      'variation_quantity', 'current_stock', 'currentStock', 'material_stock',
      'stock', 'quantity', 'material_quantity', 'stock_quantity', 'quantity_in_stock',
    ]);
    if (!pkField || !stockField) continue;

    const currentRowStock = Number(targetRow[stockField]) || 0;
    const newRowStock = Math.max(0, currentRowStock - totalToDeduct);
    targetRow[stockField] = newRowStock;

    const patch = { [stockField]: newRowStock };

    // Also update nested variations JSON array if the table stores per-color stock inside `variations`
    const variationsField = findField(targetRow, ['variations', 'material_variations']);
    if (variationsField && targetRow[variationsField] != null) {
      let parsedVariations = targetRow[variationsField];
      const wasString = typeof parsedVariations === 'string';
      if (wasString) {
        try {
          parsedVariations = JSON.parse(parsedVariations);
        } catch (e) {
          parsedVariations = null;
        }
      }

      if (Array.isArray(parsedVariations) && parsedVariations.length > 0) {
        let deductedInVariation = false;
        const updatedVariations = parsedVariations.map(v => {
          const vName = String(v.name ?? v.variation_name ?? v.variant_name ?? '').trim().toLowerCase();
          if (!deductedInVariation && (!reqColor || vName === reqColor)) {
            deductedInVariation = true;
            const prev = Number(v.stock ?? v.quantity ?? v.variation_quantity) || 0;
            const next = Math.max(0, prev - totalToDeduct);
            return {
              ...v,
              ...(v.stock !== undefined ? { stock: next } : {}),
              ...(v.quantity !== undefined ? { quantity: next } : {}),
              ...(v.variation_quantity !== undefined ? { variation_quantity: next } : {}),
            };
          }
          return v;
        });

        if (deductedInVariation) {
          const summed = updatedVariations.reduce(
            (sum, v) => sum + (Number(v.stock ?? v.quantity ?? v.variation_quantity) || 0),
            0
          );
          targetRow[stockField] = summed;
          patch[stockField] = summed;
          targetRow[variationsField] = wasString ? JSON.stringify(updatedVariations) : updatedVariations;
          patch[variationsField] = targetRow[variationsField];
        }
      }
    }

    const reorderField = findField(targetRow, [
      're-order_level', 'reorder_level', 'reorderLevel', 'low_stock_threshold',
      'lowstock_threshold', 'lowstock_thereshold', 'min_stock', 'minStock',
    ]);
    const statusField = findField(targetRow, ['status', 'material_status']);
    if (statusField) {
      const reorderLevel = reorderField ? Number(targetRow[reorderField]) || 0 : 0;
      const newStatus = getStockStatus(patch[stockField], reorderLevel);
      targetRow[statusField] = newStatus;
      patch[statusField] = newStatus;
    }

    const usedRpc = stockField === 'variation_quantity'
      ? await updateStockWithReason(
          'update_raw_material_stock',
          targetRow[pkField],
          patch[stockField],
          'production',
          `Consumed for product #${productId} (${units} unit${units === 1 ? '' : 's'})`
        )
      : false;

    const remainingPatch = usedRpc
      ? Object.fromEntries(Object.entries(patch).filter(([k]) => k !== stockField))
      : patch;

    if (Object.keys(remainingPatch).length > 0) {
      const { error: updateError } = await supabase
        .from('raw_materials')
        .update(remainingPatch)
        .eq(pkField, targetRow[pkField]);

      if (updateError) throw updateError;
    }
  }

  // Reload raw materials in memory so switching to the Raw Materials tab shows updated stock immediately
  const { data: refreshedMaterials, error: refreshError } = await supabase
    .from('raw_materials')
    .select('*');
  if (!refreshError && Array.isArray(refreshedMaterials)) {
    state.materials = refreshedMaterials.map(normalizeRawMaterial);
    state.materialCategories = [...new Set(state.materials.map(material => material.category))].sort();
  }
}

async function persistFinishedGoodsVariations(productId, variations, previousVariations = []) {
  const prevById = new Map(previousVariations.map(v => [String(v.id), v]));
  const existingRows = variations.filter(v => Number.isFinite(Number(v.id)));
  const newRows = variations.filter(v => !Number.isFinite(Number(v.id)));

  for (const v of existingRows) {
    const prev = prevById.get(String(v.id));
    const prevStock = prev ? Number(prev.stock) || 0 : 0;
    const changeType = v.stock > prevStock ? 'production' : 'adjustment';
    const usedRpc = await updateStockWithReason(
      'update_finished_good_stock',
      v.id,
      v.stock,
      changeType,
      changeType === 'production' ? `Produced ${v.stock - prevStock} unit(s)` : 'Inventory adjustment'
    );

    if (!usedRpc || (prev && prev.name !== v.name)) {
      const patch = usedRpc
        ? { variation_name: v.name }
        : { variation_name: v.name, variation_quantity: v.stock };
      const { error } = await supabase
        .from('finished_goods')
        .update(patch)
        .eq('id', Number(v.id));
      if (error) throw error;
    }
  }

  if (newRows.length > 0) {
    const insertPayload = newRows.map(v => ({
      product_id: Number(productId),
      variation_name: v.name,
      variation_quantity: v.stock,
      variation_image: v.image || null,
    }));
    const { data: inserted, error } = await supabase
      .from('finished_goods')
      .insert(insertPayload)
      .select('id,product_id,variation_name,variation_quantity,variation_image');
    if (error) throw error;

    let idx = 0;
    return variations.map(v => {
      if (Number.isFinite(Number(v.id))) return v;
      const saved = inserted?.[idx++];
      return saved
        ? { id: saved.id, name: saved.variation_name, stock: Number(saved.variation_quantity) || 0, image: saved.variation_image || null }
        : v;
    });
  }

  return variations;
}

/* ----------------------------- Saving ------------------------------ */
async function saveOwner(owner, variations) {
  const total = variations.reduce((sum, v) => sum + v.stock, 0);

  if (owner.kind === 'product') {
    const producedUnits = getProducedUnitIncrease(owner.item.variations, variations);
    const savedVariations = await persistFinishedGoodsVariations(
      owner.item.productId,
      variations,
      owner.item.variations
    );

    await deductRawMaterialsForProduction(owner.item.productId, producedUnits);

    const updatedProduct = {
      ...owner.item,
      variations: savedVariations,
      stock: total,
    };
    replaceItem(state.products, 'sku', updatedProduct);
  } else {
    const prevStock = Number(owner.item.currentStock) || 0;
    const changeType = total > prevStock ? 'restock' : 'adjustment';
    const updatedItem = {
      ...owner.item,
      variations,
      currentStock: total,
      status: getStockStatus(total, owner.item.reorderLevel),
    };
    const usedRpc = total !== prevStock
      ? await updateStockWithReason(
          'update_raw_material_stock',
          owner.item.id,
          total,
          changeType,
          changeType === 'restock' ? `Restocked ${total - prevStock} unit(s)` : 'Inventory adjustment'
        )
      : false;

    const dbPatch = usedRpc
      ? {
          material_variation: variations.map(v => v.name).join(', '),
          status: updatedItem.status,
        }
      : {
          variation_quantity: total,
          material_variation: variations.map(v => v.name).join(', '),
          status: updatedItem.status,
        };
    const { error } = await supabase
      .from('raw_materials')
      .update(dbPatch)
      .eq('id', owner.item.id);
    if (error) throw error;
    replaceItem(state.materials, 'id', updatedItem);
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
  const stockValue = $('#editStock').value.trim();
  const stock = stockValue === '' ? 0 : Number(stockValue);
  const button = $('#editSave');

  if (!Number.isInteger(stock) || stock < 0) {
    const error = $('#editError');
    error.textContent = 'Enter a whole-number stock quantity.';
    error.hidden = false;
    return;
  }

  button.disabled = true;
  try {
    const variations = owner.item.variations.map((v, i) =>
      i === index ? { ...v, name: name || v.name, stock } : v);
    await saveOwner(owner, variations);
    if (typeof window.refreshLowStockAlerts === 'function') window.refreshLowStockAlerts();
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
        const { error } = await supabase
          .from('raw_materials')
          .delete()
          .eq('id', owner.item.id);
        if (error) throw error;
        state.materials = state.materials.filter(m => m.id !== owner.item.id);
      }
    } else {
      const targetVariation = owner.item.variations[index];
      if (owner.kind === 'product' && Number.isFinite(Number(targetVariation?.id))) {
        const { error } = await supabase
          .from('finished_goods')
          .delete()
          .eq('id', Number(targetVariation.id));
        if (error) throw error;
      }
      await saveOwner(owner, owner.item.variations.filter((_, i) => i !== index));
    }
    if (typeof window.refreshLowStockAlerts === 'function') window.refreshLowStockAlerts();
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
const addMaterialModal = $('#addMaterialModal');
const colorCheckboxGrid = $('#colorCheckboxGrid');
const colorFieldsList = $('#colorFieldsList');

const DEFAULT_MATERIAL_CATEGORIES = ['Yarn', 'Thread', 'Filling', 'Accessories'];
const DEFAULT_COLORS = [
  'Pink', 'Red', 'Orange',
  'Yellow', 'Green', 'Blue',
  'Light Blue', 'Purple', 'Brown',
  'Black', 'White', 'Grey',
  'Default',
];

const addMaterialForm = {
  colors: [...DEFAULT_COLORS],
  checked: new Set(),
  quantities: new Map(),   // color -> last typed quantity, kept if a box is unchecked then rechecked
  reorders: new Map(),     // color -> last typed re-order level
  image: null,             // compressed data URL
};

const sameText = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function showAddMaterialError(message, focusEl) {
  const el = $('#addMaterialError');
  el.textContent = message;
  el.hidden = false;
  if (focusEl) {
    focusEl.classList.add('is-invalid');
    focusEl.focus?.();
  }
}

function clearAddMaterialErrors() {
  $('#addMaterialError').hidden = true;
  addMaterialModal.querySelectorAll('.is-invalid').forEach(el => el.classList.remove('is-invalid'));
}

/* Category select: built-in categories + any already used in the database */
function renderMaterialCategoryOptions(selected = '') {
  const categories = [...new Set([
    ...DEFAULT_MATERIAL_CATEGORIES,
    ...state.materialCategories.filter(c => c && c !== 'Uncategorized'),
  ])];
  $('#addMaterialCategory').innerHTML =
    '<option value="" disabled>Select Category</option>' +
    categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  $('#addMaterialCategory').value = selected;
}

function addNewCategory() {
  const input = $('#newCategoryInput');
  const name = input.value.trim();
  if (!name) { input.focus(); return; }
  const select = $('#addMaterialCategory');
  const existing = Array.from(select.options).find(o => o.value && sameText(o.value, name));
  if (existing) {
    select.value = existing.value;
  } else {
    select.add(new Option(name, name));
    select.value = name;
  }
  input.value = '';
  $('#newCategoryRow').hidden = true;
  select.classList.remove('is-invalid');
}

/* Color checkboxes */
function renderColorCheckboxes() {
  colorCheckboxGrid.innerHTML = addMaterialForm.colors.map((color, i) => `
    <label class="color-checkbox">
      <input type="checkbox" value="${escapeHtml(color)}" id="color-${i}" ${addMaterialForm.checked.has(color) ? 'checked' : ''}>
      <span>${escapeHtml(color)}</span>
    </label>`).join('');
}

function renderColorFields() {
  // Keep the order of the checkbox grid, not the order they were ticked.
  const selected = addMaterialForm.colors.filter(color => addMaterialForm.checked.has(color));
  colorFieldsList.innerHTML = selected.map((color, i) => `
    <div class="color-stock-card">
      <span class="color-stock-name">${escapeHtml(color)}</span>
      <label class="color-stock-field color-unit-field" for="qty-${i}">
        Quantity
        <input id="qty-${i}" class="input color-qty" type="number" min="0" step="1"
          data-color="${escapeHtml(color)}" value="${escapeHtml(addMaterialForm.quantities.get(color) ?? 0)}">
      </label>
      <label class="color-stock-field color-unit-field" for="reorder-${i}">
        Re-Order
        <input id="reorder-${i}" class="input color-reorder" type="number" min="0" step="1"
          data-color="${escapeHtml(color)}" value="${escapeHtml(addMaterialForm.reorders.get(color) ?? 0)}">
      </label>
    </div>`).join('');
}

colorCheckboxGrid.addEventListener('change', event => {
  const box = event.target.closest('input[type="checkbox"]');
  if (!box) return;
  if (box.checked) addMaterialForm.checked.add(box.value);
  else addMaterialForm.checked.delete(box.value);
  colorCheckboxGrid.classList.remove('is-invalid');
  renderColorFields();
});

colorFieldsList.addEventListener('input', event => {
  const input = event.target;
  if (input.classList.contains('color-qty')) addMaterialForm.quantities.set(input.dataset.color, input.value);
  if (input.classList.contains('color-reorder')) addMaterialForm.reorders.set(input.dataset.color, input.value);
});

function addNewColor() {
  const input = $('#newColorInput');
  const name = input.value.trim();
  if (!name) { input.focus(); return; }
  const existing = addMaterialForm.colors.find(c => sameText(c, name));
  const color = existing || name;
  if (!existing) addMaterialForm.colors.push(color);
  addMaterialForm.checked.add(color);       // a new color is ticked straight away
  input.value = '';
  $('#newColorRow').hidden = true;
  renderColorCheckboxes();
  renderColorFields();
  colorFieldsList.querySelector(`.color-qty[data-color="${CSS.escape(color)}"]`)?.focus();
}

/* Image: shrink to max 400px JPEG so it fits comfortably in a table column */
function compressImage(file, maxSize = 400) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('That file is not a supported image.'));
      img.onload = () => {
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function setImagePreview(dataUrl) {
  addMaterialForm.image = dataUrl;
  const preview = $('#addMaterialImagePreview');
  preview.hidden = !dataUrl;
  $('#addMaterialImagePlaceholder').hidden = Boolean(dataUrl);
  if (dataUrl) preview.src = dataUrl;
  else preview.removeAttribute('src');
}

$('#addMaterialImage').addEventListener('change', async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    setImagePreview(await compressImage(file));
    clearAddMaterialErrors();
  } catch (error) {
    setImagePreview(null);
    showAddMaterialError(error.message);
  }
});

/* Open / reset */
function resetAddMaterialForm() {
  $('#addMaterialSku').value = '';
  $('#addMaterialName').value = '';
  renderMaterialCategoryOptions('');
  $('#addMaterialSupplier').value = '';
  $('#addMaterialPrice').value = '0';
  $('#addMaterialUnit').value = '';
  $('#addMaterialImage').value = '';
  $('#newCategoryInput').value = '';
  $('#newColorInput').value = '';
  $('#newCategoryRow').hidden = true;
  $('#newColorRow').hidden = true;
  setImagePreview(null);
  addMaterialForm.colors = [...DEFAULT_COLORS];
  addMaterialForm.checked.clear();
  addMaterialForm.quantities.clear();
  addMaterialForm.reorders.clear();
  renderColorCheckboxes();
  renderColorFields();
  clearAddMaterialErrors();
}

function openAddMaterialModal() {
  resetAddMaterialForm();
  addMaterialModal.hidden = false;
  $('#addMaterialSku').focus();
}

/* Save */
const REQUIRED_MATERIAL_FIELDS = { SKU: ['material_SKU', 'material_sku', 'sku'] };

async function getRawMaterialColumns() {
  const { data, error } = await supabase.from('raw_materials').select('*').limit(1);
  if (error || !data?.length) return null;
  return Object.keys(data[0]);
}

function matchPayloadToColumns(payload, columns) {
  const matched = {};
  const dropped = [];
  Object.entries(payload).forEach(([key, value]) => {
    const column = columns.find(c => c.toLowerCase() === key.toLowerCase());
    if (column) matched[column] = value;
    else dropped.push(key);
  });
  return { matched, dropped };
}

async function insertRawMaterial(payload) {
  const cleanSku = String(payload.material_SKU ?? '').trim();
  if (!cleanSku) {
    throw new Error('SKU cannot be empty.');
  }

  let attemptPayload = { ...payload, material_SKU: cleanSku };
  const dropped = [];
  const columns = await getRawMaterialColumns();
  if (columns) {
    const result = matchPayloadToColumns(attemptPayload, columns);
    attemptPayload = {
      ...result.matched,
      material_SKU: cleanSku,
    };
    dropped.push(...result.dropped);
  }

  const assertRequired = () => {
    const hasSku = Boolean(String(attemptPayload.material_SKU ?? '').trim());
    if (!hasSku) {
      const lost = Object.entries(REQUIRED_MATERIAL_FIELDS)
        .find(([, keys]) => keys.every(key => dropped.includes(key)));
      if (lost) {
        throw new Error(`The raw_materials table has no column for the ${lost[0]} (expected "${lost[1][0]}").`);
      }
    }
  };
  assertRequired();

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const { data, error } = await supabase
      .from('raw_materials')
      .insert([attemptPayload])
      .select('*');

    if (!error) {
      if (dropped.length) console.warn('raw_materials has no column(s) for:', dropped.join(', '));
      return data?.[0] || attemptPayload;
    }

    const missing = String(error.message || '').match(/Could not find the '([^']+)' column/i);
    if (missing && Object.prototype.hasOwnProperty.call(attemptPayload, missing[1])) {
      delete attemptPayload[missing[1]];
      dropped.push(missing[1]);
      assertRequired();
      continue;
    }
    throw error;
  }
  throw new Error('Supabase rejected too many raw-material fields.');
}

async function saveNewRawMaterial() {
  clearAddMaterialErrors();
  const skuInput = $('#addMaterialSku');
  const nameInput = $('#addMaterialName');
  const categorySelect = $('#addMaterialCategory');
  const supplierSelect = $('#addMaterialSupplier');
  const priceInput = $('#addMaterialPrice');

  const sku = skuInput.value.trim();
  const name = nameInput.value.trim();
  const category = categorySelect.value;
  const supplier = supplierSelect.value;
  const price = Number(priceInput.value);
  const unit = $('#addMaterialUnit').value.trim();

  if (!sku) return showAddMaterialError('Enter a SKU.', skuInput);
  if (state.materials.some(m => sameText(m.sku || m.id, sku))) {
    return showAddMaterialError(`SKU ${sku} is already used by another material.`, skuInput);
  }
  if (!name) return showAddMaterialError('Enter a material name.', nameInput);
  if (!category) return showAddMaterialError('Select a category.', categorySelect);
  if (!supplier) return showAddMaterialError('Select a supplier.', supplierSelect);
  if (!Number.isFinite(price) || price < 0) return showAddMaterialError('Price must be 0 or more.', priceInput);

  const qtyInputs = Array.from(colorFieldsList.querySelectorAll('.color-qty'));
  if (!qtyInputs.length) {
    colorCheckboxGrid.classList.add('is-invalid');
    return showAddMaterialError('Tick at least one color variation.', colorCheckboxGrid.querySelector('input'));
  }
  const notWholeNumber = input => {
    const n = Number(input.value);
    return input.value === '' || !Number.isInteger(n) || n < 0;
  };
  const badQty = qtyInputs.find(notWholeNumber);
  if (badQty) return showAddMaterialError(`Quantity for ${badQty.dataset.color} must be a whole number, 0 or more.`, badQty);
  const reorderInputs = Array.from(colorFieldsList.querySelectorAll('.color-reorder'));
  const badReorder = reorderInputs.find(notWholeNumber);
  if (badReorder) return showAddMaterialError(`Re-Order for ${badReorder.dataset.color} must be a whole number, 0 or more.`, badReorder);

  const variations = qtyInputs.map((input, i) => {
    const qty = Number(input.value);
    const reorder = Number(reorderInputs[i].value);
    const color = input.dataset.color;
    return {
      id: `${sku}-${color}`.toLowerCase().replace(/\s+/g, '-'),
      name: color,
      stock: qty,
      quantity: qty,
      variation_quantity: qty,
      reorder_level: reorder,
    };
  });
  const totalStock = variations.reduce((sum, v) => sum + v.stock, 0);
  // The item-level re-order point is the sum of its colors' re-order points (used for the Total column).
  const reorderLevel = variations.reduce((sum, v) => sum + v.reorder_level, 0);
  const materialStatus = getStockStatus(totalStock, reorderLevel);

  const payload = {
    material_SKU: sku,
    material_name: name,
    material_category: category,
    material_price: Math.round(price),
    're-order_level': Math.round(reorderLevel),
    status: materialStatus,
    material_variation: variations.map(v => v.name).join(', '),
    material_unit: unit || null,
    variation_quantity: totalStock,
    material_image: addMaterialForm.image || null,
  };

  const button = $('#addMaterialSave');
  button.disabled = true;
  button.textContent = 'Saving…';
  try {
    await insertRawMaterial(payload);
    closeModal(addMaterialModal);
    await loadData();
    if (typeof window.refreshLowStockAlerts === 'function') window.refreshLowStockAlerts();
  } catch (error) {
    showAddMaterialError(`Couldn't save this raw material. ${error.message}`);
  } finally {
    button.disabled = false;
    button.textContent = 'Save Material';
  }
}

function toggleInlineRow(row, input) {
  row.hidden = !row.hidden;
  if (!row.hidden) input.focus();
}

$('#addMaterialBtn').addEventListener('click', openAddMaterialModal);
$('#addMaterialSave').addEventListener('click', saveNewRawMaterial);
$('#addCategoryToggle').addEventListener('click', () => toggleInlineRow($('#newCategoryRow'), $('#newCategoryInput')));
$('#addColorToggle').addEventListener('click', () => toggleInlineRow($('#newColorRow'), $('#newColorInput')));
$('#newCategoryAdd').addEventListener('click', addNewCategory);
$('#newColorAdd').addEventListener('click', addNewColor);
$('#newCategoryInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addNewCategory(); } });
$('#newColorInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addNewColor(); } });
addMaterialModal.addEventListener('input', event => event.target.classList?.remove('is-invalid'));
addMaterialModal.addEventListener('change', event => event.target.classList?.remove('is-invalid'));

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

[addMaterialModal, editModal, removeModal].forEach(modal => {
  modal.addEventListener('click', event => {
    if (event.target.closest('[data-close]')) closeModal(modal);
  });
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (!addMaterialModal.hidden) closeModal(addMaterialModal);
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
    const [finishedGoodsResult, productsResult, materialsResult] = await Promise.all([
      supabase
        .from('finished_goods')
        .select('id,product_id,variation_name,variation_quantity,variation_image')
        .order('id'),
      supabase
        .from('product_management')
        .select('product_id,product_sku,product_name,product_category,product_status,lowstock_thereshold,product_variations'),
      supabase
        .from('raw_materials')
        .select('*'),
    ]);
    if (finishedGoodsResult.error) throw finishedGoodsResult.error;
    if (productsResult.error) throw productsResult.error;
    if (materialsResult.error) throw materialsResult.error;

    state.products = normalizeFinishedGoods(finishedGoodsResult.data || [], productsResult.data || []);
    state.materials = (materialsResult.data || []).map(normalizeRawMaterial);
    state.productTypes = [...new Set(state.products.map(product => product.type))].sort();
    state.materialCategories = [...new Set(state.materials.map(material => material.category))].sort();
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