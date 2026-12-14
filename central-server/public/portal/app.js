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
  records: [],
  recordsEntityType: '',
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

function escapeCsv(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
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

function setTableLoading(bodyId, colspan) {
  const tbody = el(bodyId);
  if (!tbody) return;
  tbody.replaceChildren();
  const tr = document.createElement('tr');
  tr.className = 'loading-row';
  tr.setAttribute('aria-label', 'جارٍ تحميل البيانات');
  const td = document.createElement('td');
  td.colSpan = colspan;
  td.textContent = 'جارٍ تحميل البيانات';
  tr.appendChild(td);
  tbody.appendChild(tr);
}

function setTableMessage(bodyId, colspan, message, isError) {
  const tbody = el(bodyId);
  if (!tbody) return;
  tbody.replaceChildren();
  const tr = document.createElement('tr');
  const td = document.createElement('td');
  td.colSpan = colspan;
  td.className = isError ? 'error-state' : 'empty';
  td.textContent = message;
  tr.appendChild(td);
  tbody.appendChild(tr);
}

function setPanelLoading(panelId, loading) {
  const panel = el(panelId);
  if (panel) panel.setAttribute('aria-busy', loading ? 'true' : 'false');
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
  const keyName = me?.apiKey?.name;
  el('status-key').textContent = keyName ? `نشط · ${keyName}` : 'نشط';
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
  el('kpi-devices').textContent = usage ? `${usage.devicesUsed} من ${usage.devicesLimit}` : '—';
  el('kpi-branches').textContent = usage ? `${usage.branchesUsed} من ${usage.branchesLimit}` : '—';
  el('kpi-last-sync').textContent = formatDate(lastSync || null);
  el('kpi-subscription').textContent = subscription?.subscription?.status
    || (types && types.length ? 'غير متاح' : 'لا توجد اشتراك متاح');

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
  const operationType = el('operation-filter-select')?.value || '';
  const updatedAfter = el('records-from-date')?.value || '';
  const updatedBefore = el('records-to-date')?.value || '';
  const q = el('records-search').value.trim();
  const params = new URLSearchParams({ limit: '100', offset: '0', sort: 'entity' });
  if (branchId) params.set('branchId', branchId);
  if (q) params.set('q', q);
  if (operationType) params.set('operationType', operationType);
  if (updatedAfter) params.set('updatedAfter', `${updatedAfter}T00:00:00.000Z`);
  if (updatedBefore) params.set('updatedBefore', `${updatedBefore}T23:59:59.999Z`);
  setTableLoading('records-table-body', 5);
  el('records-count').textContent = 'جارٍ تحميل السجلات…';
  el('export-records-btn').disabled = true;
  el('record-detail-card').hidden = true;
  try {
    const data = await api(`/erp/${encodeURIComponent(entityType)}?${params.toString()}`);
    const records = data?.records || [];
    state.records = records;
    state.recordsEntityType = entityType;

    const branches = [...new Set(records.map((r) => r.branchId).filter(Boolean))].sort();
    if (branches.length) { state.branches = branches; syncBranchOptions(branches); }

    const tbody = el('records-table-body');
    tbody.replaceChildren();
    if (!records.length) tbody.appendChild(emptyRow(5, 'لا توجد سجلات من هذا النوع بعد — انشر بيانات المنيو من جهاز المقرّ أولًا ثم حدّث.'));
    for (const record of records) {
      const tr = document.createElement('tr');
      tr.className = `clickable${record.operationType === 'DELETE' ? ' row-dim' : ''}`;
      tr.tabIndex = 0;
      tr.setAttribute('role', 'button');
      tr.setAttribute('aria-label', `عرض تفاصيل السجل ${record.entityId || ''}`);
      tr.appendChild(cell(record.entityId, 'mono'));
      tr.appendChild(cell(record.branchId, 'mono'));
      tr.appendChild(cell(record.entityVersion));
      tr.appendChild(cell(formatDate(record.createdAt)));
      tr.appendChild(summarizeRecord(record));
      tr.addEventListener('click', () => { loadRecordDetail(entityType, record).catch((e) => showGlobalError(e.message)); });
      tr.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          loadRecordDetail(entityType, record).catch((e) => showGlobalError(e.message));
        }
      });
      tbody.appendChild(tr);
    }
    el('records-count').textContent = records.length ? `عرض ${records.length} سجلًا (أحدث حالة لكل معرف). انقر أي سجل لعرض سجل نسخه.` : '';
    el('export-records-btn').disabled = !records.length;
  } catch (error) {
    state.records = [];
    setTableMessage('records-table-body', 5, 'تعذر تحميل السجلات. تحقق من الاتصال ثم أعد المحاولة.', true);
    el('records-count').textContent = '';
    el('export-records-btn').disabled = true;
    throw error;
  }
}

