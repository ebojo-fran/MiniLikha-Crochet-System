import { useState } from 'react';
import { PRODUCT_TYPES } from '../types';
import type { Product, ProductType, MaterialRequirement, RawMaterial } from '../types';
import { ProductTypeBadge, StockStatusBadge } from '../components/StatusBadge';
import Modal from '../components/Modal';

const COLORS = ['Pink', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Light Blue', 'Purple', 'Brown', 'Black', 'White', 'Grey'];
const STORAGE_KEY = 'minilikha-products';
const inputCls = 'w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:border-blush-500';
const ICON_IMAGE = 'M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z';
const ICON_EDIT = 'M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z';
const ICON_TRASH = 'M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16';

const emptyProduct = (): Product => ({
  sku: '', name: '', description: '', type: 'Keychain', image: '',
  variations: [], materials: [], price: 0, minStock: 0, stock: 0, status: 'Active',
});

const stockStatus = (p: Product) =>
  p.stock === 0 ? 'Out of Stock' : p.stock <= p.minStock ? 'Low Stock' : 'In Stock';

// Products are loaded from the browser's storage (empty on first run)
const loadProducts = (): Product[] => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]'); } catch { return []; }
};

const Icon = ({ d }: { d: string }) => (
  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d={d} />
  </svg>
);

function ImagePicker({ value, onChange, big }: { value?: string; onChange: (url: string) => void; big?: boolean }) {
  const pick = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => onChange(reader.result as string);
    reader.readAsDataURL(file);
  };
  return (
    <label className={`${big ? 'w-24 h-24' : 'w-10 h-10'} shrink-0 rounded-lg border border-dashed border-gray-300 hover:border-blush-500 bg-gray-50 flex items-center justify-center cursor-pointer overflow-hidden text-gray-400`}>
      {value ? <img src={value} alt="" className="w-full h-full object-cover" /> : <Icon d={ICON_IMAGE} />}
      <input type="file" accept="image/*" className="hidden" onChange={e => pick(e.target.files?.[0])} />
    </label>
  );
}

