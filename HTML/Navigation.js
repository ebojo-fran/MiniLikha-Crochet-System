/* ============================================================
   NAVIGATION (header + sidebar)

   A page only needs: <body data-page="...">, <div id="main">,
   navigation.css and this file. The header and sidebar are
   built here, so they are written in ONE place only.
   ============================================================ */

// Folder of this file, e.g. file:///.../MiniLikha System/navigation/
const navBase = document.currentScript.src.replace(/[^\/]*$/, "");

// The sidebar pages. Edit the links here, once. Each link starts from the
// project folder: one folder per page, named after the page.
const navPages = [
    { id: "dashboard",           name: "Dashboard",           icon: "bi-grid",       link: "dashboard/dashboard.html" },
    { id: "product-management",  name: "Product Management",  icon: "bi-tag",        link: "HTML/ProductManagement.html" },
    { id: "inventory",           name: "Inventory",           icon: "bi-box-seam",   link: "inventory/inventory.html" },
    { id: "customer-management", name: "Customer Management", icon: "bi-people",     link: "customer-management/customer-management.html" },
    { id: "transactions",        name: "Transactions",        icon: "bi-clipboard",  link: "transactions/transactions.html" },
    { id: "supplier-management", name: "Supplier Management", icon: "bi-truck",      link: "supplier-management/supplier-management.html" },
    { id: "report",              name: "Report",              icon: "bi-bar-chart",  link: "report/report.html" },
    { id: "staff-management",    name: "Staff Management",    icon: "bi-person",     link: "staff-management/staff-management.html" },
    { id: "settings",            name: "Settings",            icon: "bi-gear",       link: "settings/settings.html" }
];

const logoutLink = "#";     // change to your login page, e.g. "login/login.html"


/* ===== Build the header and sidebar ===== */
let sidebarLinks = "";

navPages.forEach(function (page) {
    sidebarLinks +=
        '<a href="' + navBase + '../' + page.link + '" data-page="' + page.id + '" data-label="' + page.name + '">' +
            '<i class="bi ' + page.icon + '"></i><span>' + page.name + '</span>' +
        '</a>';
});

const navHTML =
    '<header class="topbar">' +
        '<button type="button" class="logo-btn" onclick="toggleNav()" aria-label="Expand or minimize the sidebar">' +
            '<img src="' + navBase + 'logo.png" alt="MiniLikha">' +
        '</button>' +

        '<div class="topbar-right">' +
            '<div class="low-stock" id="lowStock">' +
                '<button type="button" class="low-stock-btn" id="lowStockBtn" onclick="toggleLowStock()" aria-expanded="false">' +
                    '<span class="low-stock-dot"></span>' +
                    '<i class="bi bi-exclamation-triangle"></i>' +
                    '<span id="lowStockText">Low Stock: 0 items</span>' +
                    '<i class="bi bi-chevron-down low-stock-chevron"></i>' +
                '</button>' +

                '<div class="low-stock-panel" id="lowStockPanel" hidden>' +
                    '<h6 class="low-stock-title">Low Stock Alerts</h6>' +
                    '<div class="low-stock-filter">' +
                        '<button type="button" class="filter-chip active" data-filter="all">All</button>' +
                        '<button type="button" class="filter-chip" data-filter="product">Products</button>' +
                        '<button type="button" class="filter-chip" data-filter="material">Materials</button>' +
                    '</div>' +
                    '<div class="low-stock-list" id="lowStockList"></div>' +
                '</div>' +
            '</div>' +

            '<div class="profile-icon" id="profileIcon" title="Profile">U</div>' +
        '</div>' +
    '</header>' +

    '<div id="mySidenav" class="sidenav">' +
        sidebarLinks +
        '<div class="sidenav-bottom">' +
            '<a href="' + logoutLink + '" data-label="Logout">' +
                '<i class="bi bi-box-arrow-right"></i><span>Logout</span>' +
            '</a>' +
        '</div>' +
    '</div>';