async function loadRecordDetail(entityType, record) {
  const card = el('record-detail-card');
  card.hidden = false;
  el('record-detail-title').textContent = `${entityType} — ${record.entityId}`;
  el('record-detail-meta').textContent = `فرع النشر: ${record.branchId || '—'} · الجهاز: ${record.deviceId || '—'} · النسخة الحالية: ${record.entityVersion ?? '—'}`;
  el('record-payload').textContent = JSON.stringify(record.payload ?? {}, null, 2);
  const tbody = el('record-history-body');
  setTableLoading('record-history-body', 5);
  try {
    const data = await api(`/erp/${encodeURIComponent(entityType)}/${encodeURIComponent(record.entityId)}/history?limit=50`);
    const events = data?.events || [];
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
  } catch (error) {
    setTableMessage('record-history-body', 5, 'تعذر تحميل سجل النسخ لهذا السجل.', true);
    throw error;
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
  renderDashboardActivity(summary);
  el('status-sync').textContent = summary.length ? 'متصل ومزامَن' : 'بانتظار بيانات';
  el('status-sync').className = summary.length ? 'status-live' : '';
  el('status-server').textContent = summaryRes.status === 'fulfilled' ? 'متصل' : 'تعذر الوصول';
  el('status-server').className = summaryRes.status === 'fulfilled' ? 'status-live' : 'status-error';
  const updated = el('dashboard-updated');
  if (updated) updated.textContent = `آخر تحديث ${formatDate(new Date())}`;
}

async function loadDevices() {
  const data = await api('/devices');
  renderDevices(data?.devices || []);
}

function renderDashboardActivity(summary) {
  const host = el('dashboard-activity');
  host.replaceChildren();
  const rows = [...(summary || [])].sort((a, b) =>
    String(b.lastEventAt || b.last_event_at || '').localeCompare(String(a.lastEventAt || a.last_event_at || ''))
  ).slice(0, 5);
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = 'لا توجد نشاطات مزامنة بعد.';
    host.appendChild(empty);
    return;
  }
  for (const row of rows) {
    const item = document.createElement('div');
    item.className = 'activity-item';
    const dot = document.createElement('span');
    dot.className = 'activity-dot';
    const copy = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = row.entityType || 'بيانات مزامنة';
    const detail = document.createElement('span');
    detail.textContent = `${row.eventCount ?? row.event_count ?? 0} حدثًا · ${row.entityCount ?? row.entity_count ?? 0} سجلًا`;
    copy.append(title, detail);
    const time = document.createElement('span');
    time.textContent = formatDate(row.lastEventAt || row.last_event_at);
    item.append(dot, copy, time);
    host.appendChild(item);
  }
}