export default function ProductManagement({ materials }: { materials: RawMaterial[] }) {
  const [products, setProducts] = useState<Product[]>(loadProducts);
  const [typeFilter, setTypeFilter] = useState<ProductType | 'All'>('All');
  const [modal, setModal] = useState<null | 'add' | 'edit'>(null);
  const [form, setForm] = useState<Product>(emptyProduct());

  const set = (patch: Partial<Product>) => setForm(f => ({ ...f, ...patch }));
  const colorOptions = Array.from(new Set([...COLORS, ...products.flatMap(p => p.variations.map(v => v.name))]));
  const shown = typeFilter === 'All' ? products : products.filter(p => p.type === typeFilter);

  const saveList = (list: Product[]) => {
    setProducts(list);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch { /* storage full */ }
  };

  const openAdd = () => { setForm(emptyProduct()); setModal('add'); };
  const openEdit = (p: Product) => { setForm(p); setModal('edit'); };

  const handleSave = () => {
    if (!form.sku.trim() || !form.name.trim()) return alert('SKU and Product Name are required.');
    if (modal === 'add' && products.some(p => p.sku === form.sku)) return alert('That SKU already exists.');
    const product = { ...form, stock: form.variations.reduce((sum, v) => sum + v.stock, 0) };
    saveList(modal === 'add' ? [...products, product] : products.map(p => (p.sku === product.sku ? product : p)));
    setModal(null);
  };

  // Color variations
  const toggleColor = (color: string) => set({
    variations: form.variations.some(v => v.name === color)
      ? form.variations.filter(v => v.name !== color)
      : [...form.variations, { name: color, stock: 0, image: '' }],
  });
  const updateVariation = (color: string, patch: object) =>
    set({ variations: form.variations.map(v => (v.name === color ? { ...v, ...patch } : v)) });

  // Raw materials
  const toggleMaterial = (name: string) => set({
    materials: form.materials.some(m => m.material === name)
      ? form.materials.filter(m => m.material !== name)
      : [...form.materials, { material: name, quantity: 1 }],
  });
  const updateMaterial = (name: string, patch: Partial<MaterialRequirement>) =>
    set({ materials: form.materials.map(m => (m.material === name ? { ...m, ...patch } : m)) });
  const toggleMaterialVariation = (req: MaterialRequirement, variation: string) => {
    const chosen = req.variations ?? [];
    updateMaterial(req.material, {
      variations: chosen.includes(variation) ? chosen.filter(n => n !== variation) : [...chosen, variation],
    });
  };

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900">Product Management</h1>
          <p className="text-sm text-gray-400">Global product catalog</p>
        </div>
        <div className="flex items-center gap-2">
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value as ProductType | 'All')} className={`${inputCls} bg-white`}>
            <option value="All">All Categories</option>
            {PRODUCT_TYPES.map(t => <option key={t}>{t}</option>)}
          </select>
          <button onClick={openAdd} className="bg-blush-500 hover:bg-blush-400 text-white text-sm font-medium px-4 py-2 rounded-lg whitespace-nowrap">
            + Add Product
          </button>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-[0_2px_8px_rgba(0,0,0,0.05)] overflow-x-auto">
        <table className="w-full text-sm min-w-[780px]">
          <thead className="bg-gray-50/50 border-b border-gray-100 text-xs text-gray-400">
            <tr>
              {['SKU', 'Image', 'Product Name', 'Category', 'Variation', 'Price', 'Low Stock', 'Status', 'Actions'].map(h => (
                <th key={h} className="px-4 py-3 text-left font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {shown.length === 0 && (
              <tr><td colSpan={9} className="px-4 py-8 text-center text-gray-400">No products found</td></tr>
            )}
            {shown.map(p => {
              const image = p.image || p.variations.find(v => v.image)?.image;
              return (
                <tr key={p.sku} className="hover:bg-gray-50/50">
                  <td className="px-4 py-3 font-mono text-xs text-gray-500">{p.sku}</td>
                  <td className="px-4 py-2">
                    {image
                      ? <img src={image} alt={p.name} className="w-10 h-10 rounded-lg object-cover" />
                      : <div className="w-10 h-10 rounded-lg bg-gray-50 border border-dashed border-gray-200" />}
                  </td>
                  <td className="px-4 py-3 font-medium text-gray-700">{p.name}</td>
                  <td className="px-4 py-3"><ProductTypeBadge type={p.type} /></td>
                  <td className="px-4 py-3 text-xs text-gray-500">{p.variations.map(v => v.name).join(', ')}</td>
                  <td className="px-4 py-3 font-medium text-gray-700">₱{p.price}</td>
                  <td className="px-4 py-3 text-gray-500">{p.minStock}</td>
                  <td className="px-4 py-3"><StockStatusBadge status={stockStatus(p)} /></td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <button onClick={() => openEdit(p)} title="Edit" className="p-1.5 text-gray-400 hover:text-blush-700 rounded-lg"><Icon d={ICON_EDIT} /></button>
                      <button onClick={() => saveList(products.filter(x => x.sku !== p.sku))} title="Remove" className="p-1.5 text-gray-400 hover:text-red-500 rounded-lg"><Icon d={ICON_TRASH} /></button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {modal && (
        <Modal size="lg" title={modal === 'add' ? 'Add Product' : 'Edit Product'} onClose={() => setModal(null)}>
          <div className="space-y-5">
            <div className="flex gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Product Image</label>
                <ImagePicker big value={form.image} onChange={image => set({ image })} />
              </div>
              <div className="flex-1 grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">SKU</label>
                  <input value={form.sku} onChange={e => set({ sku: e.target.value })} className={inputCls} placeholder="KYC-001" disabled={modal === 'edit'} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Category</label>
                  <select value={form.type} onChange={e => set({ type: e.target.value as ProductType })} className={`${inputCls} bg-white`}>
                    {PRODUCT_TYPES.map(t => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Product Name</label>
                  <input value={form.name} onChange={e => set({ name: e.target.value })} className={inputCls} placeholder="Product name" />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Description</label>
              <textarea rows={2} value={form.description} onChange={e => set({ description: e.target.value })} className={`${inputCls} resize-none`} />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Price (₱)</label>
                <input type="number" min={0} value={form.price} onChange={e => set({ price: Number(e.target.value) })} className={inputCls} />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Low Stock</label>
                <input type="number" min={0} value={form.minStock} onChange={e => set({ minStock: Number(e.target.value) })} className={inputCls} />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-2">Color Variations</label>
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-gray-100 bg-gray-50/50 p-3">
                {colorOptions.map(color => (
                  <label key={color} className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
                    <input type="checkbox" checked={form.variations.some(v => v.name === color)} onChange={() => toggleColor(color)} className="accent-blush-500" />
                    {color}
                  </label>
                ))}
              </div>
              <div className="mt-3 space-y-2">
                {form.variations.map(v => (
                  <div key={v.name} className="flex items-center gap-3 rounded-xl border border-gray-100 p-3">
                    <ImagePicker value={v.image} onChange={image => updateVariation(v.name, { image })} />
                    <p className="flex-1 text-sm font-medium text-gray-700">{v.name}</p>
                    <div className="w-28">
                      <label className="block text-xs text-gray-400 mb-1">Quantity</label>
                      <input type="number" min={0} value={v.stock} onChange={e => updateVariation(v.name, { stock: Number(e.target.value) })} className={inputCls} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-gray-100 pt-5">
              <p className="text-sm font-semibold text-gray-800">Raw Materials Needed</p>
              <p className="text-xs text-gray-400 mb-3">Select each material and enter the amount needed per product.</p>
              <div className="space-y-2 rounded-xl border border-gray-100 p-3 max-h-72 overflow-y-auto">
                {materials.map(m => {
                  const req = form.materials.find(r => r.material === m.name);
                  return (
                    <div key={m.id} className={`rounded-lg p-2 ${req ? 'bg-blush-50/60' : ''}`}>
                      <div className="flex items-center gap-3">
                        <label className="flex flex-1 items-center gap-2 text-sm text-gray-600 cursor-pointer">
                          <input type="checkbox" checked={!!req} onChange={() => toggleMaterial(m.name)} className="accent-blush-500" />
                          {m.name}
                        </label>
                        {req && (
                          <div className="flex items-center gap-2">
                            <input type="number" min={0.01} step="any" value={req.quantity} onChange={e => updateMaterial(m.name, { quantity: Number(e.target.value) })} className="w-24 text-sm border border-gray-200 rounded-lg px-3 py-2 text-right" />
                            <span className="w-14 text-xs text-gray-400">{m.unit}</span>
                          </div>
                        )}
                      </div>
                      {req && (
                        <div className="ml-6 mt-2 flex flex-wrap gap-x-4 gap-y-2">
                          {m.variations.map(v => (
                            <label key={v.name} className="flex items-center gap-2 text-xs text-gray-500 cursor-pointer">
                              <input type="checkbox" checked={(req.variations ?? []).includes(v.name)} onChange={() => toggleMaterialVariation(req, v.name)} className="accent-blush-500" />
                              {v.name}
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-600 mb-2">Status</label>
              <div className="flex gap-4">
                {(['Active', 'Inactive'] as const).map(s => (
                  <label key={s} className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer">
                    <input type="radio" name="status" checked={form.status === s} onChange={() => set({ status: s })} className="accent-blush-500" />
                    {s}
                  </label>
                ))}
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button onClick={() => setModal(null)} className="flex-1 border border-gray-200 text-gray-600 text-sm font-medium py-2.5 rounded-lg hover:bg-gray-50">Cancel</button>
              <button onClick={handleSave} className="flex-1 bg-blush-500 hover:bg-blush-400 text-white text-sm font-medium py-2.5 rounded-lg">
                {modal === 'add' ? 'Save Product' : 'Update Product'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}