'use strict';

/* =====================================================================
 * API configuration
 * Point these at your backend. Every list shown on the page (staff,
 * positions, regions, provinces, cities, barangays) comes from here.
 * ===================================================================== */
const API_BASE = '/api';

const ENDPOINTS = {
  staff:            ()   => `${API_BASE}/staff`,
  staffById:        (id) => `${API_BASE}/staff/${encodeURIComponent(id)}`,
  positions:        ()   => `${API_BASE}/positions`,
  regions:          ()   => `${API_BASE}/address/regions`,
  provinces:        (regionCode)   => `${API_BASE}/address/regions/${encodeURIComponent(regionCode)}/provinces`,
  citiesByRegion:   (regionCode)   => `${API_BASE}/address/regions/${encodeURIComponent(regionCode)}/cities`,   // for regions without provinces (e.g. NCR)
  citiesByProvince: (provinceCode) => `${API_BASE}/address/provinces/${encodeURIComponent(provinceCode)}/cities`,
  barangays:        (cityCode)     => `${API_BASE}/address/cities/${encodeURIComponent(cityCode)}/barangays`,
};

// Business rule carried over from the original component:
// only one staff member may hold these positions at a time.
const SINGLE_HOLDER_POSITIONS = ['Manager'];

// Badge colours are assigned to positions in the order the API returns them.
const POSITION_PALETTE = ['pos-blue', 'pos-amber', 'pos-teal', 'pos-violet', 'pos-pink', 'pos-rose', 'pos-lime', 'pos-cyan', 'pos-orange'];

/* =====================================================================
 * State
 * ===================================================================== */
const state = {
  staff: [],
  positions: [],
  posFilter: 'All',
  modal: null,        // null | 'add' | 'edit'
  editId: null,
  status: 'Active',
  loading: false,
  loadError: null,
  saving: false,
  addressToken: 0,    // guards against out-of-order address responses
};

/* =====================================================================
 * DOM references
 * ===================================================================== */
const $ = (id) => document.getElementById(id);

const el = {
  filter:      $('positionFilter'),
  addBtn:      $('addStaffBtn'),
  tbody:       $('staffTableBody'),
  modal:       $('staffModal'),
  modalTitle:  $('modalTitle'),
  form:        $('staffForm'),
  saveBtn:     $('saveBtn'),
  formError:   $('formError'),
  id:          $('fieldId'),
  name:        $('fieldName'),
  contact:     $('fieldContact'),
  email:       $('fieldEmail'),
  position:    $('fieldPosition'),
  street:      $('fieldStreet'),
  region:      $('fieldRegion'),
  province:    $('fieldProvince'),
  city:        $('fieldCity'),
  barangay:    $('fieldBarangay'),
  postal:      $('fieldPostal'),
  statusBoxes: document.querySelectorAll('[data-status]'),
};

const COLUMN_COUNT = 9;

/* =====================================================================
 * Helpers
 * ===================================================================== */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function request(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(options.headers || {}) },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && (body.message || body.error)) message = body.message || body.error;
    } catch { /* response had no JSON body */ }
    throw new Error(message);
  }

  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// Accepts either a bare array or a wrapped one ({ data: [...] }).
function unwrapList(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.data)) return payload.data;
  return [];
}

// Normalises lookup items to { code, name }.
function toLookupItems(payload) {
  return unwrapList(payload).map((item) => {
    if (typeof item === 'string') return { code: item, name: item };
    return {
      code: String(item.code ?? item.id ?? item.name ?? ''),
      name: String(item.name ?? item.title ?? item.code ?? ''),
    };
  });
}

function normalizeStaff(s) {
  return {
    id: s.id ?? '',
    name: s.name ?? '',
    position: s.position ?? '',
    contactNumber: s.contactNumber ?? '',
    email: s.email ?? '',
    status: s.status === 'Inactive' ? 'Inactive' : 'Active',
    lastLogin: s.lastLogin ?? null,
    address: {
      street: s.address?.street ?? '',
      region: s.address?.region ?? '',
      province: s.address?.province ?? '',
      city: s.address?.city ?? '',
      barangay: s.address?.barangay ?? '',
      postalCode: s.address?.postalCode ?? '',
    },
  };
}

function formatLastLogin(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }),
    time: d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }),
  };
}

function positionClass(position) {
  const index = state.positions.indexOf(position);
  return index === -1 ? '' : POSITION_PALETTE[index % POSITION_PALETTE.length];
}

