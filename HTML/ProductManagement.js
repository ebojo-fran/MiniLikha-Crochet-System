"use strict";

const SUPABASE_URL = "https://gvxhztjsotpneidmicze.supabase.co";
const SUPABASE_REST_URL = SUPABASE_URL + "/rest/v1/";
const SUPABASE_STORAGE_URL = SUPABASE_URL + "/storage/v1";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_aQAzfvCKEUWsGko72FSRSQ_83lQ4fIA";
const PRODUCT_TABLE = "product_management";
const FINISHED_GOODS_TABLE = "finished_goods";
const PRODUCT_IMAGE_BUCKET = "product-images";
const MAX_PRODUCT_IMAGE_SIZE = 5 * 1024 * 1024;
const PRODUCT_IMAGE_EXTENSIONS = new Map([
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
    ["image/webp", "webp"],
    ["image/gif", "gif"]
]);

// Colors listed in the Color Variations box (three per row)
const PRESET_COLORS = [
    "Pink", "Red", "Orange",
    "Yellow", "Green", "Blue",
    "Light Blue", "Purple", "Brown",
    "Black", "White", "Grey",
    "Default"
];

const PRODUCT_FIELDS = [
    "product_id",
    "product_sku",
    "product_name",
    "product_category",
    "product_description",
    "product_price",
    "lowstock_thereshold",
    "customizable",
    "product_status",
    "product_variations",
    "product_image",
    "finished_goods(id,product_id,variation_name,variation_quantity,variation_image)"
];

const productDialog = document.getElementById("productdetails");
const productDialogTitle = document.getElementById("product-dialog-title");
const productForm = document.getElementById("product-form");
const productRows = document.getElementById("product-rows");
const categoryFilter = document.getElementById("category-filter");
const categorySelect = document.getElementById("product-category");
const pageMessage = document.getElementById("product-message");
const formMessage = document.getElementById("form-message");
const saveButton = document.getElementById("save-product");
const productImageInput = document.getElementById("product-image-input");
const productImageUpload = document.getElementById("product-image-upload");
const productImagePreview = document.getElementById("product-image-preview");
const productImageHelp = document.getElementById("product-image-help");
const addCategoryLink = document.getElementById("add-category-link");
const newCategoryRow = document.getElementById("new-category-row");
const newCategoryInput = document.getElementById("new-category-input");
const confirmCategoryBtn = document.getElementById("confirm-category");
const addColorLink = document.getElementById("add-color-link");
const colorList = document.getElementById("color-list");
const addColorFieldBtn = document.getElementById("add-color-field");
const variationList = document.getElementById("variation-list");
const viewDialog = document.getElementById("view-dialog");
const viewBody = document.getElementById("view-body");
const deleteDialog = document.getElementById("delete-dialog");
const deleteText = document.getElementById("delete-text");
const deleteMessage = document.getElementById("delete-message");
const confirmDeleteBtn = document.getElementById("confirm-delete");
const rowMenu = document.getElementById("row-menu");

let products = [];
let imagePreviewUrl = null;
let editingProduct = null;       // the product being edited (null = adding a new one)
let productPendingDelete = null; // the product waiting for delete confirmation
let menuProduct = null;          // the product whose kebab menu is open
let menuButton = null;

function showMessage(element, message, isSuccess) {
    element.textContent = message;
    element.classList.toggle("alert-success", isSuccess);
    element.classList.toggle("alert-danger", !isSuccess);
    element.hidden = false;
}

function clearMessage(element) {
    element.textContent = "";
    element.hidden = true;
}

function getApiHeaders() {
    return {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: "Bearer " + SUPABASE_PUBLISHABLE_KEY
    };
}

function validateProductImage(file) {
    if (!PRODUCT_IMAGE_EXTENSIONS.has(file.type)) {
        throw new Error("Choose a PNG, JPG, WEBP, or GIF image.");
    }
    if (file.size > MAX_PRODUCT_IMAGE_SIZE) {
        throw new Error("The product image must be 5 MB or smaller.");
    }
}

function isWebUrl(value) {
    if (typeof value !== "string" || !value.trim()) {
        return false;
    }
    try {
        const url = new URL(value);
        return url.protocol === "https:" || url.protocol === "http:";
    } catch (error) {
        return false;
    }
}

/* ===== Main product image preview (inside the popup) ===== */

function clearImagePreview() {
    if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
        imagePreviewUrl = null;
    }
    productImagePreview.removeAttribute("src");
    productImagePreview.hidden = true;
    productImageUpload.classList.remove("has-image");
    productImageHelp.textContent = "PNG, JPG, WEBP, or GIF; up to 5 MB";
}

// While editing, show the image that is already saved
function showExistingProductImage(url) {
    productImagePreview.src = url;
    productImagePreview.hidden = false;
    productImageUpload.classList.add("has-image");
    productImageHelp.textContent = "Current image. Choose a file to replace it.";
}

