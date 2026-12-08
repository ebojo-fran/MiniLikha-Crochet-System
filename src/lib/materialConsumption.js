import { supabase } from './supabaseClient.js';

const MATERIAL_ID_FIELDS = ['id', 'raw_material_id', 'material_id', 'material_sku', 'sku'];
const MATERIAL_NAME_FIELDS = ['name', 'material_name', 'raw_material_name', 'item_name'];
const MATERIAL_STOCK_FIELDS = [
  'current_stock', 'currentStock', 'material_stock', 'stock', 'quantity',
  'material_quantity', 'stock_quantity', 'quantity_in_stock', 'variation_quantity',
];
const VARIATION_FIELDS = ['variations', 'material_variations'];
const VARIATION_NAME_FIELDS = ['name', 'variation_name', 'variant_name', 'color', 'colour', 'id'];
const VARIATION_STOCK_FIELDS = ['stock', 'quantity', 'variation_quantity'];

function findField(row, fields) {
  const keys = Object.keys(row);
  for (const field of fields) {
    const key = keys.find(candidate => candidate.toLowerCase() === field.toLowerCase());
    if (key) return key;
  }
  return undefined;
}

function readStock(row) {
  const field = findField(row, ['variation_quantity', 'stock', 'quantity']);
  if (!field || row[field] === null || row[field] === undefined || row[field] === '') return 0;
  const value = Number(row[field]);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function variationName(variation) {
  const field = findField(variation, VARIATION_NAME_FIELDS);
  return field ? String(variation[field] ?? '').trim() : '';
}

function variationStock(variation, description) {
  const field = findField(variation, VARIATION_STOCK_FIELDS);
  if (!field) throw new Error(`${description} has no saved stock value.`);
  const stock = Number(variation[field]);
  if (!Number.isFinite(stock) || stock < 0) {
    throw new Error(`${description} has an invalid stock value.`);
  }
  return stock;
}

function getStockFields(row) {
  return MATERIAL_STOCK_FIELDS
    .map(field => findField(row, [field]))
    .filter((field, index, fields) => field && fields.indexOf(field) === index);
}

function materialLabel(row) {
  const field = findField(row, MATERIAL_NAME_FIELDS);
  return field ? String(row[field]) : 'Raw material';
}

function stockUpdateFor(material, demands, units) {
  const variationsField = findField(material, VARIATION_FIELDS);
  let variations = variationsField ? material[variationsField] : null;
  const serializedVariations = typeof variations === 'string';
  if (serializedVariations) {
    try {
      variations = JSON.parse(variations);
    } catch (error) {
      throw new Error(`${materialLabel(material)} has invalid variation stock data.`);
    }
  }

  const stockFields = getStockFields(material);
  const oldValues = {};
  const updatedValues = {};

  if (Array.isArray(variations) && variations.length > 0) {
    const updatedVariations = variations.map(variation => ({ ...variation }));
    const assignedDemands = demands.filter(demand => demand.color);
    const generalDemands = demands.filter(demand => !demand.color);

    assignedDemands.forEach(demand => {
      const target = updatedVariations.find(variation =>
        variationName(variation).toLowerCase() === demand.color.toLowerCase()
      );
      if (!target) {
        throw new Error(`${materialLabel(material)} has no stock variation for ${demand.color}.`);
      }

      const stock = variationStock(target, `${materialLabel(material)} (${demand.color})`);
      const required = demand.quantity * units;
      if (stock < required) {
        throw new Error(
          `Not enough ${materialLabel(material)} (${demand.color}) stock. ` +
          `Need ${required}; available ${stock}.`
        );
      }
      updateVariationStock(target, stock - required);
    });

    generalDemands.forEach(demand => {
      let remaining = demand.quantity * units;
      for (const variation of updatedVariations) {
        if (remaining <= 0) break;
        const stock = variationStock(variation, materialLabel(material));
        const used = Math.min(stock, remaining);
        updateVariationStock(variation, stock - used);
        remaining -= used;
      }
      if (remaining > 0) {
        const available = updatedVariations.reduce(
          (sum, variation) => sum + variationStock(variation, materialLabel(material)),
          0
        );
        throw new Error(
          `Not enough ${materialLabel(material)} stock. ` +
          `Need ${demand.quantity * units}; available ${available}.`
        );
      }
    });

    const total = updatedVariations.reduce(
      (sum, variation) => sum + variationStock(variation, materialLabel(material)),
      0
    );
    if (variationsField) {
      oldValues[variationsField] = material[variationsField];
      updatedValues[variationsField] = serializedVariations
        ? JSON.stringify(updatedVariations)
        : updatedVariations;
    }
    stockFields.forEach(field => {
      oldValues[field] = material[field];
      updatedValues[field] = total;
    });
  } else {
    const stockField = stockFields[0];
    if (!stockField) {
      throw new Error(`${materialLabel(material)} has no recognized stock field.`);
    }
    const stock = Number(material[stockField]);
    if (!Number.isFinite(stock) || stock < 0) {
      throw new Error(`${materialLabel(material)} has an invalid stock value.`);
    }
    const required = demands.reduce((sum, demand) => sum + demand.quantity * units, 0);
    if (stock < required) {
      throw new Error(
        `Not enough ${materialLabel(material)} stock. Need ${required}; available ${stock}.`
      );
    }
    stockFields.forEach(field => {
      oldValues[field] = material[field];
      updatedValues[field] = stock - required;
    });
  }

  const idField = findField(material, MATERIAL_ID_FIELDS);
  if (!idField) throw new Error(`${materialLabel(material)} has no recognized ID field.`);
  const guardField = stockFields[0];

  return {
    idField,
    id: material[idField],
    name: materialLabel(material),
    oldValues,
    updatedValues,
    guardField,
    guardValue: guardField ? material[guardField] : undefined,
    updatedGuardValue: guardField ? updatedValues[guardField] : undefined,
  };
}

function updateVariationStock(variation, stock) {
  const fields = getStockFields(variation);
  const stockFields = fields.length
    ? fields
    : [findField(variation, VARIATION_STOCK_FIELDS)].filter(Boolean);
  stockFields.forEach(field => {
    variation[field] = stock;
  });
}

async function loadRequirements(productId) {
  const { data, error } = await supabase
    .from('materials_required')
    .select('material_id,material_name,color,quantity_required')
    .eq('product_id', productId);
  if (error) throw error;
  return data || [];
}

async function buildStockUpdates(requirements, units) {
  const groupedDemands = new Map();
  for (const requirement of requirements) {
    const quantity = Number(requirement.quantity_required);
    if (!Number.isFinite(quantity) || quantity < 0) {
      throw new Error(`The material requirement for ${requirement.material_name || 'a product'} is invalid.`);
    }
    if (quantity === 0) continue;

    const materialId = String(requirement.material_id ?? '').trim();
    const materialName = String(requirement.material_name ?? '').trim();
    if (!materialId && !materialName) {
      throw new Error('A material requirement is missing its material ID and name.');
    }
    const materialKey = materialId ? `id:${materialId}` : `name:${materialName.toLowerCase()}`;
    const color = String(requirement.color ?? '').trim();
    const demandKey = color.toLowerCase();
    if (!groupedDemands.has(materialKey)) {
      groupedDemands.set(materialKey, {
        id: materialId,
        name: materialName,
        demands: new Map(),
      });
    }
    const materialDemand = groupedDemands.get(materialKey);
    const demand = materialDemand.demands.get(demandKey) || { color, quantity: 0 };
    demand.quantity += quantity;
    materialDemand.demands.set(demandKey, demand);
  }

  if (groupedDemands.size === 0) return [];

  const { data: materials, error } = await supabase.from('raw_materials').select('*');
  if (error) throw error;
  const rows = materials || [];
  return Array.from(groupedDemands.values()).map(group => {
    let matches = rows.filter(material => {
      const idField = findField(material, MATERIAL_ID_FIELDS);
      return group.id && idField && String(material[idField]) === group.id;
    });
    if (matches.length === 0 && group.name) {
      matches = rows.filter(material => {
        const nameField = findField(material, MATERIAL_NAME_FIELDS);
        return nameField &&
          String(material[nameField]).trim().toLowerCase() === group.name.toLowerCase();
      });
    }
    if (matches.length !== 1) {
      throw new Error(
        matches.length > 1
          ? `More than one raw material matches ${group.name || group.id}.`
          : `The raw material ${group.name || group.id} could not be found.`
      );
    }
    return stockUpdateFor(matches[0], Array.from(group.demands.values()), units);
  });
}

async function rollbackStockUpdates(appliedUpdates) {
  const failures = [];
  for (const update of appliedUpdates.slice().reverse()) {
    try {
      let query = supabase
        .from('raw_materials')
        .update(update.oldValues)
        .eq(update.idField, update.id);
      if (update.guardField) {
        query = query.eq(update.guardField, update.updatedGuardValue);
      }
      const { data, error } = await query.select(update.idField);
      if (error || !data || data.length !== 1) {
        failures.push(
          `${update.name}: ${error ? error.message : 'stock changed before it could be restored'}`
        );
      }
    } catch (error) {
      failures.push(`${update.name}: ${error.message || error}`);
    }
  }
  return failures;
}

export function getProducedUnitIncrease(previousVariations, nextVariations) {
  const previousById = new Map();
  const previousByName = new Map();
  (previousVariations || []).forEach(variation => {
    const id = variation.id;
    const name = String(variation.variation_name ?? variation.name ?? '').trim().toLowerCase();
    if (id !== null && id !== undefined) previousById.set(String(id), variation);
    if (name) previousByName.set(name, variation);
  });

  return (nextVariations || []).reduce((total, variation) => {
    const id = variation.id;
    const name = String(variation.variation_name ?? variation.name ?? '').trim().toLowerCase();
    const previous = id !== null && id !== undefined
      ? previousById.get(String(id)) || previousByName.get(name)
      : previousByName.get(name);
    return total + Math.max(0, readStock(variation) - (previous ? readStock(previous) : 0));
  }, 0);
}

export async function saveProducedStock(productId, producedUnits, saveStock, recipeRows) {
  if (!Number.isInteger(producedUnits) || producedUnits < 0) {
    throw new Error('The produced quantity must be a whole number greater than or equal to zero.');
  }
  if (producedUnits === 0) return saveStock();

  const requirements = recipeRows === undefined
    ? await loadRequirements(productId)
    : recipeRows;
  const updates = await buildStockUpdates(requirements, producedUnits);
  const appliedUpdates = [];

  try {
    for (const update of updates) {
      let query = supabase
        .from('raw_materials')
        .update(update.updatedValues)
        .eq(update.idField, update.id);
      if (update.guardField) {
        query = query.eq(update.guardField, update.guardValue);
      }
      const { data, error } = await query.select(update.idField);
      if (error) throw error;
      if (!data || data.length !== 1) {
        throw new Error(
          `The stock for ${update.name} changed while production was being saved. Refresh and try again.`
        );
      }
      appliedUpdates.push(update);
    }

    return await saveStock();
  } catch (error) {
    const rollbackFailures = await rollbackStockUpdates(appliedUpdates);
    if (rollbackFailures.length) {
      throw new Error(
        `${error.message || error} Raw-material stock could not be fully restored: ${rollbackFailures.join('; ')}`
      );
    }
    throw error;
  }
}
