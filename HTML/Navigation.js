const navScriptUrl = document.currentScript.src;
const navBase = new URL(".", navScriptUrl);
let navigationPromise = null;
let lowStockAlerts = [];
let navigationEventsBound = false;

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

function showAlerts(filter) {
    const list = document.getElementById("lowStockList");
    if (!list) return;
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
        const remaining = document.createElement("small");
        remaining.textContent = "Remaining : " + item.remaining;
        card.append(name, remaining);
        list.appendChild(card);
    });
}

function closeLowStock() {
    const panel = document.getElementById("lowStockPanel");
    const button = document.getElementById("lowStockBtn");
    if (!panel || !button) return;
    panel.hidden = true;
    button.classList.remove("open");
    button.setAttribute("aria-expanded", "false");
}

function bindNavigation() {
    const currentPage = document.body.dataset.page;
    const sidebar = document.getElementById("mySidenav");
    if (!sidebar) return;

    sidebar.querySelectorAll("a[data-page]").forEach((link) => {
        const active = link.dataset.page === currentPage;
        link.classList.toggle("active", active);
        if (active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    });

    if (navigationEventsBound) return;
    navigationEventsBound = true;

    try {
        if (localStorage.getItem("navExpanded") === "true") {
            document.body.classList.add("nav-expanded");
        }
    } catch (error) {
        // Navigation still works when storage is unavailable.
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
    const lowStockText = document.getElementById("lowStockText");
    if (currentPage === "dashboard" || currentPage === "settings") {
        if (lowStock) lowStock.hidden = true;
    }
    if (lowStockText) lowStockText.textContent = "Low Stock: " + lowStockAlerts.length + " items";

    document.querySelectorAll(".filter-chip").forEach((chip) => {
        chip.addEventListener("click", () => {
            document.querySelectorAll(".filter-chip").forEach((item) => item.classList.remove("active"));
            chip.classList.add("active");
            showAlerts(chip.dataset.filter);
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
    document.body.classList.toggle("nav-expanded");
    try {
        localStorage.setItem("navExpanded", String(document.body.classList.contains("nav-expanded")));
    } catch (error) {
        // The sidebar toggle remains available without persistent storage.
    }
};

window.toggleLowStock = function () {
    const panel = document.getElementById("lowStockPanel");
    const button = document.getElementById("lowStockBtn");
    if (!panel || !button) return;
    const open = panel.hidden;
    panel.hidden = !open;
    button.classList.toggle("open", open);
    button.setAttribute("aria-expanded", String(open));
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