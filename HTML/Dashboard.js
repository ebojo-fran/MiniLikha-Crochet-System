/* =========================================================================
   Dashboard — all data is loaded from the backend; nothing is hard-coded.
   ========================================================================= */

// ---- Configuration: point these at your backend routes -------------------
const CONFIG = {
  productsUrl: "/api/products",
  transactionsUrl: "/api/transactions",
  lowStockThreshold: 10, // used only when a product has no reorder level of its own
  trailingMonths: 5,     // number of bars shown on each KPI card
  topCustomers: 5,
  currency: "PHP",
  locale: "en-PH",
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
]

const CATEGORY_COLORS = [
  "#2563eb", "#16a34a", "#f59e0b", "#db2777", "#7c3aed", "#0891b2", "#94a3b8",
]

/* -------------------------------------------------------------------------
   Normalisers — the only place that knows your database's column names.
   Adjust the field names on the right-hand side to match your API response.
   ------------------------------------------------------------------------- */
function normalizeProduct(p) {
  return {
    id: String(p.id ?? p.product_id),
    name: p.name ?? p.product_name ?? "Unnamed product",
    category: p.category ?? p.category_name ?? "Uncategorized",
    price: Number(p.price ?? 0),
    stock: Number(p.stock ?? p.quantity ?? 0),
    reorderLevel: p.reorderLevel ?? p.reorder_level ?? null,
  }
}

function normalizeTransaction(t) {
  // Supports either a transaction with an `items` array, or one row per product.
  const rawItems = Array.isArray(t.items)
    ? t.items
    : [{ productId: t.productId ?? t.product_id, quantity: t.quantity, price: t.price, total: t.total }]

  const items = rawItems.map((i) => {
    const quantity = Number(i.quantity ?? i.qty ?? 0)
    const price = Number(i.price ?? i.unitPrice ?? i.unit_price ?? 0)
    return {
      productId: String(i.productId ?? i.product_id),
      quantity,
      amount: Number(i.total ?? i.amount ?? quantity * price),
    }
  })

  return {
    id: String(t.id ?? t.transaction_id),
    date: String(t.date ?? t.transaction_date).slice(0, 10), // YYYY-MM-DD
    customer: t.customer ?? t.customerName ?? t.customer_name ?? "Walk-in",
    items,
    total: Number(t.total ?? items.reduce((s, i) => s + i.amount, 0)),
  }
}

/* ---------------------------- Data loading ------------------------------- */
async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: "application/json" } })
  if (!res.ok) throw new Error(`${url} responded with ${res.status}`)
  const body = await res.json()
  return Array.isArray(body) ? body : body.data ?? [] // accepts [..] or { data: [..] }
}

async function loadData() {
  const [products, transactions] = await Promise.all([
    fetchJson(CONFIG.productsUrl),
    fetchJson(CONFIG.transactionsUrl),
  ])
  return {
    products: products.map(normalizeProduct),
    transactions: transactions.map(normalizeTransaction).filter((t) => t.date),
  }
}

/* ------------------------------ Analytics -------------------------------- */
const monthKey = (date) => date.slice(0, 7) // "YYYY-MM"

const peso = (n) =>
  new Intl.NumberFormat(CONFIG.locale, {
    style: "currency",
    currency: CONFIG.currency,
    maximumFractionDigits: 0,
  }).format(n)

function summarize(transactions, products) {
  const byId = new Map(products.map((p) => [p.id, p]))
  const categories = new Map()
  const customers = new Map()
  let revenue = 0
  let itemsSold = 0

  for (const t of transactions) {
    revenue += t.total
    const c = customers.get(t.customer) ?? { name: t.customer, orders: 0, total: 0 }
    c.orders += 1
    c.total += t.total
    customers.set(t.customer, c)

    for (const i of t.items) {
      itemsSold += i.quantity
      const cat = byId.get(i.productId)?.category ?? "Uncategorized"
      categories.set(cat, (categories.get(cat) ?? 0) + i.amount)
    }
  }

  return {
    revenue,
    itemsSold,
    customerCount: customers.size,
    categories: [...categories].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    customers: [...customers.values()].sort((a, b) => b.total - a.total),
  }
}

function trailingBuckets(transactions, months) {
  return months.map((m) => {
    const inMonth = transactions.filter((t) => monthKey(t.date) === m)
    return {
      month: m,
      revenue: inMonth.reduce((s, t) => s + t.total, 0),
      orders: inMonth.length,
      items: inMonth.reduce((s, t) => s + t.items.reduce((a, i) => a + i.quantity, 0), 0),
      customers: new Set(inMonth.map((t) => t.customer)).size,
    }
  })
}

function lowStockItems(products) {
  return products
    .filter((p) => p.stock <= (p.reorderLevel ?? CONFIG.lowStockThreshold))
    .sort((a, b) => a.stock - b.stock)
}

/* ------------------------------ DOM helpers ------------------------------ */
// Builds elements with textContent so database values are never parsed as HTML.
function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function emptyRow(list, message) {
  list.replaceChildren(el("li", "empty", message))
}

const SVG_NS = "http://www.w3.org/2000/svg"
function svg(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  return node
}

/* ------------------------------- Renderers ------------------------------- */
function renderKpi(id, value, bars) {
  const card = document.getElementById(id)
  card.querySelector("[data-value]").textContent = value
  const max = Math.max(...bars, 1)
  card.querySelector("[data-bars]").replaceChildren(
    ...bars.map((v) => {
      const bar = el("span")
      bar.style.height = `${(v / max) * 100}%`
      return bar
    }),
  )
}

