'use strict';

/* CeramiSys chain portal — read-only owner view over the tenant API.
   Authentication: tenant API key (pk_…) kept in localStorage; every call is
   scoped server-side to the key's tenant. Publishing stays on the
   head-office desktop device (see /restaurant/chain-hq in the app). */

const API_BASE = '/api/v1/tenant/v1';
const STORAGE_KEY = 'ceramisys.portal.apiKey';
const RESTAURANT_ENTITY_TYPES = [
  'restaurant_menu_category', 'restaurant_menu_item', 'restaurant_menu_item_branch',
  'restaurant_menu_category_branch', 'restaurant_modifier_group', 'restaurant_modifier',
  'restaurant_item_modifier_map', 'restaurant_modifier_recipe_item', 'restaurant_kitchen_station',
  'restaurant_recipe', 'restaurant_recipe_item', 'restaurant_recipe_size_factor',
  'restaurant_recipe_size_item', 'restaurant_menu_item_size', 'restaurant_menu_item_service_mode',
  'restaurant_menu_branch_price', 'restaurant_menu_item_exclusion', 'restaurant_price_list',
  'restaurant_price_list_item',
];

const state = {
  apiKey: '',
  me: null,
  types: [],
  branches: [],
  currentTab: 'dashboard',
  selectedEntityType: 'restaurant_menu_item',
  refreshTimer: null,
};

function el(id) { return document.getElementById(id); }

function cell(text, className) {
  const td = document.createElement('td');
  td.textContent = text === null || text === undefined || text === '' ? '—' : String(text);
  if (className) td.className = className;
  return td;
}

function badgeCell(text, kind) {
  const td = document.createElement('td');
  const span = document.createElement('span');
  span.className = `badge badge-${kind}`;
  span.textContent = text;
  td.appendChild(span);
  return td;
}

function emptyRow(colspan, text) {
  const tr = document.createElement('tr');
  const td = document.createElement('td');
  td.colSpan = colspan;
  td.className = 'empty';
  td.textContent = text;
  tr.appendChild(td);
  return tr;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString('ar-EG');
}

async function api(path) {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${state.apiKey}`, Accept: 'application/json' },
  });
  let body = null;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) {
    const message = body?.message || body?.error || `HTTP ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return body && typeof body === 'object' && 'data' in body ? body.data : body;
}

function showGlobalError(message) {
  const box = el('global-error');
  box.textContent = message || '';
  box.hidden = !message;
}

function setLoggedIn(loggedIn) {
  el('login-view').hidden = loggedIn;
  el('app-view').hidden = !loggedIn;
  if (state.refreshTimer) { clearInterval(state.refreshTimer); state.refreshTimer = null; }
  if (loggedIn) {
    state.refreshTimer = setInterval(() => { loadCurrentTab().catch(() => {}); }, 60000);
  }
}

async function loadMe() {
  const me = await api('/me');
  state.me = me;
  const tenant = me?.tenant || {};
  el('tenant-sub').textContent = [tenant.name, tenant.code].filter(Boolean).join(' · ') || '—';
  return me;
}