function restoreProductImagePreview() {
    clearImagePreview();
    if (editingProduct && isWebUrl(editingProduct.product_image)) {
        showExistingProductImage(editingProduct.product_image);
    }
}

/* ===== Supabase storage ===== */

function getStorageObjectUrl(path, isPublic) {
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const visibility = isPublic ? "public/" : "";
    return SUPABASE_STORAGE_URL + "/object/" + visibility +
        encodeURIComponent(PRODUCT_IMAGE_BUCKET) + "/" + encodedPath;
}

// Turns a saved public image URL back into its path inside the bucket
function getStoragePathFromUrl(url) {
    const prefix = getStorageObjectUrl("", true);
    if (typeof url !== "string" || !url.startsWith(prefix)) {
        return null;
    }
    try {
        return decodeURIComponent(url.slice(prefix.length)) || null;
    } catch (error) {
        return null;
    }
}

async function uploadProductImage(file, namePrefix) {
    validateProductImage(file);

    const extension = PRODUCT_IMAGE_EXTENSIONS.get(file.type);
    const randomId = window.crypto && typeof window.crypto.randomUUID === "function"
        ? window.crypto.randomUUID()
        : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    const path = "products/" + (namePrefix || "") + randomId + "." + extension;
    const response = await fetch(getStorageObjectUrl(path, false), {
        method: "POST",
        headers: {
            ...getApiHeaders(),
            "Content-Type": file.type,
            "x-upsert": "false"
        },
        body: file
    });

    if (!response.ok) {
        throw await getResponseError(response);
    }

    return {
        path: path,
        url: getStorageObjectUrl(path, true)
    };
}

async function removeUploadedProductImage(path) {
    const response = await fetch(getStorageObjectUrl(path, false), {
        method: "DELETE",
        headers: getApiHeaders()
    });

    if (!response.ok) {
        throw await getResponseError(response);
    }
}

// Best-effort clean-up of images that are no longer used. Failures are ignored.
async function removeStoredImages(urls) {
    const paths = Array.from(new Set(urls.map(getStoragePathFromUrl).filter(Boolean)));
    await Promise.allSettled(paths.map(removeUploadedProductImage));
}

async function getResponseError(response) {
    const body = await response.text();
    let detail = body;

    try {
        const parsed = JSON.parse(body);
        detail = parsed.message || parsed.error_description || body;
    } catch (error) {
        // Keep the response body as the error detail when it is not JSON.
    }

    return new Error("Supabase returned " + response.status + ": " + detail);
}

async function requestProducts() {
    const url = new URL(PRODUCT_TABLE, SUPABASE_REST_URL);
    url.searchParams.set("select", PRODUCT_FIELDS.join(","));
    url.searchParams.set("order", "product_id.desc");

    const response = await fetch(url, {
        headers: {
            ...getApiHeaders(),
            Accept: "application/json"
        }
    });

    if (!response.ok) {
        throw await getResponseError(response);
    }

    const rows = await response.json();
    if (!Array.isArray(rows)) {
        throw new Error("Supabase returned an unexpected product list.");
    }
    return rows;
}

async function syncFinishedGoods(productId, variationRows) {
    const deleteUrl = new URL(FINISHED_GOODS_TABLE, SUPABASE_REST_URL);
    deleteUrl.searchParams.set("product_id", "eq." + productId);

    const deleteResponse = await fetch(deleteUrl, {
        method: "DELETE",
        headers: {
            ...getApiHeaders(),
            Accept: "application/json"
        }
    });

    if (!deleteResponse.ok) {
        throw await getResponseError(deleteResponse);
    }

    if (!variationRows.length) {
        return [];
    }

    const insertUrl = new URL(FINISHED_GOODS_TABLE, SUPABASE_REST_URL);
    const payload = variationRows.map(function (item) {
        return {
            product_id: productId,
            variation_name: item.color,
            variation_quantity: item.quantity,
            variation_image: item.image || null
        };
    });

    const insertResponse = await fetch(insertUrl, {
        method: "POST",
        headers: {
            ...getApiHeaders(),
            "Content-Type": "application/json",
            Accept: "application/json",
            Prefer: "return=representation"
        },
        body: JSON.stringify(payload)
    });

    if (!insertResponse.ok) {
        throw await getResponseError(insertResponse);
    }

    const savedVariations = await insertResponse.json();
    return Array.isArray(savedVariations) ? savedVariations : [];
}

/* ===== Categories ===== */

function addOption(select, value, label) {
    if (Array.from(select.options).some(function (option) { return option.value === value; })) {
        return;
    }

    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
}

