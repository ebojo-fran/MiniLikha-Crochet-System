import { useEffect, useState } from 'react';
import { PRODUCT_TYPES, RAW_MATERIAL_CATEGORIES } from '../types';
import type { Product, ProductType, RawMaterial, RawMaterialCategory, Variation } from '../types';
import { ProductTypeBadge, StockLevelBar, StockStatusBadge } from '../components/StatusBadge';
import Modal from '../components/Modal';
import { mountNavigation } from './navigationClient';

interface Props {
  products: Product[];
  materials: RawMaterial[];
  onUpdateProduct: (product: Product) => void;
  onRemoveProduct: (sku: string) => void;
  onUpdateMaterial: (material: RawMaterial) => void;
  onRemoveMaterial: (id: string) => void;
}

const STOCK_STATUSES = ['In Stock', 'Low Stock', 'Out of Stock'] as const;
type StockStatus = typeof STOCK_STATUSES[number];
type Section = 'finished' | 'materials';
type Owner =
  | { kind: 'product'; item: Product }
  | { kind: 'material'; item: RawMaterial };

const splitMinimum = (minimum: number, count: number) => Math.ceil(minimum / Math.max(1, count));
const ownerName = (owner: Owner) => owner.item.name;
const ownerTotal = (owner: Owner) => owner.kind === 'product' ? owner.item.stock : owner.item.currentStock;
const ownerMinimum = (owner: Owner) => owner.kind === 'product' ? owner.item.minStock : owner.item.reorderLevel;
const variationMinimum = (owner: Owner) => splitMinimum(ownerMinimum(owner), owner.item.variations.length);

function getStockStatus(stock: number, minimum: number): StockStatus {
  if (stock === 0) return 'Out of Stock';
  if (stock <= minimum) return 'Low Stock';
  return 'In Stock';
}