function renderDashboard(summary, types, usage, subscription) {
  const restaurantRows = (summary || []).filter((row) => String(row.entityType || '').startsWith('restaurant_'));
  const totalEntities = (summary || []).reduce((sum, row) => sum + (Number(row.entityCount) || 0), 0);
  const totalEvents = (summary || []).reduce((sum, row) => sum + (Number(row.eventCount) || 0), 0);
  const lastSync = (summary || []).reduce((latest, row) => {
    const at = row.lastEventAt || '';
    return at > latest ? at : latest;
  }, '');

  el('kpi-records').textContent = String(totalEntities);
  el('kpi-events').textContent = String(totalEvents);
  el('kpi-devices').textContent = usage ? `${usage.devicesUsed} / ${usage.devicesLimit}` : '—';
  el('kpi-branches').textContent = usage ? `${usage.branchesUsed} / ${usage.branchesLimit}` : '—';
  el('kpi-last-sync').textContent = formatDate(lastSync || null);
  el('kpi-subscription').textContent = subscription?.subscription?.status
    || (types && types.length ? '—' : 'غير مشترك ظاهريًا');

  const tbody = el('types-table-body');
  tbody.replaceChildren();
  const knownTypes = types && types.length ? types : summary || [];
  const ordered = [...knownTypes].sort((a, b) => {
    const ar = String(a.entityType).startsWith('restaurant_') ? 0 : 1;
    const br = String(b.entityType).startsWith('restaurant_') ? 0 : 1;
    return ar - br || String(a.entityType).localeCompare(String(b.entityType));
  });
  if (!ordered.length) {
    tbody.appendChild(emptyRow(5, 'لا توجد بيانات متزامنة بعد — فعّل مزامنة الفروع من جهاز المقرّ ثم حدّث الصفحة.'));
    return;
  }
  for (const row of ordered) {
    const tr = document.createElement('tr');
    const isRestaurant = String(row.entityType).startsWith('restaurant_');
    const labelText = isRestaurant ? `${row.entityType} · بيانات سلسلة` : row.entityType;
    tr.appendChild(cell(labelText, 'mono'));
    tr.appendChild(cell(row.entityCount ?? row.entity_count));
    tr.appendChild(cell(row.eventCount ?? row.event_count));
    tr.appendChild(cell(row.maxVersion ?? row.max_version));
    tr.appendChild(cell(formatDate(row.lastEventAt || row.last_event_at)));
    tbody.appendChild(tr);
  }
  void restaurantRows;
}

function renderDevices(devices) {
  const tbody = el('devices-table-body');
  tbody.replaceChildren();
  if (!devices?.length) {
    tbody.appendChild(emptyRow(5, 'لا توجد أجهزة مسجلة لهذه المنشأة بعد.'));
    return;
  }
  for (const device of devices) {
    const tr = document.createElement('tr');
    tr.appendChild(cell(device.name || device.id));
    tr.appendChild(cell(device.hardwareId, 'mono'));
    const status = device.status || '';
    tr.appendChild(badgeCell(status || '—', status === 'ACTIVE' ? 'success' : status === 'REVOKED' || status === 'SUSPENDED' ? 'danger' : 'muted'));
    tr.appendChild(cell(formatDate(device.firstActivatedAt)));
    tr.appendChild(cell(formatDate(device.lastSeenAt)));
    tbody.appendChild(tr);
  }
}

function summarizeRecord(record) {
  const row = record?.payload?.row;
  const td = document.createElement('td');
  if (record?.operationType === 'DELETE' || record?.payload?.deleted === true) {
    const span = document.createElement('span');
    span.className = 'badge badge-danger';
    span.textContent = 'محذوف';
    td.appendChild(span);
    return td;
  }
  if (!row || typeof row !== 'object') { td.textContent = '—'; return td; }
  const picks = [
    row.name, row.product_id ? `منتج: ${row.product_id}` : null,
    row.menu_item_id ? `صنف: ${row.menu_item_id}` : null,
    row.unit_price_minor != null ? `سعر: ${(Number(row.unit_price_minor) / 100).toFixed(2)}` : null,
    row.price != null ? `سعر: ${row.price}` : null,
    row.quantity != null ? `كمية: ${row.quantity}` : null,
    row.is_active === 0 || row.is_available === 0 ? 'غير نشط' : null,
  ].filter(Boolean).slice(0, 3);
  if (!picks.length) { td.textContent = '—'; return td; }
  for (const text of picks) {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.textContent = text;
    td.appendChild(chip);
  }
  return td;
}

function syncBranchOptions(branches) {
  const select = el('branch-filter-select');
  const current = select.value;
  select.replaceChildren();
  const all = document.createElement('option');
  all.value = '';
  all.textContent = 'كل الفروع';
  select.appendChild(all);
  for (const branchId of branches) {
    const option = document.createElement('option');
    option.value = branchId;
    option.textContent = branchId;
    select.appendChild(option);
  }
  if (branches.includes(current)) select.value = current;
}