function updateCategories() {
    const categories = new Set(["Keychain", "Bouquet"]);
    products.forEach(function (product) {
        if (product.product_category) {
            categories.add(String(product.product_category));
        }
    });

    Array.from(categorySelect.options).forEach(function (option) {
        if (option.value) {
            categories.add(option.value);
        }
    });

    const selectedFilter = categoryFilter.value;
    categoryFilter.replaceChildren(new Option("All Categories", "all"));
    Array.from(categories).sort().forEach(function (category) {
        addOption(categoryFilter, category, category);
    });
    categoryFilter.value = categories.has(selectedFilter) ? selectedFilter : "all";

    categories.forEach(function (category) {
        addOption(categorySelect, category, category);
    });
}

/* ===== Product table ===== */

function addCell(row, value, className) {
    const cell = document.createElement("td");
    if (className) {
        cell.className = className;
    }
    cell.textContent = value === null || value === undefined ? "" : String(value);
    row.appendChild(cell);
    return cell;
}

// The little square that shows an image, or an icon when there is none
function createImageBox(imageUrl) {
    const container = document.createElement("div");
    container.className = "product-img";

    if (isWebUrl(imageUrl)) {
        const image = document.createElement("img");
        image.src = new URL(imageUrl).href;
        image.alt = "Product";
        image.loading = "lazy";
        container.appendChild(image);
    } else {
        const icon = document.createElement("i");
        icon.className = "bi bi-image";
        container.appendChild(icon);
    }

    return container;
}

function addImageCell(row, imageUrl) {
    const cell = document.createElement("td");
    cell.appendChild(createImageBox(imageUrl));
    row.appendChild(cell);
}

function addActionsCell(row, product) {
    const cell = document.createElement("td");
    cell.className = "actions";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "icon-btn row-menu-btn";
    button.dataset.productId = String(product.product_id);
    button.setAttribute("aria-label", "Actions for " + (product.product_name || product.product_sku || "product"));
    button.setAttribute("aria-haspopup", "true");
    button.setAttribute("aria-expanded", "false");

    const icon = document.createElement("i");
    icon.className = "bi bi-three-dots-vertical";
    button.appendChild(icon);

    cell.appendChild(button);
    row.appendChild(cell);
}

function formatPrice(value) {
    const price = Number(value);
    return Number.isFinite(price)
        ? new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(price)
        : String(value || "");
}

function renderProducts() {
    closeRowMenu();

    const visibleProducts = products.filter(function (product) {
        return categoryFilter.value === "all" ||
            String(product.product_category) === categoryFilter.value;
    });

    productRows.replaceChildren();
    if (visibleProducts.length === 0) {
        const row = document.createElement("tr");
        const cell = addCell(row, products.length ? "No products in this category." : "No products yet.");
        cell.colSpan = 10;
        cell.className = "text-center text-muted";
        productRows.appendChild(row);
        return;
    }

    visibleProducts.forEach(function (product) {
        const row = document.createElement("tr");
        addCell(row, product.product_sku, "sku");
        addImageCell(row, product.product_image);   // only the main product image, never the variation images
        const nameCell = addCell(row, product.product_name, "product-name");
        if (product.product_description) {
            const description = document.createElement("small");
            description.className = "product-description";
            description.textContent = product.product_description;
            nameCell.appendChild(description);
        }
        addCell(row, product.product_category);
        const variations = getProductVariations(product);
        const variationsLabel = variations.length
            ? variations.map(function (v) { return v.color; }).join(", ")
            : (product.product_variations || "-");
        addCell(row, variationsLabel, "variation");
        addCell(row, product.customizable ? "Yes" : "No");
        addCell(row, formatPrice(product.product_price), "price");
        addCell(row, product.lowstock_thereshold, "threshold");

        const statusCell = addCell(row, "");
        const status = String(product.product_status || "").toLowerCase();
        const badge = document.createElement("span");
        badge.className = "badge " + (status === "active" ? "status-in" : "status-inactive");
        badge.textContent = product.product_status || "";
        statusCell.appendChild(badge);

        addActionsCell(row, product);
        productRows.appendChild(row);
    });
}

async function loadProducts() {
    productRows.innerHTML = '<tr><td colspan="10" class="text-center text-muted">Loading products...</td></tr>';
    try {
        products = await requestProducts();
        updateCategories();
        renderProducts();
        clearMessage(pageMessage);
    } catch (error) {
        productRows.innerHTML = '<tr><td colspan="10" class="text-center text-muted">Products could not be loaded.</td></tr>';
        showMessage(pageMessage, error.message, false);
    }
}

function findProduct(id) {
    return products.find(function (product) {
        return String(product.product_id) === String(id);
    }) || null;
}

/* ===== Color variations (checkbox + image + quantity per color) ===== */

const colorEntries = [];
let colorSequence = 0;

function getEntryName(entry) {
    return entry.nameInput ? entry.nameInput.value.trim() : entry.presetName;
}

// Shows or hides the card under the box and keeps its title in sync
function syncVariationCard(entry) {
    entry.card.hidden = !entry.checkbox.checked;
    entry.cardName.textContent = getEntryName(entry) || "New color";
}