async function loadAccount() {
  el('subscription-details').setAttribute('aria-busy', 'true');
  el('entitlements-list').setAttribute('aria-busy', 'true');
  setTableLoading('licenses-table-body', 5);
  const [subscriptionRes, licensesRes, entitlementsRes] = await Promise.allSettled([
    api('/subscription'),
    api('/licenses'),
    api('/entitlements'),
  ]);

  const subscription = subscriptionRes.status === 'fulfilled' ? subscriptionRes.value : null;
  const plan = subscription?.plan || null;
  const current = subscription?.subscription || null;
  const details = el('subscription-details');
  details.replaceChildren();
  const entries = [
    ['الخطة', subscriptionRes.status === 'fulfilled' ? (plan?.name || plan?.code || '—') : 'تعذر التحميل'],
    ['الحالة', subscriptionRes.status === 'fulfilled' ? (current?.status || 'غير مشترك') : 'تعذر التحميل'],
    ['دورة الفوترة', subscriptionRes.status === 'fulfilled' ? (plan?.billingCycle || '—') : 'تعذر التحميل'],
    ['تاريخ الانتهاء', subscriptionRes.status === 'fulfilled' ? formatDate(current?.currentPeriodEnd) : 'تعذر التحميل'],
  ];
  for (const [label, value] of entries) {
    const item = document.createElement('div');
    item.className = 'detail-item';
    const span = document.createElement('span');
    span.textContent = label;
    const strong = document.createElement('strong');
    strong.textContent = value;
    item.append(span, strong);
    details.appendChild(item);
  }

  const entitlements = entitlementsRes.status === 'fulfilled' ? entitlementsRes.value : null;
  const entitlementsHost = el('entitlements-list');
  entitlementsHost.replaceChildren();
  const tags = [
    ...(entitlements?.modules || []).map((value) => `موديل: ${value}`),
    ...(entitlements?.features || []).map((value) => `ميزة: ${value}`),
  ];
  if (!tags.length) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = entitlementsRes.status === 'fulfilled'
      ? 'لا توجد مميزات مفعلة'
      : 'تعذر تحميل المميزات والصلاحيات.';
    entitlementsHost.appendChild(empty);
  } else {
    for (const tagText of tags) {
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = tagText;
      entitlementsHost.appendChild(tag);
    }
  }

  const licenses = licensesRes.status === 'fulfilled'
    ? (licensesRes.value?.licenses || [])
    : [];
  const tbody = el('licenses-table-body');
  tbody.replaceChildren();
  if (!licenses.length) {
    tbody.appendChild(emptyRow(
      5,
      licensesRes.status === 'fulfilled'
        ? 'لا توجد رخص صادرة لهذه المنشأة.'
        : 'تعذر تحميل الرخص الصادرة.'
    ));
  } else {
    for (const license of licenses) {
      const modules = Array.isArray(license.modules) ? license.modules.join('، ') : (license.modules || '—');
      const tr = document.createElement('tr');
      tr.appendChild(cell(license.name || license.id));
      tr.appendChild(badgeCell(license.status || '—', license.status === 'ACTIVE' ? 'success' : 'muted'));
      tr.appendChild(cell(modules));
      tr.appendChild(cell(formatDate(license.startsAt)));
      tr.appendChild(cell(formatDate(license.expiresAt)));
      tbody.appendChild(tr);
    }
  }
  el('subscription-details').setAttribute('aria-busy', 'false');
  el('entitlements-list').setAttribute('aria-busy', 'false');
}

