import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabaseClient'

const TABLE = 'product_management'
const BUCKET = 'product-images'
const PRESET_COLORS = [
  'Pink', 'Red', 'Orange', 'Yellow', 'Green', 'Blue',
  'Light Blue', 'Purple', 'Brown', 'Black', 'White', 'Grey', 'Default',
]
const MAX_IMAGE_SIZE = 5 * 1024 * 1024
const EMPTY_FORM = {
  sku: '', name: '', category: '', description: '', price: '0',
  lowStock: '0', customizable: false, status: 'Active',
}

function isWebUrl(value) {
  if (!value) return false
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function formatPrice(value) {
  const price = Number(value)
  return Number.isFinite(price)
    ? new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(price)
    : String(value || '')
}

function getVariations(product) {
  let details = product?.variation_details
  if (typeof details === 'string') {
    try { details = JSON.parse(details) } catch { details = null }
  }
  if (Array.isArray(details) && details.length) {
    return details
      .filter((item) => item?.color)
      .map((item) => ({
        color: String(item.color).trim(),
        quantity: Number.isInteger(Number(item.quantity)) ? Number(item.quantity) : 0,
        image: isWebUrl(item.image) ? item.image : null,
      }))
  }
  return String(product?.product_variations || '')
    .split(',')
    .map((color) => color.trim())
    .filter(Boolean)
    .map((color) => ({ color, quantity: 0, image: null }))
}

export default function ProductManagement() {
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState(['Keychain', 'Bouquet'])
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [pageMessage, setPageMessage] = useState(null)
  const [formMessage, setFormMessage] = useState(null)
  const [deleteMessage, setDeleteMessage] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [editing, setEditing] = useState(null)
  const [mainImage, setMainImage] = useState(null)
  const [mainImagePreview, setMainImagePreview] = useState(null)
  const [entries, setEntries] = useState([])
  const [newCategory, setNewCategory] = useState('')
  const [showNewCategory, setShowNewCategory] = useState(false)
  const [activeTab, setActiveTab] = useState('product')
  const [saving, setSaving] = useState(false)
  const [viewProduct, setViewProduct] = useState(null)
  const [deleteProduct, setDeleteProduct] = useState(null)
  const [menu, setMenu] = useState(null)

  const productDialog = useRef(null)
  const viewDialog = useRef(null)
  const deleteDialog = useRef(null)

  useEffect(() => {
    setEntries(PRESET_COLORS.map((name, index) => ({
      id: `preset-${index}`, name, preset: true, checked: false,
      quantity: '0', file: null, preview: null, existingImage: null,
    })))
  }, [])

  useEffect(() => {
    loadProducts()
  }, [])

  useEffect(() => {
    function closeMenu(event) {
      if (!menu) return
      if (!event.target.closest('.row-menu') && !event.target.closest('.row-menu-btn')) {
        setMenu(null)
      }
    }
    function closeMenuOnKey(event) {
      if (event.key === 'Escape') setMenu(null)
    }
    document.addEventListener('click', closeMenu)
    document.addEventListener('keydown', closeMenuOnKey)
    window.addEventListener('resize', () => setMenu(null))
    return () => {
      document.removeEventListener('click', closeMenu)
      document.removeEventListener('keydown', closeMenuOnKey)
    }
  }, [menu])

  async function loadProducts() {
    const { data, error } = await supabase
      .from(TABLE)
      .select('*')
      .order('product_id', { ascending: false })
    if (error) {
      setPageMessage({ type: 'danger', text: error.message })
      return
    }
    setProducts(data || [])
  }

  function validateImage(file) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      throw new Error('Choose a PNG, JPG, WEBP, or GIF image.')
    }
    if (file.size > MAX_IMAGE_SIZE) throw new Error('The product image must be 5 MB or smaller.')
  }

  function updateCategories(nextProducts = products) {
    const names = new Set(['Keychain', 'Bouquet', ...categories])
    nextProducts.forEach((product) => {
      if (product.product_category) names.add(String(product.product_category))
    })
    setCategories(Array.from(names).sort())
  }

  function resetForm() {
    setEditing(null)
    setForm(EMPTY_FORM)
    setMainImage(null)
    setMainImagePreview(null)
    setShowNewCategory(false)
    setNewCategory('')
    setFormMessage(null)
    setActiveTab('product')
    setEntries(PRESET_COLORS.map((name, index) => ({
      id: `preset-${index}`, name, preset: true, checked: false,
      quantity: '0', file: null, preview: null, existingImage: null,
    })))
  }

  function openAdd() {
    resetForm()
    productDialog.current?.showModal()
  }

  function openEdit(product) {
    resetForm()
    setEditing(product)
    setForm({
      sku: product.product_sku || '',
      name: product.product_name || '',
      category: product.product_category || '',
      description: product.product_description || '',
      price: product.product_price == null ? '0' : String(product.product_price),
      lowStock: product.lowstock_thereshold == null ? '0' : String(product.lowstock_thereshold),
      customizable: Boolean(product.customizable),
      status: String(product.product_status).toLowerCase() === 'inactive' ? 'Inactive' : 'Active',
    })
    setMainImagePreview(isWebUrl(product.product_image) ? product.product_image : null)
    if (product.product_category) {
      setCategories((current) => current.includes(product.product_category)
        ? current : [...current, product.product_category])
    }

    const base = PRESET_COLORS.map((name, index) => ({
      id: `preset-${index}`, name, preset: true, checked: false,
      quantity: '0', file: null, preview: null, existingImage: null,
    }))
    getVariations(product).forEach((variation, index) => {
      let entry = base.find((item) =>
        item.preset && item.name.toLowerCase() === variation.color.toLowerCase())
      if (!entry) {
        entry = {
          id: `custom-${index}`, name: variation.color, preset: false, checked: false,
          quantity: '0', file: null, preview: null, existingImage: null,
        }
        base.push(entry)
      }
      entry.checked = true
      entry.quantity = String(variation.quantity)
      entry.existingImage = variation.image
    })
    setEntries(base)
    setActiveTab('product')
    productDialog.current?.showModal()
  }

  function closeProduct() {
    productDialog.current?.close()
  }

  function handleMainImage(event) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      validateImage(file)
      setMainImage(file)
      setMainImagePreview(URL.createObjectURL(file))
      setFormMessage(null)
    } catch (error) {
      event.target.value = ''
      setFormMessage({ type: 'danger', text: error.message })
    }
  }

  function addCustomCategory() {
    const name = newCategory.trim()
    if (!name) return
    setCategories((current) => current.some((item) => item.toLowerCase() === name.toLowerCase())
      ? current : [...current, name])
    setForm((current) => ({ ...current, category: name }))
    setNewCategory('')
  }

  function addCustomColor() {
    setEntries((current) => [
      ...current,
      {
        id: `custom-${Date.now()}`,
        name: '',
        preset: false,
        checked: true,
        quantity: '0',
        file: null,
        preview: null,
        existingImage: null,
      },
    ])
  }

  function updateEntry(id, patch) {
    setEntries((current) => current.map((entry) =>
      entry.id === id ? { ...entry, ...patch } : entry))
  }

  function handleVariationImage(id, event) {
    const file = event.target.files?.[0]
    if (!file) return
    try {
      validateImage(file)
      updateEntry(id, { file, preview: URL.createObjectURL(file) })
      setFormMessage(null)
    } catch (error) {
      event.target.value = ''
      setFormMessage({ type: 'danger', text: error.message })
    }
  }

  async function uploadImage(file, prefix = '') {
    validateImage(file)
    const extension = file.type.split('/')[1].replace('jpeg', 'jpg')
    const path = `products/${prefix}${crypto.randomUUID?.() || Date.now()}-${Math.random().toString(36).slice(2)}.${extension}`
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false })
    if (error) throw error
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path)
    return { path, url: data.publicUrl }
  }

  async function removeUrls(urls) {
    const paths = urls
      .filter(isWebUrl)
      .map((url) => {
        const marker = `/object/public/${BUCKET}/`
        const index = url.indexOf(marker)
        return index >= 0 ? url.slice(index + marker.length) : null
      })
      .filter(Boolean)
    if (paths.length) await supabase.storage.from(BUCKET).remove([...new Set(paths)])
  }

  async function saveProduct(event) {
    event.preventDefault()
    setFormMessage(null)

    const selected = entries.filter((entry) => entry.checked)
    const names = new Set()
    for (const entry of selected) {
      const name = entry.name.trim()
      if (!name) {
        setFormMessage({ type: 'danger', text: 'Enter a name for the new color, or uncheck it.' })
        return
      }
      if (names.has(name.toLowerCase())) {
        setFormMessage({ type: 'danger', text: `The color "${name}" is listed more than once.` })
        return
      }
      names.add(name.toLowerCase())
      const quantity = Number(entry.quantity)
      if (!Number.isInteger(quantity) || quantity < 0) {
        setFormMessage({ type: 'danger', text: `Enter a whole-number quantity (0 or more) for ${name}.` })
        return
      }
    }

    setSaving(true)
    const uploadedPaths = []
    try {
      let productImage = editing?.product_image || null
      if (mainImage) {
        const uploaded = await uploadImage(mainImage)
        uploadedPaths.push(uploaded.path)
        productImage = uploaded.url
      }

      const details = []
      for (const entry of selected) {
        let image = entry.existingImage
        if (entry.file) {
          const uploaded = await uploadImage(entry.file, 'variation-')
          uploadedPaths.push(uploaded.path)
          image = uploaded.url
        }
        details.push({ color: entry.name.trim(), quantity: Number(entry.quantity), image: image || null })
      }

      const payload = {
        product_sku: form.sku.trim(),
        product_name: form.name.trim(),
        product_category: form.category,
        product_description: form.description.trim(),
        product_price: Number(form.price),
        lowstock_thereshold: Number(form.lowStock),
        customizable: form.customizable,
        product_status: form.status,
        product_variations: details.map((item) => item.color).join(', '),
        variation_details: details,
        product_image: productImage,
      }

      let result
      if (editing) {
        result = await supabase.from(TABLE).update(payload).eq('product_id', editing.product_id).select()
      } else {
        result = await supabase.from(TABLE).insert(payload).select()
      }
      if (result.error) throw result.error
      if (!result.data?.length) throw new Error('Nothing was saved. Check the table permissions and that the row exists.')

      const saved = result.data[0]
      const nextProducts = editing
        ? products.map((item) => String(item.product_id) === String(saved.product_id) ? saved : item)
        : [saved, ...products]
      setProducts(nextProducts)
      updateCategories(nextProducts)
      if (categoryFilter !== 'all' && saved.product_category !== categoryFilter) setCategoryFilter('all')
      setPageMessage({ type: 'success', text: editing ? 'Product updated successfully.' : 'Product saved successfully.' })

      if (editing) {
        const oldUrls = [editing.product_image, ...getVariations(editing).map((item) => item.image)].filter(Boolean)
        const newUrls = [saved.product_image, ...getVariations(saved).map((item) => item.image)].filter(Boolean)
        removeUrls(oldUrls.filter((url) => !newUrls.includes(url)))
      }
      productDialog.current?.close()
    } catch (error) {
      if (uploadedPaths.length) await supabase.storage.from(BUCKET).remove(uploadedPaths)
      setFormMessage({ type: 'danger', text: error.message })
    } finally {
      setSaving(false)
    }
  }

  function openView(product) {
    setViewProduct(product)
    viewDialog.current?.showModal()
  }

  function openDelete(product) {
    setDeleteProduct(product)
    setDeleteMessage(null)
    deleteDialog.current?.showModal()
  }

  async function confirmDelete() {
    if (!deleteProduct) return
    setDeleteMessage(null)
    const { data, error } = await supabase
      .from(TABLE)
      .delete()
      .eq('product_id', deleteProduct.product_id)
      .select()
    if (error) {
      setDeleteMessage({ type: 'danger', text: error.message })
      return
    }
    if (!data?.length) {
      setDeleteMessage({ type: 'danger', text: 'Nothing was deleted. Check the table delete policy.' })
      return
    }
    const next = products.filter((item) => String(item.product_id) !== String(deleteProduct.product_id))
    setProducts(next)
    updateCategories(next)
    deleteDialog.current?.close()
    setPageMessage({ type: 'success', text: 'Product deleted successfully.' })
    removeUrls([deleteProduct.product_image, ...getVariations(deleteProduct).map((item) => item.image)].filter(Boolean))
  }

  function openMenu(event, product) {
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    setMenu({ product, top: rect.bottom + 4, left: rect.right - 176 })
  }

  const visibleProducts = products.filter((product) =>
    categoryFilter === 'all' || String(product.product_category) === categoryFilter)

  return (
    <>
      <style>{STYLES}</style>
      <main className="pm-page">
        <div className="page-header">
          <div>
            <h1 className="page-title">Product Management</h1>
            <p className="page-subtitle">Global product catalog</p>
          </div>
          <div className="page-actions">
            <select
              className="form-select category-filter"
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              aria-label="Filter by category"
            >
              <option value="all">All Categories</option>
              {categories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
            <button type="button" className="btn add-product" onClick={openAdd}>Add Product</button>
          </div>
        </div>

        {pageMessage && (
          <div className={`alert alert-${pageMessage.type}`} role="alert">{pageMessage.text}</div>
        )}

        <div className="product-table">
          <table className="table">
            <thead>
              <tr>
                <th>SKU</th><th>Image</th><th>Product</th><th>Category</th>
                <th>Variations</th><th>Customizable</th><th>Price</th>
                <th>Low Stock Threshold</th><th>Status</th><th><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visibleProducts.length === 0 ? (
                <tr><td colSpan="10" className="text-center text-muted">
                  {products.length ? 'No products in this category.' : 'No products yet.'}
                </td></tr>
              ) : visibleProducts.map((product) => (
                <tr key={product.product_id}>
                  <td className="sku">{product.product_sku}</td>
                  <td>
                    <div className="product-img">
                      {isWebUrl(product.product_image)
                        ? <img src={product.product_image} alt="Product" loading="lazy" />
                        : <span>▧</span>}
                    </div>
                  </td>
                  <td className="product-name">
                    {product.product_name}
                    {product.product_description && <small className="product-description">{product.product_description}</small>}
                  </td>
                  <td>{product.product_category}</td>
                  <td className="variation">{product.product_variations || '-'}</td>
                  <td>{product.customizable ? 'Yes' : 'No'}</td>
                  <td className="price">{formatPrice(product.product_price)}</td>
                  <td className="threshold">{product.lowstock_thereshold}</td>
                  <td>
                    <span className={`badge ${String(product.product_status).toLowerCase() === 'active' ? 'status-in' : 'status-inactive'}`}>
                      {product.product_status}
                    </span>
                  </td>
                  <td className="actions">
                    <button type="button" className="icon-btn row-menu-btn" aria-label="Actions"
                      onClick={(event) => openMenu(event, product)}>•••</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {menu && (
          <div className="row-menu" style={{ top: menu.top, left: menu.left }} role="menu">
            <button type="button" role="menuitem" onClick={() => { openView(menu.product); setMenu(null) }}>◉ View Details</button>
            <button type="button" role="menuitem" onClick={() => { openEdit(menu.product); setMenu(null) }}>✎ Edit</button>
            <button type="button" role="menuitem" className="danger" onClick={() => { openDelete(menu.product); setMenu(null) }}>⌫ Delete</button>
          </div>
        )}

        <dialog className="product-details" ref={productDialog} onClose={resetForm}>
          <form id="product-form" onSubmit={saveProduct}>
            <div className="dialog-header">
              <h5>{editing ? 'Edit Product' : 'Add New Product'}</h5>
              <button type="button" className="btn-close" aria-label="Close" onClick={closeProduct}></button>
            </div>
            <div className="dialog-body">
              {formMessage && <div className={`alert alert-${formMessage.type}`} role="alert">{formMessage.text}</div>}
              <ul className="nav dialog-tabs">
                <li><button type="button" className={`nav-link ${activeTab === 'product' ? 'active' : ''}`} onClick={() => setActiveTab('product')}>PRODUCT</button></li>
                <li><button type="button" className={`nav-link ${activeTab === 'materials' ? 'active' : ''}`} onClick={() => setActiveTab('materials')}>MATERIALS</button></li>
              </ul>

              {activeTab === 'product' ? (
                <div>
                  <div className="product-top">
                    <div className="product-image">
                      <label className="form-label" htmlFor="product-image-input">Product Image</label>
                      <input type="file" className="visually-hidden" id="product-image-input"
                        accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleMainImage} />
                      <label className="upload-box" htmlFor="product-image-input">
                        {mainImagePreview
                          ? <img src={mainImagePreview} alt="Selected product preview" />
                          : <span className="upload-placeholder"><b>▧</b><small>Choose image</small></span>}
                      </label>
                      <small className="text-muted">PNG, JPG, WEBP, or GIF; up to 5 MB</small>
                    </div>
                    <div className="product-fields">
                      <div className="form-group">
                        <label className="form-label" htmlFor="product-sku">SKU</label>
                        <input className="form-control" id="product-sku" value={form.sku} required
                          onChange={(event) => setForm({ ...form, sku: event.target.value })} placeholder="KYC-001" />
                      </div>
                      <div className="form-group">
                        <label className="form-label" htmlFor="product-name">Product Name</label>
                        <input className="form-control" id="product-name" value={form.name} required
                          onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Product name" />
                      </div>
                      <div className="category">
                        <label className="form-label" htmlFor="product-category">Category</label>
                        <select className="form-select" id="product-category" value={form.category} required
                          onChange={(event) => setForm({ ...form, category: event.target.value })}>
                          <option value="" disabled>Select Category</option>
                          {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                        </select>
                        <button type="button" className="add-link" onClick={() => setShowNewCategory(true)}>Add New Category</button>
                        {showNewCategory && (
                          <div className="new-category">
                            <input type="text" className="form-control" value={newCategory} maxLength="50"
                              onChange={(event) => setNewCategory(event.target.value)}
                              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addCustomCategory() } }}
                              placeholder="Enter Category" />
                            <button type="button" className="confirm-category" onClick={addCustomCategory}>+</button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="form-group">
                    <label className="form-label" htmlFor="product-description">Description</label>
                    <textarea className="form-control" id="product-description" rows="2" value={form.description}
                      onChange={(event) => setForm({ ...form, description: event.target.value })} />
                  </div>
                  <div className="form-row">
                    <div className="form-group">
                      <label className="form-label" htmlFor="product-price">Price (₱)</label>
                      <input type="number" className="form-control" id="product-price" min="0" step="0.01" value={form.price}
                        onChange={(event) => setForm({ ...form, price: event.target.value })} required />
                    </div>
                    <div className="form-group">
                      <label className="form-label" htmlFor="lowstock-threshold">Low Stock</label>
                      <input type="number" className="form-control" id="lowstock-threshold" min="0" step="1" value={form.lowStock}
                        onChange={(event) => setForm({ ...form, lowStock: event.target.value })} required />
                    </div>
                  </div>
                  <div className="form-check form-field">
                    <input type="checkbox" className="form-check-input" id="customizable" checked={form.customizable}
                      onChange={(event) => setForm({ ...form, customizable: event.target.checked })} />
                    <label className="form-check-label" htmlFor="customizable">Customizable</label>
                  </div>

                  <div className="color-header">
                    <span className="section-label">Color Variations</span>
                    <button type="button" className="add-link" onClick={addCustomColor}>Add New Color</button>
                  </div>
                  <div className="color-box">
                    <div className="color-list">
                      {entries.map((entry) => (
                        <div className="color-item" key={entry.id}>
                          <input type="checkbox" className="form-check-input color-check" checked={entry.checked}
                            onChange={(event) => updateEntry(entry.id, { checked: event.target.checked })} />
                          {entry.preset
                            ? <label className="form-check-label">{entry.name}</label>
                            : <input className="color-input" value={entry.name} maxLength="30" placeholder="Color"
                              onChange={(event) => updateEntry(entry.id, { name: event.target.value })} />}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="variation-list">
                    {entries.filter((entry) => entry.checked).map((entry) => (
                      <div className="variation-card" key={entry.id}>
                        <label className="upload-box">
                          <input type="file" className="visually-hidden" accept="image/png,image/jpeg,image/webp,image/gif"
                            onChange={(event) => handleVariationImage(entry.id, event)} />
                          {(entry.preview || entry.existingImage)
                            ? <img src={entry.preview || entry.existingImage} alt="Variation preview" />
                            : <span className="upload-placeholder"><b>▧</b></span>}
                        </label>
                        <span className="variation-name">{entry.name || 'New color'}</span>
                        <div className="variation-qty">
                          <label>Quantity</label>
                          <input type="number" min="0" step="1" value={entry.quantity}
                            onChange={(event) => updateEntry(entry.id, { quantity: event.target.value })} />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="section-label status-label">Status</div>
                  <div className="status-options">
                    {['Active', 'Inactive'].map((status) => (
                      <div className="form-check" key={status}>
                        <input type="radio" className="form-check-input" id={`status-${status}`} name="status"
                          value={status} checked={form.status === status}
                          onChange={() => setForm({ ...form, status })} />
                        <label className="form-check-label" htmlFor={`status-${status}`}>{status}</label>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-muted pt-3">Materials form goes here.</p>
              )}
            </div>
            <div className="dialog-footer">
              <button type="button" className="btn cancel-btn" onClick={closeProduct}>Cancel</button>
              <button type="submit" className="btn next-btn" disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Save Changes' : 'Save Product'}
              </button>
            </div>
          </form>
        </dialog>

        <dialog className="product-details view-details" ref={viewDialog}>
          <div className="dialog-header">
            <h5>Product Details</h5>
            <button type="button" className="btn-close" aria-label="Close" onClick={() => viewDialog.current?.close()}></button>
          </div>
          <div className="dialog-body">
            {viewProduct && (
              <>
                <div className="detail-top">
                  <div className="product-img">
                    {isWebUrl(viewProduct.product_image)
                      ? <img src={viewProduct.product_image} alt="Product" />
                      : <span>▧</span>}
                  </div>
                  <div>
                    <h6 className="detail-name">{viewProduct.product_name}</h6>
                    <small className="detail-sku">{viewProduct.product_sku}</small>
                    <span className={`badge ${String(viewProduct.product_status).toLowerCase() === 'active' ? 'status-in' : 'status-inactive'}`}>
                      {viewProduct.product_status}
                    </span>
                  </div>
                </div>
                <div className="detail-grid">
                  <div className="detail-item"><span className="detail-label">Category</span><span className="detail-value">{viewProduct.product_category || '-'}</span></div>
                  <div className="detail-item"><span className="detail-label">Price</span><span className="detail-value">{formatPrice(viewProduct.product_price)}</span></div>
                  <div className="detail-item"><span className="detail-label">Low Stock Threshold</span><span className="detail-value">{viewProduct.lowstock_thereshold ?? '-'}</span></div>
                  <div className="detail-item"><span className="detail-label">Customizable</span><span className="detail-value">{viewProduct.customizable ? 'Yes' : 'No'}</span></div>
                  <div className="detail-item full"><span className="detail-label">Description</span><span className="detail-value">{viewProduct.product_description || 'No description'}</span></div>
                </div>
                <div className="detail-section-title">Color Variations</div>
                {getVariations(viewProduct).length ? getVariations(viewProduct).map((variation) => (
                  <div className="variation-card" key={variation.color}>
                    <div className="product-img">
                      {variation.image ? <img src={variation.image} alt={variation.color} /> : <span>▧</span>}
                    </div>
                    <span className="variation-name">{variation.color}</span>
                    <span className="variation-qty-text">Quantity: {variation.quantity}</span>
                  </div>
                )) : <p className="text-muted">No color variations.</p>}
              </>
            )}
          </div>
          <div className="dialog-footer">
            <button type="button" className="btn cancel-btn" onClick={() => viewDialog.current?.close()}>Close</button>
          </div>
        </dialog>

        <dialog className="product-details confirm-dialog" ref={deleteDialog}>
          <div className="dialog-header">
            <h5>Delete Product</h5>
            <button type="button" className="btn-close" aria-label="Close" onClick={() => deleteDialog.current?.close()}></button>
          </div>
          <div className="dialog-body">
            {deleteMessage && <div className={`alert alert-${deleteMessage.type}`} role="alert">{deleteMessage.text}</div>}
            <p className="confirm-text">
              Delete "{deleteProduct?.product_name || deleteProduct?.product_sku || 'this product'}"?
              The product and its images will be removed permanently. This cannot be undone.
            </p>
          </div>
          <div className="dialog-footer">
            <button type="button" className="btn cancel-btn" onClick={() => deleteDialog.current?.close()}>Cancel</button>
            <button type="button" className="btn delete-btn" onClick={confirmDelete}>Delete</button>
          </div>
        </dialog>
      </main>
    </>
  )
}

const STYLES = `
:root { --pink:#f0508c; --pink-dark:#e03a7a; --page-bg:#fce4ee; --text:#1f1a1d; --muted:#8a8085; --border:#f0ecee; }
.pm-page { min-height:100vh; margin-left:250px; padding:1.5rem; font-family:Poppins,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; font-size:.9rem; color:var(--text); background:var(--page-bg); }
.page-header { display:flex; justify-content:space-between; align-items:flex-end; flex-wrap:wrap; gap:1rem; margin-bottom:1.25rem; }
.page-title { font-size:1.4rem; font-weight:600; margin:0; }.page-subtitle { color:var(--muted); margin:0; }
.page-actions { display:flex; align-items:center; gap:.5rem }.category-filter { width:auto; height:2.75rem; border-radius:.5rem; }
.add-product { height:2.75rem; background:var(--pink); color:#fff; font-weight:500; border-radius:.5rem; padding:.55rem 1.1rem }.add-product:hover{background:var(--pink-dark);color:#fff}
.product-table { background:#fff; border-radius:1.25rem; overflow:hidden }.product-table .table { margin:0 }.product-table th,.product-table td{padding:.9rem .75rem;border-color:var(--border);vertical-align:middle}.product-table thead th{background:#faf8f9;color:#6b6368;font-size:.8rem;font-weight:500}
.sku{width:4.5rem;font-family:Consolas monospace;font-size:.7rem;color:var(--muted)}.product-img{width:2.5rem;height:2.5rem;border:1px solid var(--border);border-radius:.5rem;background:#f4f2f3;display:flex;align-items:center;justify-content:center;color:#b8b0b4;overflow:hidden}.product-img img{width:100%;height:100%;object-fit:cover}.product-name{font-weight:500;font-size:.95rem}.product-description{display:block;color:var(--muted);font-size:.75rem}.variation{color:#6b6368;font-size:.8rem}.price{font-weight:600}.threshold{color:#6b6368}.badge{font-weight:500;font-size:.75rem;padding:.3rem .6rem;border-radius:.4rem}.status-in{background:#e7f8ee;color:#15803d;border:1px solid #bfeacf}.status-inactive{background:#f3f1f2;color:#6b6368;border:1px solid #ded9dc}.icon-btn{border:none;background:none;color:var(--muted);padding:.25rem .4rem;border-radius:.4rem}.icon-btn:hover{background:#fdf0f5;color:var(--pink)}.product-table td.actions{width:3rem;text-align:right}.row-menu-btn{font-size:.8rem}
.row-menu{position:fixed;z-index:1080;min-width:11rem;padding:.35rem;background:#fff;border:1px solid var(--border);border-radius:.75rem;box-shadow:0 .5rem 1.5rem rgba(0,0,0,.15)}.row-menu button{display:flex;align-items:center;gap:.6rem;width:100%;padding:.5rem .75rem;border:none;border-radius:.5rem;background:none;font-size:.85rem;color:var(--text);text-align:left}.row-menu button:hover{background:#fdf0f5;color:var(--pink)}.row-menu button.danger{color:#c0262d}
.product-details{width:min(30rem,92vw);max-height:92vh;padding:0;border:none;border-radius:1.25rem;font-family:inherit;font-size:.8rem;color:var(--text);overflow:hidden}.product-details[open]{display:flex;flex-direction:column}.product-details::backdrop{background:rgba(0,0,0,.45)}#product-form{display:flex;flex-direction:column;min-height:0;max-height:92vh}.dialog-header{display:flex;justify-content:space-between;align-items:center;padding:1.25rem 1.5rem .9rem;border-bottom:1px solid #d9d9d9}.dialog-header h5{margin:0;font-size:1.15rem;font-weight:600}.dialog-header .btn-close{font-size:.6rem}.dialog-body{flex:1;min-height:0;overflow-y:auto;padding:.75rem 1.5rem 1rem}.dialog-tabs{gap:1.25rem;margin-bottom:.75rem}.dialog-tabs .nav-link{padding:.25rem 0;border:none;background:none;color:var(--text);font-size:.8rem;font-weight:600}.dialog-tabs .nav-link.active{color:var(--pink)}
.product-details .form-group{margin-bottom:.6rem}.product-details .form-label{display:block;margin-bottom:.2rem;font-size:.7rem;font-weight:500}.product-details .form-control,.product-details .form-select{border:1px solid #2b2b2b;border-radius:.5rem;padding:.4rem .6rem;font-size:.75rem}.product-details .form-control:focus,.product-details .form-select:focus{border-color:var(--pink);box-shadow:0 0 0 .2rem rgba(240,80,140,.15)}.product-details .form-check-input:checked{background:var(--pink);border-color:var(--pink)}.product-top{display:grid;grid-template-columns:10rem 1fr;gap:1rem;margin-bottom:.6rem}.upload-box{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:9.5rem;border:1.5px dashed #555;border-radius:.5rem;background:#f5f5f5;color:#777;cursor:pointer;overflow:hidden}.upload-box:hover{border-color:var(--pink)}.upload-box>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.upload-placeholder{display:flex;flex-direction:column;align-items:center}.upload-placeholder b{font-size:1.2rem}.add-link{border:none;background:none;color:var(--pink);font-size:.7rem;text-decoration:none}.category .add-link{margin-top:.35rem}.form-row{display:grid;grid-template-columns:1fr 1fr;gap:.75rem}.form-field{margin-top:.25rem}.section-label{font-size:.8rem;font-weight:600}.color-header{display:flex;justify-content:space-between;align-items:center;margin-top:1rem}.status-label{margin-top:1rem;margin-bottom:.4rem}.status-options{display:flex;gap:1rem}.status-options .form-check{margin:0}
.dialog-footer{display:flex;gap:.75rem;padding:.5rem 1.5rem 1.5rem}.dialog-footer .btn{flex:1;height:2.5rem;border-radius:.5rem;font-size:.85rem;font-weight:500}.cancel-btn{background:#fff;border:1px solid #2b2b2b;color:var(--text)}.cancel-btn:hover,.next-btn:hover{background:#f0508c;color:#fff;border-color:#f0508c}.next-btn{background:#fff;border:1px solid #2b2b2b;color:var(--text)}.new-category{display:flex;align-items:center;gap:.5rem;margin-top:.5rem}.new-category .form-control{flex:1}.confirm-category{border:none;background:none;color:var(--pink);font-size:1.1rem}.color-box{display:grid;grid-template-columns:repeat(3,1fr);gap:.5rem 1rem;margin-top:.4rem;padding:.75rem;border:1px solid #2b2b2b;border-radius:.5rem;background:#f7f7f7}.color-list{display:contents}.color-item{display:flex;align-items:center;gap:.5rem;min-width:0}.color-item .form-check-input{margin:0;flex-shrink:0}.color-item .form-check-label{cursor:pointer}.color-input{flex:1;min-width:0;width:100%;padding:.1rem 0;border:none;border-bottom:1px solid #ccc;background:none;outline:none;font-size:.75rem}
.variation-card{display:flex;align-items:center;gap:.75rem;margin-top:.6rem;padding:.6rem .75rem;border:1px solid #2b2b2b;border-radius:.5rem;background:#fff}.variation-card .upload-box{width:2.25rem;height:2.25rem;flex-shrink:0;border:1px dashed #777}.variation-name{flex:1;min-width:0;font-weight:500;font-size:.85rem;word-break:break-word}.variation-qty{display:flex;flex-direction:column;align-items:flex-end;gap:.15rem;font-size:.65rem;color:var(--muted)}.variation-qty input{width:6rem;padding:.3rem .6rem;border:1px solid #2b2b2b;border-radius:.5rem}.variation-qty-text{font-size:.8rem;color:#6b6368;white-space:nowrap}.detail-top{display:flex;align-items:center;gap:1rem;margin-bottom:1rem}.detail-top .product-img{width:6rem;height:6rem;flex-shrink:0;border-radius:.75rem;font-size:2rem}.detail-name{margin:0 0 .1rem;font-size:1.05rem;font-weight:600}.detail-sku{display:block;margin-bottom:.35rem;font-family:Consolas monospace;font-size:.75rem;color:var(--muted)}.detail-grid{display:grid;grid-template-columns:1fr 1fr;gap:.75rem 1rem}.detail-item.full{grid-column:1/-1}.detail-label{display:block;margin-bottom:.1rem;font-size:.7rem;font-weight:500;color:var(--muted)}.detail-value{font-size:.85rem}.detail-section-title{margin-top:1rem;font-size:.8rem;font-weight:600}.confirm-dialog{width:min(24rem,92vw)}.confirm-text{margin:0;font-size:.85rem;line-height:1.5}.delete-btn{background:#dc3545;border:1px solid #dc3545;color:#fff}.delete-btn:hover{background:#b02a37;border-color:#b02a37;color:#fff}
.visually-hidden{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}@media(max-width:900px){.pm-page{margin-left:0}.product-table{overflow-x:auto}.product-table .table{min-width:56rem}.product-top{grid-template-columns:8.5rem 1fr}}
`
