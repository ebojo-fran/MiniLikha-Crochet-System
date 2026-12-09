import { supabase } from './supabaseClient.js';

/**
 * Named multiplier for Suggested Restock Quantity:
 * suggestedRestock = max(0, (threshold * RESTOCK_MULTIPLIER) - currentStock)
 */
export const RESTOCK_MULTIPLIER = 2;

export const MANILA_TZ = 'Asia/Manila';
const MANILA_OFFSET = '+08:00';
const CACHE_TTL_MS = 30_000;

const PENDING_ACTIVE_STATUSES = new Set(['pending', 'order placed', 'processing']);

const cache = new Map();
const inflight = new Map();

export function clearReportsCache() {
  cache.clear();
  inflight.clear();
}

function cachedFetch(key, fetcher) {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.ts < CACHE_TTL_MS) {
    return Promise.resolve(hit.value);
  }
  if (inflight.has(key)) {
    return inflight.get(key);
  }
  const promise = Promise.resolve()
    .then(fetcher)
    .then(value => {
      cache.set(key, { ts: Date.now(), value });
      inflight.delete(key);
      return value;
    })
    .catch(err => {
      inflight.delete(key);
      throw err;
    });
  inflight.set(key, promise);
  return promise;
}

function isMissingRelationOrRpc(error) {
  if (!error) return false;
  const code = String(error.code ?? '');
  const msg = String(error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

/* ============================================================================
   Asia/Manila Date Range Helpers
   ============================================================================ */
export function getManilaTodayStr() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find(p => p.type === 'year')?.value;
  const m = parts.find(p => p.type === 'month')?.value;
  const d = parts.find(p => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function resolveDatePreset(preset, customStart, customEnd) {
  const today = getManilaTodayStr();
  let startDate = today;
  let endDate = today;

  if (preset === 'today') {
    startDate = today;
    endDate = today;
  } else if (preset === 'last7') {
    startDate = shiftDateStr(today, -6);
    endDate = today;
  } else if (preset === 'thisMonth') {
    startDate = `${today.slice(0, 7)}-01`;
    endDate = today;
  } else if (preset === 'custom') {
    startDate = /^\d{4}-\d{2}-\d{2}$/.test(customStart || '') ? customStart : shiftDateStr(today, -6);
    endDate = /^\d{4}-\d{2}-\d{2}$/.test(customEnd || '') ? customEnd : today;
    if (startDate > endDate) {
      const tmp = startDate;
      startDate = endDate;
      endDate = tmp;
    }
  }

  return {
    startDate,
    endDate,
    startIso: `${startDate}T00:00:00.000${MANILA_OFFSET}`,
    endIso: `${endDate}T23:59:59.999${MANILA_OFFSET}`,
  };
}

export function formatManilaDateLabel(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(`${dateStr}T12:00:00${MANILA_OFFSET}`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: MANILA_TZ,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(d);
}

/* ============================================================================
   Shared Stock Status Rule (matches Inventory.js)
   ============================================================================ */
export function computeStockStatus(quantity, threshold) {
  const qty = Number(quantity) || 0;
  const min = Number(threshold) || 0;
  if (qty <= 0) return 'Out of Stock';
  if (qty <= min) return 'Low Stock';
  return 'In Stock';
}

/* ============================================================================
   Base Snapshot Loader (used for fallback & shared lookups)
   ============================================================================ */
async function loadBaseInventoryTables() {
  return cachedFetch('base:inventory', async () => {
    const [productsRes, finishedRes, rawRes, bomRes] = await Promise.all([
      supabase
        .from('product_management')
        .select('product_id, product_sku, product_name, product_category, product_price, lowstock_thereshold, product_status, customizable'),
      supabase
        .from('finished_goods')
        .select('id, product_id, variation_name, variation_quantity'),
      supabase
        .from('raw_materials')
        .select('id, material_SKU, material_name, material_category, material_price, "re-order_level", status, material_variation, material_unit, variation_quantity'),
      supabase
        .from('materials_required')
        .select('requirement_id, product_id, material_id, material_name, color, quantity_required, unit'),
    ]);

    if (productsRes.error) throw productsRes.error;
    if (finishedRes.error) throw finishedRes.error;
    if (rawRes.error) throw rawRes.error;
    if (bomRes.error) throw bomRes.error;

    return {
      products: productsRes.data ?? [],
      finishedGoods: finishedRes.data ?? [],
      rawMaterials: rawRes.data ?? [],
      materialsRequired: bomRes.data ?? [],
    };
  });
}

/* ============================================================================
   Report 1: Inventory Valuation & Stock Summary
   ============================================================================ */
export async function fetchInventoryValuationReport() {
  return cachedFetch('report:inventory-valuation', async () => {
    const { data, error } = await supabase
      .from('v_report_inventory_valuation')
      .select('*');

    let rows;
    if (!error && Array.isArray(data)) {
      rows = data.map(r => ({
        itemType: r.item_type === 'raw_material' ? 'Raw Material' : 'Finished Good',
        rawType: r.item_type,
        itemId: r.item_id,
        sku: r.sku || '—',
        itemName: r.item_name || '—',
        category: r.category || 'Uncategorized',
        variation: r.variation || 'Default',
        quantity: Number(r.quantity) || 0,
        unitPrice: Number(r.unit_price) || 0,
        stockValue: Number(r.stock_value) || 0,
        threshold: Number(r.threshold) || 0,
        status: r.stock_status || computeStockStatus(r.quantity, r.threshold),
      }));
    } else if (!error || isMissingRelationOrRpc(error)) {
      const { products, finishedGoods, rawMaterials } = await loadBaseInventoryTables();
      const activeProducts = new Map(
        products
          .filter(p => String(p.product_status ?? 'Active').toLowerCase() === 'active')
          .map(p => [p.product_id, p])
      );

      rows = [];
      for (const fg of finishedGoods) {
        const prod = activeProducts.get(fg.product_id);
        if (!prod) continue;
        const qty = Number(fg.variation_quantity) || 0;
        const price = Number(prod.product_price) || 0;
        const threshold = Number(prod.lowstock_thereshold) || 0;
        rows.push({
          itemType: 'Finished Good',
          rawType: 'finished_good',
          itemId: fg.id,
          sku: prod.product_sku || '—',
          itemName: prod.product_name || `Product #${fg.product_id}`,
          category: prod.product_category || 'Uncategorized',
          variation: fg.variation_name || 'Default',
          quantity: qty,
          unitPrice: price,
          stockValue: qty * price,
          threshold,
          status: computeStockStatus(qty, threshold),
        });
      }

      for (const rm of rawMaterials) {
        const qty = Number(rm.variation_quantity) || 0;
        const price = Number(rm.material_price) || 0;
        const threshold = Number(rm['re-order_level']) || 0;
        rows.push({
          itemType: 'Raw Material',
          rawType: 'raw_material',
          itemId: rm.id,
          sku: rm.material_SKU || '—',
          itemName: rm.material_name || `Material #${rm.id}`,
          category: rm.material_category || 'Uncategorized',
          variation: rm.material_variation || rm.material_unit || 'Default',
          quantity: qty,
          unitPrice: price,
          stockValue: qty * price,
          threshold,
          status: computeStockStatus(qty, threshold),
        });
      }
    } else {
      throw error;
    }

    const categories = Array.from(new Set(rows.map(r => r.category).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const statuses = ['In Stock', 'Low Stock', 'Out of Stock'];

    const summary = {
      activeSkus: new Set(rows.map(r => `${r.rawType}:${r.sku}`).filter(Boolean)).size,
      totalFinishedUnits: rows.filter(r => r.rawType === 'finished_good').reduce((s, r) => s + r.quantity, 0),
      totalRawUnits: rows.filter(r => r.rawType === 'raw_material').reduce((s, r) => s + r.quantity, 0),
      estimatedStockValue: rows.reduce((s, r) => s + r.stockValue, 0),
      statusBreakdown: {
        'In Stock': rows.filter(r => r.status === 'In Stock').length,
        'Low Stock': rows.filter(r => r.status === 'Low Stock').length,
        'Out of Stock': rows.filter(r => r.status === 'Out of Stock').length,
      },
    };

    return { rows, summary, filterOptions: { categories, statuses } };
  });
}

/* ============================================================================
   Report 2: Low-Stock & Reorder Alert
   ============================================================================ */
export async function fetchLowStockReport() {
  return cachedFetch('report:low-stock', async () => {
    const valuation = await fetchInventoryValuationReport();
    const rows = valuation.rows
      .filter(r => r.quantity <= r.threshold)
      .map(r => {
        const gap = Math.max(0, r.threshold - r.quantity);
        const suggestedRestock = Math.max(0, r.threshold * RESTOCK_MULTIPLIER - r.quantity);
        return {
          itemType: r.itemType,
          rawType: r.rawType,
          itemId: r.itemId,
          sku: r.sku,
          itemName: r.variation && r.variation !== 'Default' ? `${r.itemName} (${r.variation})` : r.itemName,
          baseName: r.itemName,
          variation: r.variation,
          category: r.category,
          currentStock: r.quantity,
          threshold: r.threshold,
          gap,
          suggestedRestock,
          status: r.status,
        };
      })
      .sort((a, b) => b.gap - a.gap || a.itemName.localeCompare(b.itemName));

    const categories = Array.from(new Set(rows.map(r => r.category).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const statuses = ['Out of Stock', 'Low Stock'];

    return {
      rows,
      notes: [
        `Suggested restock formula: max(0, (threshold × ${RESTOCK_MULTIPLIER}) − current stock).`,
        'Supplier column omitted because raw_materials does not currently have a supplier column.',
      ],
      filterOptions: { categories, statuses },
    };
  });
}

/* ============================================================================
   Report 3: Raw Material Consumption & Production
   ============================================================================ */
export async function fetchMaterialConsumptionReport(range) {
  const key = `report:consumption:${range.startIso}:${range.endIso}`;
  return cachedFetch(key, async () => {
    const { data, error } = await supabase.rpc('rpc_report_material_consumption', {
      p_start: range.startIso,
      p_end: range.endIso,
    });

    if (error) {
      if (isMissingRelationOrRpc(error)) {
        return {
          rows: [],
          migrationRequired: true,
          filterOptions: { categories: [], statuses: [] },
        };
      }
      throw error;
    }

    const rows = (data ?? []).map(r => ({
      materialId: r.material_id,
      materialName: r.material_name || `Material #${r.material_id}`,
      unit: r.material_unit || 'units',
      unitsConsumed: Number(r.units_consumed) || 0,
      remainingBalance: Number(r.remaining_balance) || 0,
      productsUsed: r.products_used || '—',
    }));

    return {
      rows,
      migrationRequired: false,
      filterOptions: { categories: [], statuses: [] },
    };
  });
}

/* ============================================================================
   Report 4: Production Capacity (BOM Readiness)
   ============================================================================ */
export async function fetchProductionCapacityReport() {
  return cachedFetch('report:production-capacity', async () => {
    const { data, error } = await supabase
      .from('v_report_production_capacity')
      .select('*');

    let rows;
    if (!error && Array.isArray(data)) {
      rows = data.map(r => ({
        productId: r.product_id,
        sku: r.product_sku || '—',
        productName: r.product_name || `Product #${r.product_id}`,
        category: r.category || 'Uncategorized',
        maxProducible: Number(r.max_producible_units) || 0,
        bottleneckMaterial: r.bottleneck_material || '—',
        bottleneckStock: Number(r.bottleneck_stock) || 0,
        requiredPerUnit: Number(r.required_per_unit) || 0,
      }));
    } else if (!error || isMissingRelationOrRpc(error)) {
      const { products, rawMaterials, materialsRequired } = await loadBaseInventoryTables();
      const rawById = new Map(rawMaterials.map(rm => [String(rm.id), rm]));
      const rawByName = new Map(
        rawMaterials.map(rm => [String(rm.material_name ?? '').trim().toLowerCase(), rm])
      );
      const activeProducts = products.filter(
        p => String(p.product_status ?? 'Active').toLowerCase() === 'active'
      );

      rows = [];
      for (const prod of activeProducts) {
        const reqs = materialsRequired.filter(
          r => r.product_id === prod.product_id && Number(r.quantity_required) > 0
        );
        if (reqs.length === 0) continue;

        // Aggregate required quantity per raw material row (handles multi-color BOM entries for same material)
        const perMaterial = new Map();
        for (const req of reqs) {
          const rm =
            rawById.get(String(req.material_id ?? '').trim()) ||
            rawByName.get(String(req.material_name ?? '').trim().toLowerCase());
          const key = rm ? `id:${rm.id}` : `name:${String(req.material_name ?? req.material_id).toLowerCase()}`;
          const existing = perMaterial.get(key) ?? {
            materialName: rm?.material_name || req.material_name || `Material #${req.material_id}`,
            availableStock: rm ? Number(rm.variation_quantity) || 0 : 0,
            requiredPerUnit: 0,
          };
          existing.requiredPerUnit += Number(req.quantity_required) || 0;
          perMaterial.set(key, existing);
        }

        const evaluated = Array.from(perMaterial.values())
          .filter(m => m.requiredPerUnit > 0)
          .map(m => ({
            ...m,
            capacity: Math.floor(m.availableStock / m.requiredPerUnit),
          }));

        if (evaluated.length === 0) continue;

        const minCapacity = Math.min(...evaluated.map(e => e.capacity));
        const bottlenecks = evaluated.filter(e => e.capacity === minCapacity);

        rows.push({
          productId: prod.product_id,
          sku: prod.product_sku || '—',
          productName: prod.product_name || `Product #${prod.product_id}`,
          category: prod.product_category || 'Uncategorized',
          maxProducible: minCapacity,
          bottleneckMaterial: bottlenecks.map(b => b.materialName).join(', '),
          bottleneckStock: Math.min(...bottlenecks.map(b => b.availableStock)),
          requiredPerUnit: Math.max(...bottlenecks.map(b => b.requiredPerUnit)),
        });
      }

      rows.sort((a, b) => a.maxProducible - b.maxProducible || a.productName.localeCompare(b.productName));
    } else {
      throw error;
    }

    const categories = Array.from(new Set(rows.map(r => r.category).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    return {
      rows,
      filterOptions: { categories, statuses: [] },
    };
  });
}

/* ============================================================================
   Report 5: Order Fulfillment & Status
   ============================================================================ */
export async function fetchOrderFulfillmentReport(range) {
  const key = `report:orders:${range.startIso}:${range.endIso}`;
  return cachedFetch(key, async () => {
    const [txRes, detailRes, customerRes, productRes] = await Promise.all([
      supabase
        .from('transactions')
        .select('transaction_id, txn_code, customer_id, total_amount, payment_method, order_status, delivery_date, created_at')
        .gte('created_at', range.startIso)
        .lte('created_at', range.endIso)
        .order('created_at', { ascending: false }),
      supabase
        .from('transaction_details')
        .select('transaction_id, product_id, custom_options, custom_notes'),
      supabase
        .from('customer_management')
        .select('customer_id, customer_name'),
      supabase
        .from('product_management')
        .select('product_id, product_category, customizable'),
    ]);

    if (txRes.error) throw txRes.error;

    const customersById = new Map((customerRes.data ?? []).map(c => [c.customer_id, c.customer_name]));
    const productsById = new Map((productRes.data ?? []).map(p => [p.product_id, p]));

    const detailsByTxId = new Map();
    for (const d of detailRes.data ?? []) {
      if (!detailsByTxId.has(d.transaction_id)) detailsByTxId.set(d.transaction_id, []);
      detailsByTxId.get(d.transaction_id).push(d);
    }

    const rows = (txRes.data ?? []).map(tx => {
      const items = detailsByTxId.get(tx.transaction_id) ?? [];
      let orderType = 'N/A';
      if (items.length > 0) {
        const isCustom = items.some(item => {
          const prod = productsById.get(item.product_id);
          const hasOptions =
            item.custom_options &&
            typeof item.custom_options === 'object' &&
            Object.keys(item.custom_options).length > 0;
          const hasNotes = Boolean(item.custom_notes && String(item.custom_notes).trim());
          return Boolean(prod?.customizable) || hasOptions || hasNotes;
        });
        orderType = isCustom ? 'Customizable' : 'Standard';
      }

      const categories = Array.from(
        new Set(
          items
            .map(item => productsById.get(item.product_id)?.product_category)
            .filter(Boolean)
        )
      );

      // transactions table does not currently have a completed_at column
      const turnaround = 'N/A';

      return {
        transactionId: tx.transaction_id,
        orderId: (tx.txn_code && tx.txn_code.trim()) || `#${tx.transaction_id}`,
        date: tx.created_at,
        customer: customersById.get(tx.customer_id) || (tx.customer_id != null ? `Customer #${tx.customer_id}` : '—'),
        orderType,
        categories,
        status: tx.order_status || 'Order Placed',
        total: Number(tx.total_amount) || 0,
        turnaround,
      };
    });

    const statusCounts = new Map();
    rows.forEach(r => statusCounts.set(r.status, (statusCounts.get(r.status) ?? 0) + 1));

    const customizableCount = rows.filter(r => r.orderType === 'Customizable').length;
    const standardCount = rows.filter(r => r.orderType === 'Standard').length;

    const statuses = Array.from(new Set(rows.map(r => r.status).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const categories = Array.from(
      new Set((productRes.data ?? []).map(p => p.product_category).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    return {
      rows,
      summary: {
        totalOrders: rows.length,
        statusBreakdown: Array.from(statusCounts.entries()).map(([label, value]) => ({ label, value })),
        customizableCount,
        standardCount,
        avgTurnaround: 'N/A',
      },
      notes: [
        'Average fulfillment turnaround is shown as N/A because the transactions table does not yet have a completed_at (timestamptz) column.',
      ],
      filterOptions: { categories, statuses },
    };
  });
}

/* ============================================================================
   Report 6: Product & Material Movement Audit Log (server-side paginated)
   ============================================================================ */
export async function fetchStockMovementsReport(range, options = {}) {
  const {
    page = 1,
    pageSize = 25,
    itemType = 'All',
    changeType = 'All',
    search = '',
    fetchAll = false,
  } = options;

  const key = fetchAll
    ? `report:movements:all:${range.startIso}:${range.endIso}:${itemType}:${changeType}:${search}`
    : `report:movements:${range.startIso}:${range.endIso}:${page}:${pageSize}:${itemType}:${changeType}:${search}`;

  return cachedFetch(key, async () => {
    let query = supabase
      .from('stock_movements')
      .select(
        'id, item_type, item_id, item_name, variation_name, change_type, quantity_before, quantity_after, quantity_change, note, performed_by, created_at',
        { count: 'exact' }
      )
      .gte('created_at', range.startIso)
      .lte('created_at', range.endIso)
      .order('created_at', { ascending: false });

    if (itemType && itemType !== 'All') {
      query = query.eq('item_type', itemType);
    }
    if (changeType && changeType !== 'All') {
      query = query.eq('change_type', changeType);
    }
    if (search && search.trim()) {
      const term = search.trim().replace(/[%_]/g, '');
      query = query.or(`item_name.ilike.%${term}%,variation_name.ilike.%${term}%,note.ilike.%${term}%`);
    }

    if (!fetchAll) {
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      query = query.range(from, to);
    }

    const { data, count, error } = await query;

    if (error) {
      if (isMissingRelationOrRpc(error)) {
        return {
          rows: [],
          totalCount: 0,
          migrationRequired: true,
          filterOptions: {
            categories: ['finished_good', 'raw_material'],
            statuses: ['production', 'restock', 'order', 'adjustment', 'creation', 'deletion'],
          },
        };
      }
      throw error;
    }

    const rows = (data ?? []).map(m => ({
      id: m.id,
      timestamp: m.created_at,
      itemType: m.item_type === 'raw_material' ? 'Raw Material' : 'Finished Good',
      rawItemType: m.item_type,
      itemName: m.item_name || '—',
      variation: m.variation_name || '—',
      changeType: m.change_type || 'adjustment',
      quantityBefore: Number(m.quantity_before) || 0,
      quantityChange: Number(m.quantity_change) || 0,
      quantityAfter: Number(m.quantity_after) || 0,
      performedBy: m.performed_by || 'System',
      note: m.note || '',
    }));

    return {
      rows,
      totalCount: count ?? rows.length,
      migrationRequired: false,
      filterOptions: {
        categories: ['finished_good', 'raw_material'],
        statuses: ['production', 'restock', 'order', 'adjustment', 'creation', 'deletion'],
      },
    };
  });
}

/* ============================================================================
   Top-level KPIs (4 summary cards)
   ============================================================================ */
export async function fetchReportKpis(range) {
  const key = `kpis:${range.startIso}:${range.endIso}`;
  return cachedFetch(key, async () => {
    const [valuation, orders, consumption] = await Promise.all([
      fetchInventoryValuationReport(),
      fetchOrderFulfillmentReport(range),
      fetchMaterialConsumptionReport(range),
    ]);

    const finishedAlerts = valuation.rows.filter(
      r => r.rawType === 'finished_good' && r.quantity <= r.threshold
    ).length;
    const rawAlerts = valuation.rows.filter(
      r => r.rawType === 'raw_material' && r.quantity <= r.threshold
    ).length;

    const pendingActiveOrders = orders.rows.filter(o =>
      PENDING_ACTIVE_STATUSES.has(String(o.status ?? '').trim().toLowerCase())
    ).length;

    const topMaterial = consumption.rows.length > 0 ? consumption.rows[0] : null;

    return {
      totalFinishedUnits: valuation.summary.totalFinishedUnits,
      lowOutOfStockTotal: finishedAlerts + rawAlerts,
      lowOutOfStockFinished: finishedAlerts,
      lowOutOfStockRaw: rawAlerts,
      pendingActiveOrders,
      totalOrdersInRange: orders.rows.length,
      mostConsumedMaterial: topMaterial
        ? {
            name: topMaterial.materialName,
            quantity: topMaterial.unitsConsumed,
            unit: topMaterial.unit,
          }
        : null,
      consumptionMigrationRequired: Boolean(consumption.migrationRequired),
    };
  });
}