function renderDonut(categories) {
  const chart = document.getElementById("donut")
  const legend = document.getElementById("donut-legend")
  const total = categories.reduce((s, c) => s + c.value, 0)
  chart.replaceChildren()

  if (!total) {
    emptyRow(legend, "No sales recorded yet.")
    return
  }

  // Fold anything past the 6th category into "Other"
  const shown = categories.slice(0, 6)
  const rest = categories.slice(6).reduce((s, c) => s + c.value, 0)
  if (rest) shown.push({ name: "Other", value: rest })

  const r = 45
  const circumference = 2 * Math.PI * r
  let offset = 0

  chart.append(svg("circle", { cx: 60, cy: 60, r, fill: "none", stroke: "var(--line)", "stroke-width": 16 }))
  shown.forEach((c, i) => {
    const len = (c.value / total) * circumference
    chart.append(
      svg("circle", {
        cx: 60, cy: 60, r,
        fill: "none",
        stroke: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
        "stroke-width": 16,
        "stroke-dasharray": `${len} ${circumference - len}`,
        "stroke-dashoffset": -offset,
        transform: "rotate(-90 60 60)",
      }),
    )
    offset += len
  })

  const totalText = svg("text", { x: 60, y: 60, "text-anchor": "middle", class: "donut-total" })
  totalText.textContent = peso(total)
  const caption = svg("text", { x: 60, y: 71, "text-anchor": "middle", class: "donut-caption" })
  caption.textContent = "Total"
  chart.append(totalText, caption)

  legend.replaceChildren(
    ...shown.map((c, i) => {
      const li = el("li")
      const swatch = el("span", "swatch")
      swatch.style.background = CATEGORY_COLORS[i % CATEGORY_COLORS.length]
      li.append(swatch, el("span", "", c.name), el("span", "pct", `${((c.value / total) * 100).toFixed(1)}%`))
      return li
    }),
  )
}

function renderCustomers(customers) {
  const list = document.getElementById("customer-list")
  if (!customers.length) return emptyRow(list, "No customers yet.")

  list.replaceChildren(
    ...customers.slice(0, CONFIG.topCustomers).map((c, i) => {
      const li = el("li")
      const info = el("div")
      info.append(el("div", "cust-name", c.name), el("div", "cust-meta", `${c.orders} order${c.orders === 1 ? "" : "s"}`))
      li.append(el("span", "rank", String(i + 1)), info, el("span", "cust-total", peso(c.total)))
      return li
    }),
  )
}

function renderLowStock(items) {
  const list = document.getElementById("low-stock-list")
  document.getElementById("stock-count").textContent = items.length ? `${items.length} item${items.length === 1 ? "" : "s"}` : ""
  if (!items.length) return emptyRow(list, "All products are well stocked.")

  list.replaceChildren(
    ...items.map((p) => {
      const li = el("li")
      const name = el("span", "stock-name", p.name)
      name.title = p.name
      const badge = el("span", p.stock <= 0 ? "stock-badge out" : "stock-badge", p.stock <= 0 ? "Out of stock" : `${p.stock} left`)
      li.append(name, badge)
      return li
    }),
  )
}

function renderSales(transactions, products, label) {
  const body = document.getElementById("sales-body")
  document.getElementById("sales-subtitle").textContent = label
  const byId = new Map(products.map((p) => [p.id, p]))

  if (!transactions.length) {
    const tr = el("tr")
    const td = el("td", "empty", "No sales recorded yet.")
    td.colSpan = 5
    tr.append(td)
    body.replaceChildren(tr)
    return
  }

  body.replaceChildren(
    ...transactions.map((t) => {
      const tr = el("tr")
      const names = t.items.map((i) => byId.get(i.productId)?.name ?? "Unknown product").join(", ")
      const qty = t.items.reduce((s, i) => s + i.quantity, 0)
      tr.append(
        el("td", "", t.id),
        el("td", "", t.customer),
        el("td", "", names),
        el("td", "num", qty.toLocaleString()),
        el("td", "num", peso(t.total)),
      )
      return tr
    }),
  )
}

/* -------------------------------- Main ----------------------------------- */
function render({ products, transactions }) {
  const s = summarize(transactions, products)

  const months = [...new Set(transactions.map((t) => monthKey(t.date)))].sort().slice(-CONFIG.trailingMonths)
  const buckets = trailingBuckets(transactions, months)

  renderKpi("kpi-revenue", peso(s.revenue), buckets.map((b) => b.revenue))
  renderKpi("kpi-products", products.length.toLocaleString(), buckets.map((b) => b.orders))
  renderKpi("kpi-items", s.itemsSold.toLocaleString(), buckets.map((b) => b.items))
  renderKpi("kpi-customers", s.customerCount.toLocaleString(), buckets.map((b) => b.customers))

  // "Since <Mon YYYY>" based on the earliest transaction
  const since = transactions.reduce((d, t) => (!d || t.date < d ? t.date : d), "")
  document.getElementById("customers-subtitle").textContent = since
    ? `Since ${MONTHS[Number(since.slice(5, 7)) - 1].slice(0, 3)} ${since.slice(0, 4)}`
    : "All time"

  renderDonut(s.categories)
  renderCustomers(s.customers)
  renderLowStock(lowStockItems(products))

  const latestDate = transactions.reduce((d, t) => (t.date > d ? t.date : d), "")
  const latestLabel = latestDate
    ? new Date(`${latestDate}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : ""
  renderSales(transactions.filter((t) => t.date === latestDate), products, latestLabel)
}

async function init() {
  const status = document.getElementById("status")
  try {
    render(await loadData())
    status.textContent = ""
  } catch (err) {
    console.error(err)
    status.textContent = "Couldn’t load dashboard data. Check that the API is running and try refreshing."
    status.classList.add("error")
  }
}

document.addEventListener("DOMContentLoaded", init)