async function loadCurrentTab() {
  showGlobalError('');
  const panelIds = {
    dashboard: 'tab-dashboard',
    data: 'tab-data',
    devices: 'tab-devices',
    events: 'tab-events',
    account: 'tab-account',
  };
  const loadingTargets = {
    dashboard: [['types-table-body', 5]],
    data: [['records-table-body', 5]],
    devices: [['devices-table-body', 5]],
    events: [['events-table-body', 6]],
    account: [['licenses-table-body', 5]],
  };
  setPanelLoading(panelIds[state.currentTab], true);
  for (const [bodyId, colspan] of loadingTargets[state.currentTab] || []) setTableLoading(bodyId, colspan);
  try {
    if (state.currentTab === 'dashboard') await loadDashboard();
    else if (state.currentTab === 'data') { await loadTypes(); await loadRecords(); }
    else if (state.currentTab === 'devices') await loadDevices();
    else if (state.currentTab === 'events') await loadEvents();
    else if (state.currentTab === 'account') await loadAccount();
  } catch (error) {
    const messages = {
      dashboard: 'تعذر تحميل لوحة المعلومات. تحقق من الاتصال ثم حدّث الصفحة.',
      data: 'تعذر تحميل بيانات السجلات.',
      devices: 'تعذر تحميل قائمة الأجهزة.',
      events: 'تعذر تحميل أحداث المزامنة.',
      account: 'تعذر تحميل بيانات الاشتراك والرخص.',
    };
    showGlobalError(error.message || messages[state.currentTab]);
    for (const [bodyId, colspan] of loadingTargets[state.currentTab] || []) {
      setTableMessage(bodyId, colspan, messages[state.currentTab], true);
    }
    throw error;
  } finally {
    setPanelLoading(panelIds[state.currentTab], false);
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
  el('toggle-key-btn').addEventListener('click', () => {
    const input = el('api-key-input');
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    el('toggle-key-btn').textContent = reveal ? 'إخفاء' : 'إظهار';
    el('toggle-key-btn').setAttribute('aria-label', reveal ? 'إخفاء المفتاح' : 'إظهار المفتاح');
    el('toggle-key-btn').setAttribute('aria-pressed', reveal ? 'true' : 'false');
  });

  el('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const key = el('api-key-input').value.trim();
    el('login-error').hidden = true;
    const button = el('login-btn');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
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
      button.setAttribute('aria-busy', 'false');
    }
  });

  el('logout-btn').addEventListener('click', () => {
    state.apiKey = '';
    state.me = null;
    localStorage.removeItem(STORAGE_KEY);
    el('api-key-input').value = '';
    setLoggedIn(false);
  });

  el('refresh-btn').addEventListener('click', () => {
    const button = el('refresh-btn');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    loadCurrentTab()
      .catch(() => {})
      .finally(() => {
        button.disabled = false;
        button.setAttribute('aria-busy', 'false');
      });
  });

  el('tabs').addEventListener('click', (event) => {
    const button = event.target.closest('[data-tab]');
    if (!button) return;
    state.currentTab = button.dataset.tab;
    for (const tab of el('tabs').querySelectorAll('.tab')) {
      const active = tab === button;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    for (const panel of document.querySelectorAll('.tab-panel')) {
      panel.hidden = panel.id !== `tab-${state.currentTab}`;
    }
    loadCurrentTab().catch(() => {});
  });
  el('tabs').addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const tabs = [...el('tabs').querySelectorAll('[data-tab]')];
    const current = tabs.indexOf(event.target.closest('[data-tab]'));
    if (current < 0) return;
    event.preventDefault();
    let next = current;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + tabs.length) % tabs.length;
    else next = (current + 1) % tabs.length;
    tabs[next].focus();
    tabs[next].click();
  });

  el('entity-type-select').addEventListener('change', () => { loadRecords().catch((e) => showGlobalError(e.message)); });
  el('branch-filter-select').addEventListener('change', () => { loadRecords().catch((e) => showGlobalError(e.message)); });
  el('operation-filter-select')?.addEventListener('change', () => { loadRecords().catch((e) => showGlobalError(e.message)); });
  el('records-from-date')?.addEventListener('change', () => { loadRecords().catch((e) => showGlobalError(e.message)); });
  el('records-to-date')?.addEventListener('change', () => { loadRecords().catch((e) => showGlobalError(e.message)); });
  el('records-load-btn').addEventListener('click', () => { loadRecords().catch((e) => showGlobalError(e.message)); });
  el('export-records-btn').addEventListener('click', () => {
    if (!state.records.length) {
      showGlobalError('لا توجد سجلات متاحة للتصدير.');
      return;
    }
    const header = ['entityType', 'entityId', 'branchId', 'entityVersion', 'operationType', 'createdAt', 'payload'];
    const lines = [header.map(escapeCsv).join(',')];
    for (const record of state.records) {
      lines.push([
        state.recordsEntityType,
        record.entityId,
        record.branchId,
        record.entityVersion,
        record.operationType,
        record.createdAt,
        JSON.stringify(record.payload ?? {}),
      ].map(escapeCsv).join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${state.recordsEntityType || 'records'}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  });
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