export default function Inventory({
  products,
  materials,
  onUpdateProduct,
  onRemoveProduct,
  onUpdateMaterial,
  onRemoveMaterial,
}: Props) {
  useEffect(() => {
    mountNavigation('inventory').catch(error => console.error(error));
  }, []);

  const [section, setSection] = useState<Section>('finished');
  const [typeFilter, setTypeFilter] = useState<ProductType | 'All'>('All');
  const [materialCategoryFilter, setMaterialCategoryFilter] = useState<RawMaterialCategory | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<StockStatus | 'All'>('All');
  const [editTarget, setEditTarget] = useState<{ owner: Owner; index: number } | null>(null);
  const [editForm, setEditForm] = useState({ name: '', stock: 0 });
  const [removeTarget, setRemoveTarget] = useState<{ owner: Owner; index: number } | null>(null);

  const owners: Owner[] = section === 'finished'
    ? (typeFilter === 'All' ? products : products.filter(product => product.type === typeFilter))
        .filter(product => product.status === 'Active')
        .map(item => ({ kind: 'product' as const, item }))
    : (materialCategoryFilter === 'All' ? materials : materials.filter(material => material.category === materialCategoryFilter))
        .map(item => ({ kind: 'material' as const, item }));

  const filteredOwners = owners
    .map(owner => {
      const minimum = variationMinimum(owner);
      const rows = owner.item.variations
        .map((variation, index) => ({ variation, index }))
        .filter(({ variation }) => statusFilter === 'All' || getStockStatus(variation.stock, minimum) === statusFilter);
      return { owner, rows };
    })
    .filter(({ rows }) => rows.length > 0);

  const saveOwner = (owner: Owner, variations: Variation[]) => {
    const total = variations.reduce((sum, variation) => sum + variation.stock, 0);
    if (owner.kind === 'product') {
      onUpdateProduct({ ...owner.item, variations, stock: total });
      return;
    }
    onUpdateMaterial({
      ...owner.item,
      variations,
      currentStock: total,
      status: getStockStatus(total, owner.item.reorderLevel),
    });
  };

  const openEditVariation = (owner: Owner, index: number) => {
    const variation = owner.item.variations[index];
    setEditForm({ name: variation.name, stock: variation.stock });
    setEditTarget({ owner, index });
  };

  const saveVariation = () => {
    if (!editTarget) return;
    const { owner, index } = editTarget;
    saveOwner(owner, owner.item.variations.map((variation, rowIndex) => rowIndex === index
      ? { ...variation, name: editForm.name.trim() || variation.name, stock: Math.max(0, Number(editForm.stock) || 0) }
      : variation));
    setEditTarget(null);
  };

  const confirmRemoveVariation = () => {
    if (!removeTarget) return;
    const { owner, index } = removeTarget;
    if (owner.item.variations.length <= 1) {
      if (owner.kind === 'product') onRemoveProduct(owner.item.sku);
      else onRemoveMaterial(owner.item.id);
    } else {
      saveOwner(owner, owner.item.variations.filter((_, rowIndex) => rowIndex !== index));
    }
    setRemoveTarget(null);
  };

  return (
    <main id="main" className="p-6 space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-gray-900">Inventory</h1>
        <p className="text-sm text-gray-400">Stock levels for finished goods and production materials</p>
      </div>

      <div className="bg-white rounded-2xl shadow-[0_2px_8px_rgba(0,0,0,0.05)] overflow-hidden">
        <div className="flex items-end justify-between gap-3 flex-wrap border-b border-gray-100 px-4 pt-3">
          <div className="flex self-stretch">
            <button onClick={() => setSection('finished')} className={`relative px-4 py-3 text-sm font-medium transition-colors ${section === 'finished' ? 'text-blush-700' : 'text-gray-400 hover:text-gray-600'}`}>
              Finished Goods
              {section === 'finished' && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-blush-500" />}
            </button>
            <button onClick={() => setSection('materials')} className={`relative px-4 py-3 text-sm font-medium transition-colors ${section === 'materials' ? 'text-blush-700' : 'text-gray-400 hover:text-gray-600'}`}>
              Raw Materials
              {section === 'materials' && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-blush-500" />}
            </button>
          </div>
          <div className="flex items-center gap-2 flex-wrap pb-2">
            {section === 'finished' ? (
              <select value={typeFilter} onChange={event => setTypeFilter(event.target.value as ProductType | 'All')} className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:border-blush-500 bg-white">
                <option value="All">All Categories</option>
                {PRODUCT_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
              </select>
            ) : (
              <select value={materialCategoryFilter} onChange={event => setMaterialCategoryFilter(event.target.value as RawMaterialCategory | 'All')} className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:border-blush-500 bg-white">
                <option value="All">All Categories</option>
                {RAW_MATERIAL_CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}
              </select>
            )}
            <select value={statusFilter} onChange={event => setStatusFilter(event.target.value as StockStatus | 'All')} aria-label="Filter by stock status" className="text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:border-blush-500 bg-white">
              <option value="All">All Statuses</option>
              {STOCK_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[860px]">
          <thead className="bg-gray-50/50 border-b border-gray-100">
            <tr className="text-xs text-gray-400">
              <th className="px-4 py-3 text-left font-medium">{section === 'finished' ? 'SKU' : 'Material ID'}</th>
              <th className="px-4 py-3 text-left font-medium">{section === 'finished' ? 'Product' : 'Materials'}</th>
              <th className="px-4 py-3 text-left font-medium">Category</th>
              <th className="px-4 py-3 text-right font-medium">Total</th>
              <th className="px-4 py-3 text-left font-medium">Variations</th>
              <th className="px-4 py-3 text-right font-medium">Stock</th>
              <th className="px-4 py-3 text-center font-medium">Status</th>
              <th className="px-4 py-3 text-center font-medium">Level</th>
              <th className="px-4 py-3 text-center font-medium">Action</th>
            </tr>
          </thead>
          {filteredOwners.length === 0 && (
            <tbody><tr><td colSpan={9} className="px-4 py-8 text-center text-gray-400">No inventory items match this filter</td></tr></tbody>
          )}
          {filteredOwners.map(({ owner, rows }) => {
            const minimum = variationMinimum(owner);
            const total = ownerTotal(owner);
            const totalStatus = getStockStatus(total, ownerMinimum(owner));
            const ownerId = owner.kind === 'product' ? owner.item.sku : owner.item.id;
            return (
              <tbody key={ownerId} className="border-b border-gray-100 last:border-b-0 hover:bg-gray-50/40 transition-colors">
                {rows.map(({ variation, index }, rowIndex) => (
                  <tr key={`${ownerId}-${index}`} className={rowIndex > 0 ? 'border-t border-dashed border-gray-100' : ''}>
                    <td className="px-4 py-2 font-mono text-xs text-gray-500">{ownerId}</td>
                    <td className="px-4 py-2 font-medium text-gray-700">{owner.item.name}</td>
                    <td className="px-4 py-2">
                      {owner.kind === 'product' ? <ProductTypeBadge type={owner.item.type} /> : <span className="text-xs text-gray-500">{owner.item.category}</span>}
                    </td>
                    <td className={`px-4 py-2 text-right font-semibold tabular-nums ${totalStatus === 'In Stock' ? 'text-gray-700' : totalStatus === 'Low Stock' ? 'text-amber-600' : 'text-red-500'}`}>{total}</td>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2 text-gray-600">
                        {variation.image ? <img src={variation.image} alt="" className="w-5 h-5 rounded object-cover" /> : <span className="w-1.5 h-1.5 rounded-full bg-blush-500/70" />}
                        {variation.name}
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-gray-700">{variation.stock}</td>
                    <td className="px-4 py-2 text-center"><StockStatusBadge status={getStockStatus(variation.stock, minimum)} /></td>
                    <td className="px-4 py-2"><div className="flex justify-center"><StockLevelBar stock={variation.stock} minStock={minimum} /></div></td>
                    <td className="px-4 py-2">
                      <div className="flex justify-center gap-1">
                        <button onClick={() => openEditVariation(owner, index)} title={`Edit ${variation.name}`} aria-label={`Edit ${variation.name}`} className="p-1.5 rounded-md text-gray-400 hover:text-blush-700 hover:bg-blush-100 transition-colors">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 112.828 2.828L11.828 15.828a2 2 0 01-.879.515L7 17l.657-3.95A2 2 0 019 13z" /></svg>
                        </button>
                        <button onClick={() => setRemoveTarget({ owner, index })} title={`Remove ${variation.name}`} aria-label={`Remove ${variation.name}`} className="p-1.5 rounded-md text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors">
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            );
          })}
          </table>
        </div>
      </div>

      {editTarget && (
        <Modal title={`Edit Variation · ${ownerName(editTarget.owner)}`} onClose={() => setEditTarget(null)}>
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Variation</label>
              <input value={editForm.name} onChange={event => setEditForm(form => ({ ...form, name: event.target.value }))} className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:border-blush-500" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Stock</label>
              <input type="number" min={0} value={editForm.stock} onChange={event => setEditForm(form => ({ ...form, stock: Number(event.target.value) }))} className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:border-blush-500" />
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setEditTarget(null)} className="flex-1 border border-gray-200 text-gray-600 text-sm font-medium py-2.5 rounded-lg hover:bg-gray-50 transition-colors">Cancel</button>
              <button onClick={saveVariation} className="flex-1 bg-blush-500 hover:bg-blush-400 text-white text-sm font-medium py-2.5 rounded-lg transition-colors">Save</button>
            </div>
          </div>
        </Modal>
      )}

      {removeTarget && (
        <Modal title="Remove Variation" onClose={() => setRemoveTarget(null)}>
          <p className="text-sm text-gray-600">
            Remove <span className="font-semibold text-gray-800">{removeTarget.owner.item.variations[removeTarget.index].name}</span> from <span className="font-semibold text-gray-800">{ownerName(removeTarget.owner)}</span>?
            {removeTarget.owner.item.variations.length <= 1 && <span className="block mt-2 text-red-500 text-xs">This is the only variation — the whole item will be removed.</span>}
          </p>
          <div className="flex gap-3 pt-5">
            <button onClick={() => setRemoveTarget(null)} className="flex-1 border border-gray-200 text-gray-600 text-sm font-medium py-2.5 rounded-lg hover:bg-gray-50 transition-colors">Cancel</button>
            <button onClick={confirmRemoveVariation} className="flex-1 bg-red-500 hover:bg-red-600 text-white text-sm font-medium py-2.5 rounded-lg transition-colors">Remove</button>
          </div>
        </Modal>
      )}
    </main>
  );
}
