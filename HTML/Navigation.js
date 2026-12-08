const navScriptUrl = document.currentScript.src;
const navBase = new URL(".", navScriptUrl);
const supabaseRestUrl = "https://gvxhztjsotpneidmicze.supabase.co/rest/v1/";
const supabasePublishableKey = "sb_publishable_aQAzfvCKEUWsGko72FSRSQ_83lQ4fIA";
let navigationPromise = null;
let lowStockAlerts = [];
let lowStockLoading = true;
let lowStockError = null;
let lowStockRequest = null;
let lowStockRefreshQueued = false;
let lowStockFilter = "all";
let navigationEventsBound = false;
const colorVariationNames = new Set([
    "beige", "black", "blue", "brown", "coral", "cream", "cyan", "gray",
    "green", "grey", "lavender", "light blue", "lilac", "magenta", "maroon",
    "navy", "olive", "orange", "pink", "purple", "red", "teal", "turquoise",
    "violet", "white", "yellow"
]);

function ensureStylesheet(id, href) {
    if (document.getElementById(id)) return;
    if (Array.from(document.querySelectorAll('link[rel="stylesheet"]')).some((link) => link.href === new URL(href, document.baseURI).href)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
}

function getInitials(email) {
    const parts = email.split("@")[0].split(/[._\-+\d]+/).filter(Boolean);
    if (!parts.length) return "U";
    return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

function updateLowStockCount() {
    const text = document.getElementById("lowStockText");
    if (!text) return;
    if (lowStockLoading) {
        text.textContent = "Low Stock: Loading...";
    } else if (lowStockError) {
        text.textContent = "Low Stock: unavailable";
    } else {
        text.textContent = "Low Stock: " + lowStockAlerts.length + " items";
    }
}

function showAlerts(filter) {
    const list = document.getElementById("lowStockList");
    if (!list) return;
    if (lowStockLoading) {
        list.textContent = "Loading low stock alerts...";
        return;
    }
    if (lowStockError) {
        list.textContent = "Low stock alerts couldn't be loaded.";
        return;
    }
    const shown = lowStockAlerts.filter((item) => filter === "all" || item.type === filter);
    list.replaceChildren();
    if (!shown.length) {
        const empty = document.createElement("p");
        empty.className = "low-stock-empty";
        empty.textContent = "No low stock alerts.";
        list.appendChild(empty);
        return;
    }
    shown.forEach((item) => {
        const card = document.createElement("div");
        card.className = "alert-item";
        const name = document.createElement("strong");
        name.textContent = item.name;
        if (item.productName) {
            const productName = document.createElement("small");
            productName.textContent = item.productName;
            card.appendChild(name);
            card.appendChild(productName);
        } else {
            card.appendChild(name);
        }
        const remaining = document.createElement("small");
        remaining.textContent = "Remaining : " + item.remaining;
        card.appendChild(remaining);
        list.appendChild(card);
    });
}

function numberValue(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

function findField(row, names) {
    return names.find((name) => Object.prototype.hasOwnProperty.call(row, name));
}

function isColorVariation(name) {
    return colorVariationNames.has(String(name).trim().toLowerCase());
}

async function requestRows(table, select) {
    const url = new URL(table, supabaseRestUrl);
    url.searchParams.set("select", select);
    const response = await fetch(url, {
        headers: {
            apikey: supabasePublishableKey,
            Authorization: "Bearer " + supabasePublishableKey,
            Accept: "application/json"
        }
    });
    if (!response.ok) {
        const detail = await response.text();
        throw new Error("Supabase returned " + response.status + " while loading " + table + ": " + detail);
    }
    const rows = await response.json();
    if (!Array.isArray(rows)) {
        throw new Error("Supabase returned an unexpected response for " + table + ".");
    }
    return rows;
}

function rawMaterialAlert(row) {
    const nameField = findField(row, ["name", "material_name", "raw_material_name", "item_name"]);
    const stockField = findField(row, [
        "current_stock", "currentStock", "material_stock", "stock", "quantity",
        "material_quantity", "stock_quantity", "quantity_in_stock"
    ]);
    const reorderField = findField(row, [
        "reorder_level", "reorderLevel", "low_stock_threshold",
        "lowstock_threshold", "lowstock_thereshold", "min_stock", "minStock"
    ]);
    if (!nameField || !stockField) {
        throw new Error("A raw_materials row is missing its name or stock field.");
    }

    const variationsField = findField(row, ["variations", "material_variations"]);
    let variations = variationsField ? row[variationsField] : null;
    if (typeof variations === "string") {
        try {
            variations = JSON.parse(variations);
        } catch (error) {
            throw new Error("Raw material " + row[nameField] + " has invalid variations data.");
        }
    }

    const stock = Array.isArray(variations) && variations.length
        ? variations.reduce((total, variation) => total + numberValue(
            variation.stock ?? variation.quantity ?? variation.variation_quantity
        ), 0)
        : numberValue(row[stockField]);
    const reorderLevel = reorderField ? numberValue(row[reorderField]) : 0;
    return {
        type: "material",
        name: String(row[nameField]),
        remaining: stock,
        isLow: stock <= reorderLevel
    };
}

async function loadLowStockAlerts() {
    const [products, finishedGoods, materials] = await Promise.all([
        requestRows("product_management", "product_id,product_sku,product_name,lowstock_thereshold,product_variations"),
        requestRows("finished_goods", "product_id,variation_name,variation_quantity"),
        requestRows("raw_materials", "*")
    ]);

    const finishedGoodsByProduct = new Map();
    finishedGoods.forEach((variation) => {
        const productId = String(variation.product_id);
        if (!finishedGoodsByProduct.has(productId)) finishedGoodsByProduct.set(productId, []);
        finishedGoodsByProduct.get(productId).push({
            name: String(variation.variation_name || "Default"),
            stock: numberValue(variation.variation_quantity)
        });
    });

    const productAlerts = products
        .flatMap((product) => {
            const productName = String(product.product_name || product.product_sku || "Unnamed product");
            let variations = finishedGoodsByProduct.get(String(product.product_id)) || [];
            if (!variations.length) {
                const variationNames = String(product.product_variations || "")
                    .split(",")
                    .map((name) => name.trim())
                    .filter(Boolean);
                variations = (variationNames.length ? variationNames : ["Default"]).map((name) => ({
                    name: name,
                    stock: 0
                }));
            }

            const variationThreshold = Math.ceil(
                numberValue(product.lowstock_thereshold) / variations.length
            );
            return variations
                .filter((variation) => variation.stock <= variationThreshold)
                .map((variation) => {
                    const hasVariationName = variation.name !== "Default";
                    return {
                        type: "product",
                        name: hasVariationName && isColorVariation(variation.name)
                            ? variation.name + " " + productName
                            : hasVariationName ? variation.name : productName,
                        productName: productName,
                        remaining: variation.stock
                    };
                });
        });
    const materialAlerts = materials
        .map(rawMaterialAlert)
        .filter((material) => material.isLow);

    return productAlerts.concat(materialAlerts);
}

function refreshLowStockData(forceRefresh) {
    if (lowStockRequest) {
        if (forceRefresh) lowStockRefreshQueued = true;
        return lowStockRequest;
    }
    lowStockLoading = true;
    lowStockError = null;
    updateLowStockCount();
    showAlerts(lowStockFilter);

    lowStockRequest = loadLowStockAlerts()
        .then((alerts) => {
            lowStockAlerts = alerts;
        })
        .catch((error) => {
            lowStockError = error;
            console.error("Low stock alerts could not be refreshed.", error);
        })
        .finally(() => {
            lowStockLoading = false;
            lowStockRequest = null;
            updateLowStockCount();
            showAlerts(lowStockFilter);
            if (lowStockRefreshQueued) {
                lowStockRefreshQueued = false;
                refreshLowStockData();
            }
        });
    return lowStockRequest;
}

window.refreshLowStockAlerts = function () {
    return refreshLowStockData(true);
};

function closeLowStock() {
    const panel = document.getElementById("lowStockPanel");
    const button = document.getElementById("lowStockBtn");
    if (!panel || !button) return;
    panel.hidden = true;
    button.classList.remove("open");
    button.setAttribute("aria-expanded", "false");
}

function setNavExpanded(expanded, persist) {
    document.body.classList.toggle("nav-expanded", expanded);
    const navToggle = document.querySelector(".logo-btn");
    if (navToggle) {
        navToggle.setAttribute("aria-expanded", String(expanded));
    }
    if (persist) {
        try {
            localStorage.setItem("navExpanded", String(expanded));
        } catch (error) {
            // The sidebar state still updates when storage is unavailable.
        }
    }
}

function bindNavigation() {
    const currentPage = document.body.dataset.page;
    const sidebar = document.getElementById("mySidenav");
    if (!sidebar) return;

    sidebar.querySelectorAll("a[data-page]").forEach((link) => {
        const active = link.dataset.page === currentPage;
        link.classList.toggle("active", active);
        if (link.dataset.label) link.title = link.dataset.label;
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    });

    if (navigationEventsBound) return;
    navigationEventsBound = true;

    sidebar.addEventListener("mouseenter", () => setNavExpanded(true, false));
    sidebar.addEventListener("click", (event) => {
        if (event.target instanceof Element && event.target.closest("a[data-page]")) {
            setNavExpanded(false, true);
        }
    });

    try {
        if (localStorage.getItem("navExpanded") === "true") {
            document.body.classList.add("nav-expanded");
        }
    } catch (error) {
        // Navigation still works when storage is unavailable.
    }
    const navToggle = document.querySelector(".logo-btn");
    if (navToggle) {
        navToggle.setAttribute("aria-expanded", String(document.body.classList.contains("nav-expanded")));
    }

    let email = "user@gmail.com";
    try {
        email = localStorage.getItem("userEmail") || email;
    } catch (error) {
        // Use the default initials when storage is unavailable.
    }
    const profile = document.getElementById("profileIcon");
    if (profile) profile.textContent = getInitials(email);

    const lowStock = document.getElementById("lowStock");
    if (currentPage === "dashboard" || currentPage === "settings") {
        if (lowStock) lowStock.hidden = true;
    }
    updateLowStockCount();

    document.querySelectorAll(".filter-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
            document.querySelectorAll(".filter-chip").forEach((item) => item.classList.remove("active"));
            chip.classList.add("active");
            lowStockFilter = chip.dataset.filter;
            showAlerts(lowStockFilter);
        });
    });

    document.addEventListener("click", (event) => {
        const lowStockElement = document.getElementById("lowStock");
        if (lowStockElement && !lowStockElement.contains(event.target)) closeLowStock();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") closeLowStock();
    });
    showAlerts("all");
    refreshLowStockData();
}