/* =====================================================================
 * Data loading
 * ===================================================================== */
async function loadPositions() {
  try {
    state.positions = toLookupItems(await request(ENDPOINTS.positions())).map((p) => p.name);
  } catch (err) {
    console.error('Failed to load positions:', err);
    state.positions = [];
  }
  renderFilterOptions();
}

async function loadStaff() {
  state.loading = true;
  state.loadError = null;
  renderTable();

  try {
    state.staff = unwrapList(await request(ENDPOINTS.staff())).map(normalizeStaff);
  } catch (err) {
    console.error('Failed to load staff:', err);
    state.loadError = err.message;
  } finally {
    state.loading = false;
    renderTable();
  }
}

/* =====================================================================
 * Rendering
 * ===================================================================== */
function renderFilterOptions() {
  const current = state.posFilter;
  el.filter.innerHTML =
    '<option value="All">All Positions</option>' +
    state.positions.map((p) => `<option value="${escapeHtml(p)}">${escapeHtml(p)}</option>`).join('');
  el.filter.value = state.positions.includes(current) ? current : 'All';
  state.posFilter = el.filter.value;
}

function renderStateRow(html) {
  el.tbody.innerHTML = `<tr><td class="state-cell" colspan="${COLUMN_COUNT}">${html}</td></tr>`;
}

function renderAddress(a) {
  const cityLine = [a.barangay ? `Brgy. ${escapeHtml(a.barangay)}` : '', escapeHtml(a.city)].filter(Boolean).join(', ');
  const regionLine = [escapeHtml(a.province), escapeHtml(a.region)].filter(Boolean).join(', ');
  const lastLine = [regionLine, escapeHtml(a.postalCode)].filter(Boolean).join(' · ');
  return `
    <div class="line-main">${escapeHtml(a.street)}</div>
    <div class="line-sub">${cityLine}</div>
    <div class="line-faint">${lastLine}</div>`;
}

function renderLastLogin(iso) {
  const ll = formatLastLogin(iso);
  if (!ll) return '<span class="never">Never</span>';
  return `<div class="line-main">${escapeHtml(ll.date)}</div><div class="line-faint">${escapeHtml(ll.time)}</div>`;
}

function renderRow(s) {
  const isActive = s.status === 'Active';
  return `
    <tr class="data-row${isActive ? '' : ' is-inactive'}">
      <td class="cell-id">${escapeHtml(s.id)}</td>
      <td class="cell-name">${escapeHtml(s.name)}</td>
      <td><span class="badge ${positionClass(s.position)}">${escapeHtml(s.position)}</span></td>
      <td class="cell-muted">${escapeHtml(s.contactNumber)}</td>
      <td class="cell-muted">${escapeHtml(s.email)}</td>
      <td class="cell-address">${renderAddress(s.address)}</td>
      <td class="text-center">
        <span class="status-badge ${isActive ? 'status-active' : 'status-inactive'}">
          <span class="dot"></span>${escapeHtml(s.status)}
        </span>
      </td>
      <td class="cell-nowrap">${renderLastLogin(s.lastLogin)}</td>
      <td>
        <div class="row-actions">
          <button type="button" class="icon-btn edit" data-action="edit" data-id="${escapeHtml(s.id)}" title="Edit" aria-label="Edit ${escapeHtml(s.name)}">
            <svg class="icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
          </button>
          <button type="button" class="icon-btn remove" data-action="remove" data-id="${escapeHtml(s.id)}" title="Remove" aria-label="Remove ${escapeHtml(s.name)}">
            <svg class="icon" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
          </button>
        </div>
      </td>
    </tr>`;
}

function renderTable() {
  if (state.loading) {
    renderStateRow('Loading staff…');
    return;
  }
  if (state.loadError) {
    renderStateRow(
      `<div class="state-error">Couldn’t load staff: ${escapeHtml(state.loadError)}</div>
       <button type="button" class="btn btn-secondary" data-action="retry">Try again</button>`
    );
    return;
  }

  const rows = state.posFilter === 'All'
    ? state.staff
    : state.staff.filter((s) => s.position === state.posFilter);

  if (rows.length === 0) {
    renderStateRow(
      state.staff.length === 0
        ? 'No staff members yet. Use “Add Staff” to create the first one.'
        : 'No staff members hold this position.'
    );
    return;
  }

  el.tbody.innerHTML = rows.map(renderRow).join('');
}