document.body.insertAdjacentHTML("afterbegin", navHTML);


/* ===== Sidebar: minimized <-> expanded (only the logo toggles it) ===== */
function toggleNav() {
    document.body.classList.toggle("nav-expanded");
    try {
        localStorage.setItem("navExpanded", document.body.classList.contains("nav-expanded"));
    } catch (e) {}
}

// Keep the same sidebar size when moving to another page
try {
    if (localStorage.getItem("navExpanded") === "true") {
        document.body.classList.add("nav-expanded");
    }
} catch (e) {}


/* ===== Highlight the current page in the sidebar ===== */
const currentPage = document.body.dataset.page;

document.querySelectorAll(".sidenav a[data-page]").forEach(function (link) {
    if (link.dataset.page === currentPage) {
        link.classList.add("active");
    }
});


/* ===== Profile icon: initials from the email used at login ===== */
// The login page should save the email like this:
//     localStorage.setItem("userEmail", email);
function getInitials(email) {
    const name  = email.split("@")[0];
    const parts = name.split(/[._\-+\d]+/).filter(Boolean);   // maria.santos -> maria, santos

    if (parts.length === 0) return "U";

    const first = parts[0][0];
    const last  = parts.length > 1 ? parts[parts.length - 1][0] : "";
    return (first + last).toUpperCase();
}

let userEmail = "user@gmail.com";
try { userEmail = localStorage.getItem("userEmail") || userEmail; } catch (e) {}

document.getElementById("profileIcon").textContent = getInitials(userEmail);


/* ===== Low Stock notification ===== */
const lowStock      = document.getElementById("lowStock");
const lowStockBtn   = document.getElementById("lowStockBtn");
const lowStockPanel = document.getElementById("lowStockPanel");
const lowStockList  = document.getElementById("lowStockList");

// No alerts yet. Later, fill this from the database. Each alert looks like:
//     { name: "Green Dino Long Neck", type: "product", remaining: 0 }
// type is "product" or "material"
const lowStockAlerts = [];

// Dashboard and Settings only show the logo and the profile icon
if (currentPage === "dashboard" || currentPage === "settings") {
    lowStock.hidden = true;
}

function showAlerts(filter) {
    const shown = lowStockAlerts.filter(function (item) {
        return filter === "all" || item.type === filter;
    });

    lowStockList.innerHTML = "";

    if (shown.length === 0) {
        lowStockList.innerHTML = "<p class='low-stock-empty'>No low stock alerts.</p>";
        return;
    }

    shown.forEach(function (item) {
        const card = document.createElement("div");
        card.className = "alert-item";
        card.innerHTML = "<strong></strong><small></small>";
        card.querySelector("strong").textContent = item.name;
        card.querySelector("small").textContent  = "Remaining : " + item.remaining;
        lowStockList.appendChild(card);
    });
}

function toggleLowStock() {
    const open = lowStockPanel.hidden;      // hidden now -> it will open
    lowStockPanel.hidden = !open;
    lowStockBtn.classList.toggle("open", open);
    lowStockBtn.setAttribute("aria-expanded", open);
}

function closeLowStock() {
    lowStockPanel.hidden = true;
    lowStockBtn.classList.remove("open");
    lowStockBtn.setAttribute("aria-expanded", "false");
}

// Filter buttons
document.querySelectorAll(".filter-chip").forEach(function (chip) {
    chip.addEventListener("click", function () {
        document.querySelectorAll(".filter-chip").forEach(function (c) { c.classList.remove("active"); });
        chip.classList.add("active");
        showAlerts(chip.dataset.filter);
    });
});

// Close the panel when clicking outside it or pressing Escape
document.addEventListener("click", function (e) {
    if (!lowStock.contains(e.target)) closeLowStock();
});
document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeLowStock();
});

document.getElementById("lowStockText").textContent = "Low Stock: " + lowStockAlerts.length + " items";
showAlerts("all");