async function loadNavigation() {
    ensureStylesheet("navigation-icons", "https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.css");
    ensureStylesheet("navigation-styles", new URL("Navigation.css", navBase).href);

    if (!document.getElementById("mySidenav")) {
        const response = await fetch(new URL("Navigation.html", navBase));
        if (!response.ok) throw new Error("Navigation markup could not be loaded: " + response.status);
        const html = await response.text();
        const template = new DOMParser().parseFromString(html, "text/html");
        const header = template.querySelector(".topbar");
        const sidebar = template.querySelector("#mySidenav");
        if (!header || !sidebar) throw new Error("Navigation.html is missing its header or sidebar.");
        template.querySelectorAll("[src], [href]").forEach((element) => {
            ["src", "href"].forEach((attribute) => {
                const value = element.getAttribute(attribute);
                if (value && !value.startsWith("#") && !/^(?:[a-z]+:|\/\/)/i.test(value)) {
                    element.setAttribute(attribute, new URL(value, navBase).href);
                }
            });
        });
        document.body.insertBefore(sidebar, document.body.firstChild);
        document.body.insertBefore(header, document.body.firstChild);
    }

    bindNavigation();
}

window.toggleNav = function () {
    setNavExpanded(!document.body.classList.contains("nav-expanded"), true);
};

window.toggleLowStock = function () {
    const panel = document.getElementById("lowStockPanel");
    const button = document.getElementById("lowStockBtn");
    if (!panel || !button) return;
    const open = panel.hidden;
    panel.hidden = !open;
    button.classList.toggle("open", open);
    button.setAttribute("aria-expanded", String(open));
    if (open) refreshLowStockData();
};

window.initNavigation = function () {
    if (!navigationPromise) {
        navigationPromise = loadNavigation().catch((error) => {
            navigationPromise = null;
            console.error(error);
            throw error;
        });
    } else if (document.getElementById("mySidenav")) {
        bindNavigation();
    }
    return navigationPromise;
};

window.initNavigation();