async function loadTypes() {
  try {
    const data = await api('/erp/types');
    state.types = data?.entityTypes || [];
  } catch { state.types = []; }
  const select = el('entity-type-select');
  const present = new Set(state.types.map((t) => t.entityType));
  const options = [...new Set([...RESTAURANT_ENTITY_TYPES, ...present])];
  const current = select.value || state.selectedEntityType;
  select.replaceChildren();
  for (const entityType of options) {
    const option = document.createElement('option');
    option.value = entityType;
    option.textContent = entityType;
    select.appendChild(option);
  }
  select.value = options.includes(current) ? current : 'restaurant_menu_item';
  state.selectedEntityType = select.value;
}

async function loadRecords() {
  const entityType = el('entity-type-select').value || state.selectedEntityType;
  state.selectedEntityType = entityType;
  const branchId = el('branch-filter-select').value || '';
  const q = el('records-search').value.trim();
  const params = new URLSearchParams({ limit: '100', offset: '0', sort: 'entity' });
  if (branchId) params.set('branchId', branchId);
  if (q) params.set('q', q);
  const data = await api(`/erp/${encodeURIComponent(entityType)}?${params.toString()}`);
  const records = data?.records || [];

  const branches = [...new Set(records.map((r) => r.branchId).filter(Boolean))].sort();
  if (branches.length) { state.branches = branches; syncBranchOptions(branches); }

  const tbody = el('records-table-body');
  tbody.replaceChildren();
  if (!records.length) tbody.appendChild(emptyRow(5, 'لا توجد سجلات من هذا النوع بعد — انشر بيانات المنيو من جهاز المقرّ أولًا ثم حدّث.'));
  for (const record of records) {
    const tr = document.createElement('tr');
    tr.className = `clickable${record.operationType === 'DELETE' ? ' row-dim' : ''}`;
    tr.appendChild(cell(record.entityId, 'mono'));
    tr.appendChild(cell(record.branchId, 'mono'));
    tr.appendChild(cell(record.entityVersion));
    tr.appendChild(cell(formatDate(record.createdAt)));
    tr.appendChild(summarizeRecord(record));
    tr.addEventListener('click', () => { loadRecordDetail(entityType, record).catch((e) => showGlobalError(e.message)); });
    tbody.appendChild(tr);
  }
  el('records-count').textContent = records.length ? `عرض ${records.length} سجلًا (أحدث حالة لكل معرف). انقر أي سجل لعرض سجل نسخه.` : '';
  el('record-detail-card').hidden = true;
}