function showEntryPreview(entry) {
    const url = entry.previewUrl || entry.existingImage;
    if (url) {
        entry.preview.src = url;
        entry.preview.hidden = false;
        entry.upload.classList.add("has-image");
    } else {
        entry.preview.removeAttribute("src");
        entry.preview.hidden = true;
        entry.upload.classList.remove("has-image");
    }
}

function clearEntryImage(entry) {
    if (entry.previewUrl) {
        URL.revokeObjectURL(entry.previewUrl);
        entry.previewUrl = null;
    }
    entry.fileInput.value = "";
    entry.existingImage = null;
    showEntryPreview(entry);
}

function createColorEntry(presetName, isCustom) {
    colorSequence += 1;
    const sequence = colorSequence;

    /* --- the checkbox cell inside the gray box --- */
    const item = document.createElement("div");
    item.className = "color-item";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "form-check-input color-check";
    checkbox.id = "color-check-" + sequence;
    item.appendChild(checkbox);

    let nameInput = null;
    if (isCustom) {
        nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.className = "color-input";
        nameInput.placeholder = "Color";
        nameInput.maxLength = 30;
        nameInput.autocomplete = "off";
        nameInput.setAttribute("aria-label", "Color name");
        item.appendChild(nameInput);
    } else {
        const label = document.createElement("label");
        label.className = "form-check-label";
        label.htmlFor = checkbox.id;
        label.textContent = presetName;
        item.appendChild(label);
    }

    /* --- the card under the box (image upload + name + quantity) --- */
    const card = document.createElement("div");
    card.className = "variation-card";
    card.hidden = true;

    const upload = document.createElement("label");
    upload.className = "upload-box";
    upload.title = "Choose image";

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.className = "visually-hidden";
    fileInput.accept = "image/png,image/jpeg,image/webp,image/gif";

    const preview = document.createElement("img");
    preview.alt = "Variation preview";
    preview.hidden = true;

    const placeholder = document.createElement("span");
    placeholder.className = "upload-placeholder";
    const placeholderIcon = document.createElement("i");
    placeholderIcon.className = "bi bi-image";
    placeholder.appendChild(placeholderIcon);

    upload.appendChild(fileInput);
    upload.appendChild(preview);
    upload.appendChild(placeholder);

    const cardName = document.createElement("span");
    cardName.className = "variation-name";

    const quantityWrap = document.createElement("div");
    quantityWrap.className = "variation-qty";
    const quantityLabel = document.createElement("label");
    quantityLabel.htmlFor = "variation-qty-" + sequence;
    quantityLabel.textContent = "Quantity";
    const quantityInput = document.createElement("input");
    quantityInput.type = "number";
    quantityInput.id = "variation-qty-" + sequence;
    quantityInput.min = "0";
    quantityInput.step = "1";
    quantityInput.value = "0";
    quantityWrap.appendChild(quantityLabel);
    quantityWrap.appendChild(quantityInput);

    card.appendChild(upload);
    card.appendChild(cardName);
    card.appendChild(quantityWrap);

    const entry = {
        item: item,
        checkbox: checkbox,
        nameInput: nameInput,
        presetName: presetName,
        card: card,
        cardName: cardName,
        upload: upload,
        fileInput: fileInput,
        preview: preview,
        quantityInput: quantityInput,
        existingImage: null,   // image already saved (edit mode)
        previewUrl: null       // temporary preview of a newly chosen file
    };

    checkbox.addEventListener("change", function () {
        syncVariationCard(entry);
    });

    if (nameInput) {
        nameInput.addEventListener("input", function () {
            syncVariationCard(entry);
        });
        nameInput.addEventListener("keydown", function (event) {
            if (event.key === "Enter") {
                event.preventDefault();
                addCustomColor();
            }
        });
    }

    fileInput.addEventListener("change", function () {
        const file = fileInput.files[0];
        if (!file) {
            showEntryPreview(entry);
            return;
        }

        try {
            validateProductImage(file);
        } catch (error) {
            fileInput.value = "";
            showEntryPreview(entry);
            showMessage(formMessage, error.message, false);
            return;
        }

        clearMessage(formMessage);
        if (entry.previewUrl) {
            URL.revokeObjectURL(entry.previewUrl);
        }
        entry.previewUrl = URL.createObjectURL(file);
        showEntryPreview(entry);
    });

    syncVariationCard(entry);
    colorEntries.push(entry);
    colorList.appendChild(item);
    variationList.appendChild(card);
    return entry;
}

function addCustomColor() {
    const last = colorEntries[colorEntries.length - 1];
    if (last && last.nameInput && !last.nameInput.value.trim()) {
        last.nameInput.focus();   // don't stack up empty fields
        return;
    }

    const entry = createColorEntry("", true);
    entry.nameInput.focus();
}