/* =====================================================================
 * Address cascade (Region → Province → City → Barangay)
 * ===================================================================== */
function resetSelect(select, placeholder) {
  select.innerHTML = `<option value="">${escapeHtml(placeholder)}</option>`;
  select.disabled = true;
}

function selectedCode(select) {
  return select.selectedOptions[0]?.dataset.code || '';
}

async function loadOptions(select, url, placeholder, selectedName, token) {
  select.disabled = true;
  select.innerHTML = '<option value="">Loading…</option>';

  let items = [];
  try {
    items = toLookupItems(await request(url));
  } catch (err) {
    console.error(`Failed to load ${url}:`, err);
    if (token !== state.addressToken) return null;
    select.innerHTML = '<option value="">Couldn’t load list</option>';
    return null;
  }

  if (token !== state.addressToken) return null; // a newer selection superseded this one

  select.innerHTML =
    `<option value="">${escapeHtml(placeholder)}</option>` +
    items.map((i) => `<option value="${escapeHtml(i.name)}" data-code="${escapeHtml(i.code)}">${escapeHtml(i.name)}</option>`).join('');
  select.disabled = items.length === 0;
  if (selectedName) select.value = selectedName;
  return items;
}

async function onRegionChange(prefill) {
  const token = ++state.addressToken;
  resetSelect(el.province, 'Select province');
  resetSelect(el.city, 'Select city / municipality');
  resetSelect(el.barangay, 'Select barangay');

  const regionCode = selectedCode(el.region);
  if (!regionCode) return;

  const provinces = await loadOptions(el.province, ENDPOINTS.provinces(regionCode), 'Select province', prefill?.province, token);
  if (provinces === null) return;

  if (provinces.length === 0) {
    // Region has no provinces (e.g. NCR) — load cities directly from the region.
    el.province.innerHTML = '<option value="">Not applicable</option>';
    await loadCities(ENDPOINTS.citiesByRegion(regionCode), prefill, token);
  } else if (prefill?.province && selectedCode(el.province)) {
    await loadCities(ENDPOINTS.citiesByProvince(selectedCode(el.province)), prefill, token);
  }
}

async function onProvinceChange() {
  const token = ++state.addressToken;
  resetSelect(el.city, 'Select city / municipality');
  resetSelect(el.barangay, 'Select barangay');

  const provinceCode = selectedCode(el.province);
  if (!provinceCode) return;
  await loadCities(ENDPOINTS.citiesByProvince(provinceCode), null, token);
}

async function loadCities(url, prefill, token) {
  const cities = await loadOptions(el.city, url, 'Select city / municipality', prefill?.city, token);
  if (cities === null) return;
  if (prefill?.city && selectedCode(el.city)) {
    await loadOptions(el.barangay, ENDPOINTS.barangays(selectedCode(el.city)), 'Select barangay', prefill.barangay, token);
  }
}

async function onCityChange() {
  const token = ++state.addressToken;
  resetSelect(el.barangay, 'Select barangay');

  const cityCode = selectedCode(el.city);
  if (!cityCode) return;
  await loadOptions(el.barangay, ENDPOINTS.barangays(cityCode), 'Select barangay', null, token);
}

async function initAddress(address) {
  const token = ++state.addressToken;
  resetSelect(el.province, 'Select province');
  resetSelect(el.city, 'Select city / municipality');
  resetSelect(el.barangay, 'Select barangay');

  const regions = await loadOptions(el.region, ENDPOINTS.regions(), 'Select region', address.region, token);
  if (regions === null || !address.region || !selectedCode(el.region)) return;
  await onRegionChange(address);
}

/* =====================================================================
 * Modal
 * ===================================================================== */
function setStatus(value) {
  state.status = value;
  el.statusBoxes.forEach((box) => { box.checked = box.dataset.status === value; });
}

function renderPositionOptions(selected) {
  const options = state.positions.map((p) => {
    const taken = SINGLE_HOLDER_POSITIONS.includes(p) &&
      state.staff.some((m) => m.position === p && m.id !== state.editId);
    return `<option value="${escapeHtml(p)}"${taken ? ' disabled' : ''}>${escapeHtml(p)}${taken ? ' (filled)' : ''}</option>`;
  });
  el.position.innerHTML = '<option value="">Select position</option>' + options.join('');
  el.position.value = selected && state.positions.includes(selected) ? selected : '';
}

