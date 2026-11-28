"use strict";

const SUPABASE_URL = "https://gvxhztjsotpneidmicze.supabase.co";
const SUPABASE_REST_URL = SUPABASE_URL + "/rest/v1/";
const SUPABASE_STORAGE_URL = SUPABASE_URL + "/storage/v1";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_aQAzfvCKEUWsGko72FSRSQ_83lQ4fIA";
const PRODUCT_TABLE = "product_management";
const PRODUCT_IMAGE_BUCKET = "product-images";
const MAX_PRODUCT_IMAGE_SIZE = 5 * 1024 * 1024;
const PRODUCT_IMAGE_EXTENSIONS = new Map([
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
    ["image/webp", "webp"],
    ["image/gif", "gif"]
]);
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
    "product_image"
];

const productDialog = document.getElementById("productdetails");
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
const colorBox = document.getElementById("color-box");
const colorList = document.getElementById("color-list");
const addColorFieldBtn = document.getElementById("add-color-field");
let products = [];
let imagePreviewUrl = null;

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

function getStorageObjectUrl(path, isPublic) {
    const encodedPath = path.split("/").map(encodeURIComponent).join("/");
    const visibility = isPublic ? "public/" : "";
    return SUPABASE_STORAGE_URL + "/object/" + visibility +
        encodeURIComponent(PRODUCT_IMAGE_BUCKET) + "/" + encodedPath;
}