// Back to the starting state: nothing checked, custom colors removed
function resetColors() {
    while (colorEntries.length && colorEntries[colorEntries.length - 1].nameInput) {
        const entry = colorEntries.pop();
        clearEntryImage(entry);
        entry.item.remove();
        entry.card.remove();
    }

    colorEntries.forEach(function (entry) {
        entry.checkbox.checked = false;
        entry.quantityInput.value = "0";
        clearEntryImage(entry);
        syncVariationCard(entry);
    });

    addColorFieldBtn.hidden = true;
}

// What the admin checked: [{ color, quantity, file, existingImage }]
function collectVariations() {
    const result = [];
    const seen = new Set();

    colorEntries.forEach(function (entry) {
        if (!entry.checkbox.checked) {
            return;
        }

        const color = getEntryName(entry);
        if (!color) {
            throw new Error("Enter a name for the new color, or uncheck it.");
        }

        const key = color.toLowerCase();
        if (seen.has(key)) {
            throw new Error('The color "' + color + '" is listed more than once.');
        }
        seen.add(key);

        const quantity = Number(entry.quantityInput.value);
        if (!Number.isInteger(quantity) || quantity < 0) {
            throw new Error("Enter a whole-number quantity (0 or more) for " + color + ".");
        }

        result.push({
            color: color,
            quantity: quantity,
            file: entry.fileInput.files[0] || null,
            existingImage: entry.existingImage
        });
    });

    return result;
}

// Reads the saved variations of a product from finished_goods (used by edit and view)
function getProductVariations(product) {
    const rows = product && Array.isArray(product.finished_goods) ? product.finished_goods : [];

    if (rows.length > 0) {
        return rows
            .filter(function (row) {
                return row && typeof row.variation_name === "string" && row.variation_name.trim();
            })
            .map(function (row) {
                const quantity = Number(row.variation_quantity);
                return {
                    id: row.id,
                    color: row.variation_name.trim(),
                    quantity: Number.isFinite(quantity) && quantity > 0 ? Math.trunc(quantity) : 0,
                    image: isWebUrl(row.variation_image) ? row.variation_image : null
                };
            });
    }

    // Fallback for older products that only have comma-separated variation names
    return String(product.product_variations || "")
        .split(",")
        .map(function (name) { return name.trim(); })
        .filter(Boolean)
        .map(function (name) { return { color: name, quantity: 0, image: null }; });
}

// Fills the color box and cards from saved variations (edit mode)
function applyVariations(variations) {
    variations.forEach(function (variation) {
        let entry = colorEntries.find(function (candidate) {
            return !candidate.nameInput &&
                candidate.presetName.toLowerCase() === variation.color.toLowerCase();
        });

        if (!entry) {
            addColorFieldBtn.hidden = false;
            entry = createColorEntry("", true);
            entry.nameInput.value = variation.color;
        }

        entry.checkbox.checked = true;
        entry.quantityInput.value = String(variation.quantity);
        entry.existingImage = variation.image;
        showEntryPreview(entry);
        syncVariationCard(entry);
    });
}

PRESET_COLORS.forEach(function (name) {
    createColorEntry(name, false);
});

addColorLink.addEventListener("click", function (event) {
    event.preventDefault();
    addColorFieldBtn.hidden = false;
    addCustomColor();
});

addColorFieldBtn.addEventListener("click", addCustomColor);

/* ===== Add New Category ===== */

function resetNewCategoryRow() {
    newCategoryRow.hidden = true;
    newCategoryInput.value = "";
}

addCategoryLink.addEventListener("click", function (event) {
    event.preventDefault();
    newCategoryRow.hidden = false;
    newCategoryInput.focus();
});

function addCategory() {
    const name = newCategoryInput.value.trim();
    if (!name) {
        newCategoryInput.focus();
        return;
    }

    const existing = Array.from(categorySelect.options).find(function (option) {
        return option.value.toLowerCase() === name.toLowerCase();
    });

    if (existing) {
        categorySelect.value = existing.value;
    } else {
        addOption(categorySelect, name, name);
        categorySelect.value = name;
        addOption(categoryFilter, name, name);
    }

    newCategoryInput.value = "";
    newCategoryInput.focus();
}

confirmCategoryBtn.addEventListener("click", addCategory);

newCategoryInput.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
        event.preventDefault();
        addCategory();
    }
});

/* ===== Add / Edit popup ===== */

function setSaveLabel() {
    saveButton.textContent = editingProduct ? "Save Changes" : "Save Product";
}

// Puts the popup back to a blank "Add New Product" form
function resetProductForm() {
    editingProduct = null;
    productForm.reset();
    clearImagePreview();
    resetColors();
    resetNewCategoryRow();
    clearMessage(formMessage);
    productDialogTitle.textContent = "Add New Product";
    setSaveLabel();
}

function showProductTab() {
    try {
        new bootstrap.Tab(document.getElementById("product-tab")).show();
    } catch (error) {
        // Bootstrap's tab script is not available; nothing to switch.
    }
}