async function loadRecordDetail(entityType, record) {
  const card = el('record-detail-card');
  card.hidden = false;
  el('record-detail-title').textContent = `${entityType} — ${record.entityId}`;
  el('record-detail-meta').textContent = `فرع النشر: ${record.branchId || '—'} · الجهاز: ${record.deviceId || '—'} · النسخة الحالية: ${record.entityVersion ?? '—'}`;
  el('record-payload').textContent = JSON.stringify(record.payload ?? {}, null, 2);
  const data = await api(`/erp/${encodeURIComponent(entityType)}/${encodeURIComponent(record.entityId)}/history?limit=50`);
  const events = data?.events || [];
  const tbody = el('record-history-body');
  tbody.replaceChildren();
  if (!events.length) tbody.appendChild(emptyRow(5, 'لا توجد نسخ سابقة مسجلة.'));
  for (const event of events) {
    const tr = document.createElement('tr');
    tr.appendChild(cell(event.entityVersion));
    tr.appendChild(cell(event.operationType));
    tr.appendChild(cell(event.branchId, 'mono'));
    tr.appendChild(cell(event.deviceId, 'mono'));
    tr.appendChild(cell(formatDate(event.createdAt)));
    tbody.appendChild(tr);
  }
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function loadEvents() {
  const data = await api('/sync/events?limit=500');
  const all = data?.events || [];
  const restaurant = all.filter((e) => String(e.entityType || '').startsWith('restaurant_'));
  const rows = restaurant.slice(-100).reverse();
  const tbody = el('events-table-body');
  tbody.replaceChildren();
  if (!rows.length) tbody.appendChild(emptyRow(6, 'لا توجد أحداث مزامنة لبيانات المطعم بعد.'));
  for (const event of rows) {
    const tr = document.createElement('tr');
    tr.appendChild(cell(formatDate(event.createdAt)));
    tr.appendChild(cell(event.entityType, 'mono'));
    tr.appendChild(cell(event.entityId, 'mono'));
    tr.appendChild(cell(event.branchId, 'mono'));
    tr.appendChild(cell(event.operationType));
    tr.appendChild(cell(event.entityVersion));
    tbody.appendChild(tr);
  }
}

async function loadDashboard() {
  const [summaryRes, , usageRes, subscriptionRes] = await Promise.allSettled([
    api('/sync/summary'),
    loadTypes(),
    api('/usage'),
    api('/subscription'),
  ]);
  const summary = summaryRes.status === 'fulfilled' ? summaryRes.value?.summary || [] : [];
  const usage = usageRes.status === 'fulfilled' ? usageRes.value?.usage || null : null;
  const subscription = subscriptionRes.status === 'fulfilled' ? subscriptionRes.value : null;
  renderDashboard(summary, state.types, usage, subscription);
}

async function loadDevices() {
  const data = await api('/devices');
  renderDevices(data?.devices || []);
}

async function loadCurrentTab() {
  showGlobalError('');
  try {
    if (state.currentTab === 'dashboard') await loadDashboard();
    else if (state.currentTab === 'data') { await loadTypes(); await loadRecords(); }
    else if (state.currentTab === 'devices') await loadDevices();
    else if (state.currentTab === 'events') await loadEvents();
  } catch (error) {
    showGlobalError(error.message || 'حدث خطأ أثناء التحميل');
    throw error;
  }
}

async function enterApp() {
  await loadMe();
  setLoggedIn(true);
  syncBranchOptions([]);
  await loadTypes();
  await loadCurrentTab();
}

function wireEvents() {
  el('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const key = el('api-key-input').value.trim();
    el('login-error').hidden = true;
    const button = el('login-btn');
    button.disabled = true;
    state.apiKey = key;
    try {
      await enterApp();
      localStorage.setItem(STORAGE_KEY, key);
    } catch (error) {
      state.apiKey = '';
      const box = el('login-error');
      box.textContent = error.status === 401
        ? 'المفتاح غير صالح أو منتهٍ. تحقق من المفتاح المُنشأ من لوحة المنصة.'
        : (error.message || 'تعذر الاتصال بالخادم المركزي');
      box.hidden = false;
      setLoggedIn(false);
    } finally {
      button.disabled = false;
    }
  });

  el('logout-btn').addEventListener('click', () => {
    state.apiKey = '';
    state.me = null;
    localStorage.removeItem(STORAGE_KEY);
    el('api-key-input').value = '';
    setLoggedIn(false);
  });

  el('refresh-btn').addEventListener('click', () => { loadCurrentTab().catch(() => {}); });

  el('tabs').addEventListener('click', (event) => {
    const button = event.target.closest('[data-tab]');
    if (!button) return;
    state.currentTab = button.dataset.tab;
    for (const tab of el('tabs').querySelectorAll('.tab')) {
      tab.classList.toggle('active', tab === button);
    }
    for (const panel of document.querySelectorAll('.tab-panel')) {
      panel.hidden = panel.id !== `tab-${state.currentTab}`;
    }
    loadCurrentTab().catch(() => {});
  });

  el('entity-type-select').addEventListener('change', () => { loadRecords().catch((e) => showGlobalError(e.message)); });
  el('branch-filter-select').addEventListener('change', () => { loadRecords().catch((e) => showGlobalError(e.message)); });
  el('records-load-btn').addEventListener('click', () => { loadRecords().catch((e) => showGlobalError(e.message)); });
  el('records-search').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); loadRecords().catch((e) => showGlobalError(e.message)); }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  wireEvents();
  const saved = localStorage.getItem(STORAGE_KEY) || '';
  if (saved) {
    state.apiKey = saved;
    el('api-key-input').value = saved;
    enterApp().catch(() => {
      localStorage.removeItem(STORAGE_KEY);
      state.apiKey = '';
      setLoggedIn(false);
    });
  }
});