function showFormError(message) {
  el.formError.textContent = message;
  el.formError.hidden = !message;
}

function openModal(mode, member) {
  state.modal = mode;
  state.editId = mode === 'edit' ? member.id : null;

  const data = member ? normalizeStaff(member) : normalizeStaff({});

  el.modalTitle.textContent = mode === 'add' ? 'Add Staff' : 'Edit Staff';
  el.saveBtn.textContent = mode === 'add' ? 'Add Staff' : 'Update Staff';

  el.id.value = data.id;
  el.id.disabled = mode === 'edit';
  el.name.value = data.name;
  el.contact.value = data.contactNumber;
  el.email.value = data.email;
  el.street.value = data.address.street;
  el.postal.value = data.address.postalCode;

  renderPositionOptions(data.position);
  setStatus(data.status);
  showFormError('');

  el.modal.hidden = false;
  document.body.style.overflow = 'hidden';
  (mode === 'add' ? el.id : el.name).focus();

  initAddress(data.address);
}

function closeModal() {
  state.modal = null;
  state.editId = null;
  state.addressToken++; // cancel any pending address loads
  el.modal.hidden = true;
  document.body.style.overflow = '';
}

function readForm() {
  return {
    id: el.id.value.trim(),
    name: el.name.value.trim(),
    position: el.position.value,
    contactNumber: el.contact.value.trim(),
    email: el.email.value.trim(),
    status: state.status,
    address: {
      street: el.street.value.trim(),
      region: el.region.value,
      province: el.province.value,
      city: el.city.value,
      barangay: el.barangay.value,
      postalCode: el.postal.value.trim(),
    },
  };
}

function validate(data) {
  if (!data.id) return 'Enter a staff ID.';
  if (state.modal === 'add' && state.staff.some((s) => s.id === data.id)) return `Staff ID ${data.id} is already in use.`;
  if (!data.name) return 'Enter the staff member’s name.';
  if (!data.position) return 'Select a position.';
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return 'Enter a valid email address.';
  return '';
}

async function handleSave(event) {
  event.preventDefault();
  if (state.saving) return;

  const data = readForm();
  const error = validate(data);
  if (error) { showFormError(error); return; }

  state.saving = true;
  el.saveBtn.disabled = true;
  showFormError('');

  try {
    if (state.modal === 'add') {
      await request(ENDPOINTS.staff(), { method: 'POST', body: JSON.stringify(data) });
    } else {
      await request(ENDPOINTS.staffById(state.editId), { method: 'PUT', body: JSON.stringify(data) });
    }
    closeModal();
    await loadStaff(); // the database stays the single source of truth
  } catch (err) {
    showFormError(`Couldn’t save: ${err.message}`);
  } finally {
    state.saving = false;
    el.saveBtn.disabled = false;
  }
}

async function handleRemove(id) {
  const member = state.staff.find((s) => s.id === id);
  if (!member) return;
  if (!window.confirm(`Remove ${member.name} (${member.id})? This can’t be undone.`)) return;

  try {
    await request(ENDPOINTS.staffById(id), { method: 'DELETE' });
    await loadStaff();
  } catch (err) {
    window.alert(`Couldn’t remove ${member.name}: ${err.message}`);
  }
}

/* =====================================================================
 * Events
 * ===================================================================== */
el.filter.addEventListener('change', () => {
  state.posFilter = el.filter.value;
  renderTable();
});

el.addBtn.addEventListener('click', () => openModal('add'));

el.tbody.addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;

  const { action, id } = button.dataset;
  if (action === 'edit') {
    const member = state.staff.find((s) => s.id === id);
    if (member) openModal('edit', member);
  } else if (action === 'remove') {
    handleRemove(id);
  } else if (action === 'retry') {
    loadStaff();
  }
});

el.form.addEventListener('submit', handleSave);

el.modal.addEventListener('click', (event) => {
  if (event.target === el.modal || event.target.closest('[data-close]')) closeModal();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.modal) closeModal();
});

// Activate / Deactivate behave as a mutually exclusive pair, like the original.
el.statusBoxes.forEach((box) => {
  box.addEventListener('change', () => setStatus(box.dataset.status));
});

el.region.addEventListener('change', () => onRegionChange(null));
el.province.addEventListener('change', onProvinceChange);
el.city.addEventListener('change', onCityChange);

/* =====================================================================
 * Init
 * ===================================================================== */
(async function init() {
  await loadPositions();
  await loadStaff();
})();