function openAddDialog() {
    resetProductForm();
    showProductTab();
    productDialog.showModal();
}

function openEditDialog(product) {
    resetProductForm();
    editingProduct = product;
    productDialogTitle.textContent = "Edit Product";
    setSaveLabel();

    const fields = productForm.elements;
    fields.sku.value = product.product_sku || "";
    fields.productName.value = product.product_name || "";
    fields.description.value = product.product_description || "";
    fields.price.value = product.product_price === null || product.product_price === undefined ? "0" : String(product.product_price);
    fields.lowStock.value = product.lowstock_thereshold === null || product.lowstock_thereshold === undefined ? "0" : String(product.lowstock_thereshold);
    fields.customizable.checked = Boolean(product.customizable);
    fields.status.value = String(product.product_status).toLowerCase() === "inactive" ? "Inactive" : "Active";

    const category = String(product.product_category || "");
    if (category) {
        addOption(categorySelect, category, category);
        categorySelect.value = category;
    }

    if (isWebUrl(product.product_image)) {
        showExistingProductImage(product.product_image);
    }

    applyVariations(getProductVariations(product));

    showProductTab();
    productDialog.showModal();
}

document.getElementById("open-product-dialog").addEventListener("click", openAddDialog);
document.getElementById("close-product-dialog").addEventListener("click", function () {
    productDialog.close();
});
document.getElementById("cancel-product-dialog").addEventListener("click", function () {
    productDialog.close();
});
// Runs whenever the popup closes (Cancel, X, Esc, or after saving)
productDialog.addEventListener("close", resetProductForm);

productImageInput.addEventListener("change", function () {
    const file = productImageInput.files[0];
    if (!file) {
        restoreProductImagePreview();
        return;
    }

    try {
        validateProductImage(file);
    } catch (error) {
        productImageInput.value = "";
        restoreProductImagePreview();
        showMessage(formMessage, error.message, false);
        return;
    }

    clearMessage(formMessage);
    if (imagePreviewUrl) {
        URL.revokeObjectURL(imagePreviewUrl);
    }
    imagePreviewUrl = URL.createObjectURL(file);
    productImagePreview.src = imagePreviewUrl;
    productImagePreview.hidden = false;
    productImageUpload.classList.add("has-image");
    productImageHelp.textContent = file.name;
});

/* ===== Save (add or edit) ===== */

// Every saved image URL of a product: the main image + the variation images
function collectImageUrls(product) {
    const urls = [product.product_image];
    getProductVariations(product).forEach(function (variation) {
        urls.push(variation.image);
    });
    return urls.filter(isWebUrl);
}