async function uploadProductImage(file) {
    validateProductImage(file);

    const extension = PRODUCT_IMAGE_EXTENSIONS.get(file.type);
    const randomId = window.crypto && typeof window.crypto.randomUUID === "function"
        ? window.crypto.randomUUID()
        : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
    const path = "products/" + randomId + "." + extension;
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

function addCell(row, value, className) {
    const cell = document.createElement("td");
    if (className) {
        cell.className = className;
    }
    cell.textContent = value === null || value === undefined ? "" : String(value);
    row.appendChild(cell);
    return cell;
}

function addImageCell(row, imageUrl) {
    const cell = document.createElement("td");
    const container = document.createElement("div");
    container.className = "product-img";

    if (typeof imageUrl === "string" && imageUrl.trim()) {
        try {
            const url = new URL(imageUrl);
            if (url.protocol === "https:" || url.protocol === "http:") {
                const image = document.createElement("img");
                image.src = url.href;
                image.alt = "Product";
                image.loading = "lazy";
                container.appendChild(image);
            }
        } catch (error) {
            // Invalid or non-web URLs are shown as the empty-image placeholder.
        }
    }

    if (!container.firstChild) {
        const icon = document.createElement("i");
        icon.className = "bi bi-image";
        container.appendChild(icon);
    }

    cell.appendChild(container);
    row.appendChild(cell);
}

function formatPrice(value) {
    const price = Number(value);
    return Number.isFinite(price)
        ? new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" }).format(price)
        : String(value || "");
}

function renderProducts() {
    const visibleProducts = products.filter(function (product) {
        return categoryFilter.value === "all" ||
            String(product.product_category) === categoryFilter.value;
    });

    productRows.replaceChildren();
    if (visibleProducts.length === 0) {
        const row = document.createElement("tr");
        const cell = addCell(row, products.length ? "No products in this category." : "No products yet.");
        cell.colSpan = 9;
        cell.className = "text-center text-muted";
        productRows.appendChild(row);
        return;
    }

    visibleProducts.forEach(function (product) {
        const row = document.createElement("tr");
        addCell(row, product.product_sku, "sku");
        addImageCell(row, product.product_image);
        const nameCell = addCell(row, product.product_name, "product-name");
        if (product.product_description) {
            const description = document.createElement("small");
            description.className = "product-description";
            description.textContent = product.product_description;
            nameCell.appendChild(description);
        }
        addCell(row, product.product_category);
        addCell(row, product.product_variations || "-", "variation");
        addCell(row, product.customizable ? "Yes" : "No");
        addCell(row, formatPrice(product.product_price), "price");
        addCell(row, product.lowstock_thereshold, "threshold");

        const statusCell = addCell(row, "");
        const status = String(product.product_status || "").toLowerCase();
        const badge = document.createElement("span");
        badge.className = "badge " + (status === "active" ? "status-in" : "status-inactive");
        badge.textContent = product.product_status || "";
        statusCell.appendChild(badge);
        productRows.appendChild(row);
    });
}

async function loadProducts() {
    productRows.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Loading products...</td></tr>';
    try {
        products = await requestProducts();
        updateCategories();
        renderProducts();
        clearMessage(pageMessage);
    } catch (error) {
        productRows.innerHTML = '<tr><td colspan="9" class="text-center text-muted">Products could not be loaded.</td></tr>';
        showMessage(pageMessage, error.message, false);
    }
}

async function saveProduct(event) {
    event.preventDefault();
    clearMessage(formMessage);

    const formData = new FormData(productForm);
    const selectedColors = getColorVariations();
    const payload = {
        product_sku: String(formData.get("sku")).trim(),
        product_name: String(formData.get("productName")).trim(),
        product_category: String(formData.get("category")),
        product_description: String(formData.get("description") || "").trim(),
        product_price: Number(formData.get("price")),
        lowstock_thereshold: Number(formData.get("lowStock")),
        customizable: formData.get("customizable") === "on",
        product_status: String(formData.get("status")),
        product_variations: selectedColors.join(", "),
        product_image: null
    };
    const imageFile = productImageInput.files[0] || null;
    let uploadedImage = null;
    let insertRejected = false;

    saveButton.disabled = true;

    try {
        if (imageFile) {
            saveButton.textContent = "Uploading image...";
            uploadedImage = await uploadProductImage(imageFile);
            payload.product_image = uploadedImage.url;
        }

        saveButton.textContent = "Saving...";
        const response = await fetch(new URL(PRODUCT_TABLE, SUPABASE_REST_URL), {
            method: "POST",
            headers: {
                ...getApiHeaders(),
                "Content-Type": "application/json",
                Accept: "application/json",
                Prefer: "return=representation"
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            insertRejected = true;
            throw await getResponseError(response);
        }

        const insertedRows = await response.json();
        if (!Array.isArray(insertedRows) || insertedRows.length !== 1) {
            throw new Error("Supabase accepted the request but did not return the saved product. Check the table's select policy.");
        }

        products.unshift(insertedRows[0]);
        updateCategories();
        categoryFilter.value = "all";
        renderProducts();
        productForm.reset();
        clearImagePreview();
        clearMessage(formMessage);
        productDialog.close();
        showMessage(pageMessage, "Product saved successfully.", true);
    } catch (error) {
        let message = error.message;
        if (insertRejected && uploadedImage) {
            try {
                await removeUploadedProductImage(uploadedImage.path);
            } catch (cleanupError) {
                message += " The uploaded image could not be removed: " + cleanupError.message;
            }
        }
        showMessage(formMessage, message, false);
    } finally {
        saveButton.disabled = false;
        saveButton.textContent = "Save Product";
    }
}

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

/* ===== Add New Color ===== */

function createColorItem() {
    const item = document.createElement("div");
    item.className = "color-item";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "form-check-input color-check";
    checkbox.checked = false;
    checkbox.setAttribute("aria-label", "Use this color");

    const input = document.createElement("input");
    input.type = "text";
    input.className = "color-input";
    input.placeholder = "Color";
    input.maxLength = 30;
    input.autocomplete = "off";
    input.setAttribute("aria-label", "Color name");

    input.addEventListener("keydown", function (event) {
        if (event.key === "Enter") {
            event.preventDefault();
            addColorField();
        }
    });

    item.appendChild(checkbox);
    item.appendChild(input);
    return item;
}

function addColorField() {
    const lastInput = colorList.querySelector(".color-item:last-child .color-input");
    if (lastInput && !lastInput.value.trim()) {
        lastInput.focus();
        return;
    }

    const item = createColorItem();
    colorList.appendChild(item);
    item.querySelector(".color-input").focus();
}

function resetColorBox() {
    colorList.replaceChildren();
    colorBox.hidden = true;
}

function getColorVariations() {
    return Array.from(colorList.querySelectorAll(".color-item"))
        .filter(function (item) { return item.querySelector(".color-check").checked; })
        .map(function (item) { return item.querySelector(".color-input").value.trim(); })
        .filter(function (name) { return name !== ""; });
}

addColorLink.addEventListener("click", function (event) {
    event.preventDefault();
    colorBox.hidden = false;
    addColorField();
});

addColorFieldBtn.addEventListener("click", addColorField);

/* ===== Popup open / close ===== */

document.getElementById("open-product-dialog").addEventListener("click", function () {
    clearMessage(formMessage);
    productDialog.showModal();
});
document.getElementById("close-product-dialog").addEventListener("click", function () {
    productDialog.close();
});
document.getElementById("cancel-product-dialog").addEventListener("click", function () {
    productDialog.close();
});
productDialog.addEventListener("close", function () {
    resetNewCategoryRow();
    resetColorBox();
});

productImageInput.addEventListener("change", function () {
    const file = productImageInput.files[0];
    if (!file) {
        clearImagePreview();
        return;
    }

    try {
        validateProductImage(file);
    } catch (error) {
        productImageInput.value = "";
        clearImagePreview();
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
categoryFilter.addEventListener("change", renderProducts);
productForm.addEventListener("submit", saveProduct);

loadProducts();