async function saveProduct(event) {
    event.preventDefault();
    clearMessage(formMessage);

    const isEdit = editingProduct !== null;
    const formData = new FormData(productForm);

    let variations;
    try {
        variations = collectVariations();
    } catch (error) {
        showMessage(formMessage, error.message, false);
        return;
    }

    const payload = {
        product_sku: String(formData.get("sku")).trim(),
        product_name: String(formData.get("productName")).trim(),
        product_category: String(formData.get("category")),
        product_description: String(formData.get("description") || "").trim(),
        product_price: Number(formData.get("price")),
        lowstock_thereshold: Number(formData.get("lowStock")),
        customizable: formData.get("customizable") === "on",
        product_status: String(formData.get("status")),
        product_variations: variations.map(function (variation) { return variation.color; }).join(", ")
    };
    const imageFile = productImageInput.files[0] || null;
    const uploadedPaths = [];
    let writeAccepted = false;

    saveButton.disabled = true;

    try {
        if (imageFile) {
            saveButton.textContent = "Uploading image...";
            const uploaded = await uploadProductImage(imageFile, "");
            uploadedPaths.push(uploaded.path);
            payload.product_image = uploaded.url;
        } else if (!isEdit) {
            payload.product_image = null;   // when editing, the saved image is left as it is
        }

        const variationRows = [];
        for (const variation of variations) {
            let image = variation.existingImage;
            if (variation.file) {
                saveButton.textContent = "Uploading image...";
                const uploaded = await uploadProductImage(variation.file, "variation-");
                uploadedPaths.push(uploaded.path);
                image = uploaded.url;
            }
            variationRows.push({
                color: variation.color,
                quantity: variation.quantity,
                image: image || null
            });
        }

        saveButton.textContent = "Saving...";
        const url = new URL(PRODUCT_TABLE, SUPABASE_REST_URL);
        if (isEdit) {
            url.searchParams.set("product_id", "eq." + editingProduct.product_id);
        }

        const response = await fetch(url, {
            method: isEdit ? "PATCH" : "POST",
            headers: {
                ...getApiHeaders(),
                "Content-Type": "application/json",
                Accept: "application/json",
                Prefer: "return=representation"
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw await getResponseError(response);
        }

        const savedRows = await response.json();
        if (!Array.isArray(savedRows) || savedRows.length !== 1) {
            if (isEdit) {
                throw new Error("Nothing was updated. Check that the table has an update policy and that the product still exists.");
            }
            writeAccepted = true;   // the row was inserted; it just could not be read back
            throw new Error("Supabase accepted the request but did not return the saved product. Check the table's select policy.");
        }
        writeAccepted = true;

        const savedProduct = savedRows[0];
        const savedFinishedGoods = await syncFinishedGoods(savedProduct.product_id, variationRows);
        savedProduct.finished_goods = savedFinishedGoods;

        const newUrls = collectImageUrls(savedProduct);
        const staleUrls = isEdit
            ? collectImageUrls(editingProduct).filter(function (oldUrl) { return !newUrls.includes(oldUrl); })
            : [];

        if (isEdit) {
            const index = products.findIndex(function (product) {
                return String(product.product_id) === String(editingProduct.product_id);
            });
            if (index >= 0) {
                products[index] = savedProduct;
            } else {
                products.unshift(savedProduct);
            }
        } else {
            products.unshift(savedProduct);
            categoryFilter.value = "all";
        }

        updateCategories();
        renderProducts();
        productDialog.close();
        showMessage(pageMessage, isEdit ? "Product updated successfully." : "Product saved successfully.", true);

        removeStoredImages(staleUrls);   // replaced or removed images; not waited for
    } catch (error) {
        let message = error.message;
        if (!writeAccepted) {
            for (const path of uploadedPaths) {
                try {
                    await removeUploadedProductImage(path);
                } catch (cleanupError) {
                    message += " An uploaded image could not be removed: " + cleanupError.message;
                }
            }
        }
        showMessage(formMessage, message, false);
    } finally {
        saveButton.disabled = false;
        setSaveLabel();
    }
}

productForm.addEventListener("submit", saveProduct);
categoryFilter.addEventListener("change", renderProducts);

/* ===== Delete ===== */

function openDeleteDialog(product) {
    productPendingDelete = product;
    clearMessage(deleteMessage);
    deleteText.textContent = 'Delete "' + (product.product_name || product.product_sku || "this product") +
        '"? The product and its images will be removed permanently. This cannot be undone.';
    confirmDeleteBtn.disabled = false;
    confirmDeleteBtn.textContent = "Delete";
    deleteDialog.showModal();
}

async function deleteProduct() {
    const product = productPendingDelete;
    if (!product) {
        return;
    }

    confirmDeleteBtn.disabled = true;
    confirmDeleteBtn.textContent = "Deleting...";
    clearMessage(deleteMessage);

    try {
        const url = new URL(PRODUCT_TABLE, SUPABASE_REST_URL);
        url.searchParams.set("product_id", "eq." + product.product_id);

        const response = await fetch(url, {
            method: "DELETE",
            headers: {
                ...getApiHeaders(),
                Accept: "application/json",
                Prefer: "return=representation"
            }
        });

        if (!response.ok) {
            throw await getResponseError(response);
        }

        const deletedRows = await response.json();
        if (!Array.isArray(deletedRows) || deletedRows.length !== 1) {
            throw new Error("Nothing was deleted. Check that the table has a delete policy and that the product still exists.");
        }

        products = products.filter(function (item) {
            return String(item.product_id) !== String(product.product_id);
        });
        updateCategories();
        renderProducts();
        deleteDialog.close();
        showMessage(pageMessage, "Product deleted successfully.", true);

        removeStoredImages(collectImageUrls(product));   // not waited for
    } catch (error) {
        showMessage(deleteMessage, error.message, false);
    } finally {
        confirmDeleteBtn.disabled = false;
        confirmDeleteBtn.textContent = "Delete";
    }
}

confirmDeleteBtn.addEventListener("click", deleteProduct);
document.getElementById("cancel-delete").addEventListener("click", function () {
    deleteDialog.close();
});
document.getElementById("close-delete-dialog").addEventListener("click", function () {
    deleteDialog.close();
});
deleteDialog.addEventListener("close", function () {
    productPendingDelete = null;
});

/* ===== View Details ===== */

function createDetailItem(label, value, isFullWidth) {
    const item = document.createElement("div");
    item.className = "detail-item" + (isFullWidth ? " full" : "");

    const labelElement = document.createElement("span");
    labelElement.className = "detail-label";
    labelElement.textContent = label;

    const valueElement = document.createElement("span");
    valueElement.className = "detail-value";
    valueElement.textContent = value;

    item.appendChild(labelElement);
    item.appendChild(valueElement);
    return item;
}

function renderProductDetails(product) {
    viewBody.replaceChildren();

    // Top: image + name, SKU, status
    const top = document.createElement("div");
    top.className = "detail-top";
    top.appendChild(createImageBox(product.product_image));

    const heading = document.createElement("div");
    const name = document.createElement("h6");
    name.className = "detail-name";
    name.textContent = product.product_name || "";
    const sku = document.createElement("small");
    sku.className = "detail-sku";
    sku.textContent = product.product_sku || "";
    const badge = document.createElement("span");
    const status = String(product.product_status || "").toLowerCase();
    badge.className = "badge " + (status === "active" ? "status-in" : "status-inactive");
    badge.textContent = product.product_status || "";
    heading.appendChild(name);
    heading.appendChild(sku);
    heading.appendChild(badge);
    top.appendChild(heading);
    viewBody.appendChild(top);

    // Details grid
    const grid = document.createElement("div");
    grid.className = "detail-grid";
    grid.appendChild(createDetailItem("Category", product.product_category || "-"));
    grid.appendChild(createDetailItem("Price", formatPrice(product.product_price)));
    grid.appendChild(createDetailItem("Low Stock Threshold",
        product.lowstock_thereshold === null || product.lowstock_thereshold === undefined ? "-" : String(product.lowstock_thereshold)));
    grid.appendChild(createDetailItem("Customizable", product.customizable ? "Yes" : "No"));
    grid.appendChild(createDetailItem("Description", product.product_description || "No description", true));
    viewBody.appendChild(grid);

    // Color variations (this is the only place the variation images are shown)
    const title = document.createElement("div");
    title.className = "detail-section-title";
    title.textContent = "Color Variations";
    viewBody.appendChild(title);

    const variations = getProductVariations(product);
    if (variations.length === 0) {
        const empty = document.createElement("p");
        empty.className = "text-muted mb-0";
        empty.textContent = "No color variations.";
        viewBody.appendChild(empty);
        return;
    }

    variations.forEach(function (variation) {
        const card = document.createElement("div");
        card.className = "variation-card";

        const cardName = document.createElement("span");
        cardName.className = "variation-name";
        cardName.textContent = variation.color;

        const quantity = document.createElement("span");
        quantity.className = "variation-qty-text";
        quantity.textContent = "Quantity: " + variation.quantity;

        card.appendChild(createImageBox(variation.image));
        card.appendChild(cardName);
        card.appendChild(quantity);
        viewBody.appendChild(card);
    });
}

function openViewDialog(product) {
    renderProductDetails(product);
    viewBody.scrollTop = 0;
    viewDialog.showModal();
}

document.getElementById("close-view-dialog").addEventListener("click", function () {
    viewDialog.close();
});
document.getElementById("close-view-footer").addEventListener("click", function () {
    viewDialog.close();
});

/* ===== Kebab menu on each table row (View Details / Edit / Delete) ===== */

function closeRowMenu() {
    if (menuButton) {
        menuButton.setAttribute("aria-expanded", "false");
    }
    rowMenu.hidden = true;
    menuProduct = null;
    menuButton = null;
}

function openRowMenu(button, product) {
    closeRowMenu();
    menuProduct = product;
    menuButton = button;
    button.setAttribute("aria-expanded", "true");

    // Show it first so its size can be measured, then place it next to the button
    rowMenu.hidden = false;
    const buttonBox = button.getBoundingClientRect();
    const menuBox = rowMenu.getBoundingClientRect();

    let top = buttonBox.bottom + 4;
    if (top + menuBox.height > window.innerHeight - 8) {
        top = buttonBox.top - menuBox.height - 4;   // not enough room below: open upwards
    }
    let left = buttonBox.right - menuBox.width;
    left = Math.max(8, Math.min(left, window.innerWidth - menuBox.width - 8));

    rowMenu.style.top = Math.max(8, top) + "px";
    rowMenu.style.left = left + "px";
}

productRows.addEventListener("click", function (event) {
    const button = event.target.closest(".row-menu-btn");
    if (!button) {
        return;
    }

    const product = findProduct(button.dataset.productId);
    if (!product) {
        return;
    }

    if (menuButton === button && !rowMenu.hidden) {
        closeRowMenu();
    } else {
        openRowMenu(button, product);
    }
});

rowMenu.addEventListener("click", function (event) {
    const item = event.target.closest("[data-action]");
    if (!item || !menuProduct) {
        return;
    }

    const product = menuProduct;
    const action = item.dataset.action;
    closeRowMenu();

    if (action === "view") {
        openViewDialog(product);
    } else if (action === "edit") {
        openEditDialog(product);
    } else if (action === "delete") {
        openDeleteDialog(product);
    }
});

document.addEventListener("click", function (event) {
    if (rowMenu.hidden) {
        return;
    }
    if (rowMenu.contains(event.target) || event.target.closest(".row-menu-btn")) {
        return;
    }
    closeRowMenu();
});

document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !rowMenu.hidden) {
        const button = menuButton;
        closeRowMenu();
        if (button) {
            button.focus();
        }
    }
});

window.addEventListener("resize", closeRowMenu);
window.addEventListener("scroll", closeRowMenu, true);

loadProducts();