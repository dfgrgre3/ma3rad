// Generates an Arabic HTML guide for the whole site from:
//  - src/config/navigationGroups01.ts / navigationGroups02.ts (sections + page labels)
//  - src/router/routesList.tsx (all routes)
//  - docs/*.md (per-page "الوصف:" brief descriptions)
// Then prints it to PDF via headless Edge.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

/* ---------- 1. Parse docs/*.md for per-page descriptions ---------- */
const pageInfo = new Map(); // path -> { title, desc }
const docFiles = readdirSync(join(root, 'docs')).filter((f) => f.endsWith('.md'));
for (const f of docFiles) {
  const lines = read(join('docs', f)).split(/\r?\n/);
  let cur = null;
  for (const line of lines) {
    const h = line.match(/^#{2,4}\s+(.+)$/);
    if (h) {
      cur = null;
      // extract all `/path` tokens from the heading
      const paths = [...h[1].matchAll(/`(\/[A-Za-z0-9_\-\/{}:.*]*)`/g)].map((m) => m[1]);
      if (!paths.length) {
        const p = h[1].match(/(\/[A-Za-z0-9_\-\/]+)/);
        if (p) paths.push(p[1]);
      }
      const title = h[1].replace(/`/g, '').split('—')[0].replace(/\s+/g, ' ').trim();
      for (const p of paths) {
        const norm = p.replace(/\/+$/, '');
        if (!pageInfo.has(norm)) pageInfo.set(norm, { title, desc: '' });
      }
      if (paths.length) cur = paths.map((p) => p.replace(/\/+$/, ''));
      continue;
    }
    if (!cur) continue;
    const d = line.match(/الوصف[:：]\*{0,2}\s*(.*)$/) || line.match(/\*\*الوصف\*\*[:：]?\s*(.*)$/);
    if (d && d[1].trim()) {
      let desc = d[1].replace(/\*\*/g, '').trim();
      // join wrapped continuation lines handled later; keep single line here
      for (const c of cur) {
        const e = pageInfo.get(c);
        if (e && !e.desc) e.desc = desc;
      }
      cur = null; // only first description per heading
    }
  }
}
const cleanDesc = (s, max = 200) => {
  if (!s) return '';
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return s.slice(0, max).replace(/\s+\S*$/, '') + '…';
};

/* ---------- 2. Parse navigation groups ---------- */
function parseNav(file) {
  const src = read(file);
  const groups = [];
  const headerRe = /id:\s*'([^']+)',\s*\n\s*label:\s*'([^']+)'/g;
  const headers = [...src.matchAll(headerRe)];
  headers.forEach((m, i) => {
    const start = m.index;
    const end = i + 1 < headers.length ? headers[i + 1].index : src.length;
    const block = src.slice(start, end);
    const itemsBlock = block.slice(block.indexOf('items:'));
    const items = [...itemsBlock.matchAll(/\{\s*label:\s*'([^']+)',\s*to:\s*'([^']+)'/g)]
      .map((x) => ({ label: x[1], to: x[2] }));
    groups.push({ id: m[1], label: m[2], items });
  });
  return groups;
}
const groups = [...parseNav('src/config/navigationGroups01.ts'), ...parseNav('src/config/navigationGroups02.ts')];

/* ---------- 3. Parse routesList.tsx ---------- */
// Screenshots extracted from Ceramicsys_Pages_Guide.pdf
const shots = JSON.parse(read('site-guide-assets/map.json')).filter((s) => s.thumb);
const shotsByRoute = new Map();
for (const s of shots) {
  if (!shotsByRoute.has(s.route)) shotsByRoute.set(s.route, []);
  const arr = shotsByRoute.get(s.route);
  if (!arr.some((x) => x.full === s.full)) arr.push(s);
}

const routesSrc = read('src/router/routesList.tsx');
const routes = [...routesSrc.matchAll(/\{\s*path:\s*'([^']+)',\s*element:\s*<P\.(\w+)/g)]
  .map((m) => ({ path: m[1], page: m[2] }));
const navPaths = new Set(groups.flatMap((g) => g.items.map((i) => i.to)));

const isDetail = (p) => p.includes(':') || p.endsWith('/*');
const extraRoutes = routes.filter((r) => {
  const p = '/' + r.path;
  return !navPaths.has(p) && !p.includes('Navigate') && r.path !== '*' && r.path !== 'custom/*';
});

/* ---------- helpers ---------- */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// Brief descriptions for pages not covered in docs/*.md
const FALLBACK = {
  '/dashboard/group-holding': 'لوحة موحدة لمؤشرات جميع شركات المجموعة القابضة.',
  '/dashboard/tasks': 'قائمة المهام والموافقات المطلوبة من المستخدم حالياً.',
  '/sales/availability': 'الاستعلام عن توفر الأصناف ووعد تاريخ التسليم للعميل.',
  '/retail/display-units': 'إدارة وحدات عرض الصالة ومناطق توزيع المنتجات.',
  '/inventory/analytics': 'تحليل حركة المخزون: تصنيف ABC والأصناف الراكدة.',
  '/inventory/serials': 'تتبع المنتجات التي تُدار بالأرقام التسلسلية.',
  '/inventory/intercompany': 'تحويلات المخزون بين الشركات التابعة.',
  '/inventory/receiving': 'استلام البضاعة الواردة للمخازن وفحصها.',
  '/inventory/picking': 'تجهيز وتجميع طلبات الشحن الداخلي.',
  '/inventory/packaging': 'تعبئة المنتجات وطباعة الملصقات.',
  '/inventory/material-issues': 'صرف الخامات من المخزون إلى أوامر الإنتاج.',
  '/inventory/lots': 'إدارة التشغيلات وتواريخ الصلاحية.',
  '/inventory/bin-putaway': 'تحويل وتسكين الأصناف بين مواقع الرفوف داخل المخزن.',
  '/inventory/cycle-counting': 'جرد دوري مجدول لأصناف محددة داخل المخزن.',
  '/products/units': 'تعريف وحدات القياس والتحويلات بينها.',
  '/finance/payables': 'إدارة ذمم الموردين والمستحقات الدائنة.',
  '/finance/treasury': 'الخزينة المركزية والتحويلات بين الحسابات النقدية.',
  '/finance/budgets-cost-centers': 'إعداد الموازنات ومراكز التكلفة ومتابعة التنفيذ.',
  '/finance/product-costing': 'حساب تكاليف المنتجات وطرق احتسابها.',
  '/finance/intercompany': 'قيود وحركات التعاملات المالية بين الشركات التابعة.',
  '/finance/consolidation': 'التقارير الموحدة والتجميع المالي على مستوى المجموعة.',
  '/factories': 'إدارة بيانات المصانع التابعة للشركة.',
  '/factories/dashboard': 'لوحة مؤشرات تشغيلية وإنتاجية للمصانع.',
  '/operations/calendar': 'تقويم مجمّع للأحداث والمهام التشغيلية.',
  '/operations/maintenance': 'أوامر الصيانة الوقائية والتصحيحية للمعدات والمنشأة.',
  '/operations/quality': 'سجلات ومراقبة الجودة على مستوى العمليات التشغيلية.',
  '/logistics': 'إدارة الشحن واللوجستيات الخارجية والتوصيلات.',
  '/manufacturing/shop-floor': 'شاشة أرضية الإنتاج للمتابعة اللحظية.',
  '/manufacturing/orders': 'إنشاء ومتابعة أوامر الإنتاج وأحوالها.',
  '/manufacturing/floor': 'عرض مرئي لأرضية الإنتاج وحالة الخطوط.',
  '/manufacturing/operator-screen': 'شاشة مخصصة للمشغّل لتنفيذ مهامه.',
  '/manufacturing/lines': 'مراقبة خطوط الإنتاج وأدائها.',
  '/manufacturing/factory-monitor': 'مؤشرات حية لمراقبة المصنع بالكامل.',
  '/manufacturing/sales': 'تحويل أوامر البيع المؤكدة إلى أوامر إنتاج.',
  '/manufacturing/forecast': 'التنبؤ بالطلب والتخطيط للإنتاج مسبقاً.',
  '/manufacturing/mrp': 'تخطيط متطلبات المواد (MRP) لاحتياجات الإنتاج.',
  '/manufacturing/schedule': 'جدولة أوامر الإنتاج على مراكز العمل.',
  '/manufacturing/consumption': 'تسجيل واستهلاك الخامات الفعلي.',
  '/manufacturing/receipts': 'استلام الإنتاج التام إلى المخازن.',
  '/manufacturing/close-review': 'إغلاق أوامر الإنتاج ومراجعتها نهائياً.',
  '/manufacturing/routing': 'تعريف مسارات التصنيع ومراحل كل منتج.',
  '/manufacturing/instructions': 'تعليمات التشغيل لكل مرحلة إنتاج.',
  '/manufacturing/downtime': 'تسجيل وتحليل توقفات الإنتاج.',
  '/manufacturing/work-centers': 'إدارة مراكز العمل وقدراتها.',
  '/manufacturing/machines': 'إدارة الماكينات والخطوط وحالتها.',
  '/manufacturing/boms': 'قوائم المواد (BOM) لكل منتج مُصنَّع.',
  '/manufacturing/traceability': 'تتبع دفعات الإنتاج من الخامة للمنتج النهائي.',
  '/manufacturing/quality': 'فحوصات ومراقبة جودة الإنتاج.',
  '/manufacturing/scrap': 'تسجيل الهالك وإعادة التشغيل.',
  '/manufacturing/maintenance': 'صيانة معدات وخطوط الإنتاج.',
  '/manufacturing/hse': 'السلامة والصحة المهنية في المصنع.',
  '/manufacturing/costing': 'تكاليف الإنتاج والسعة وتكاليف مراكز العمل.',
  '/restaurant/pos': 'نقطة بيع المطعم: طلبات الطاولات والطلبات السريعة.',
  '/restaurant/orders': 'متابعة طلبات المطعم وأحوالها.',
  '/restaurant/kitchen': 'شاشة المطبخ (KDS) لعرض وإدارة الطلبات.',
  '/restaurant/floor': 'خريطة الصالة والطاولات وحالتها.',
  '/restaurant/shifts': 'إدارة ورديات المطعم والكاشير.',
  '/restaurant/menu': 'إدارة قائمة الطعام والأسعار.',
  '/restaurant/modifiers': 'إضافات وتعديلات الأصناف (إضافات، حذف، درجة نضج...).',
  '/restaurant/recipes': 'وصفات الأصناف وتكلفة كل طبق.',
  '/restaurant/waste': 'تسجيل الهالك والتالف في المطعم.',
  '/restaurant/tables': 'إدارة الطاولات والأقسام في الصالة.',
  '/restaurant/reservations': 'إدارة الحجوزات وقائمة الانتظار.',
  '/restaurant/delivery': 'إدارة طلبات التوصيل الداخلية.',
  '/restaurant/delivery/dispatch': 'إرسال الطلبات لسائقي التوصيل ومتابعتها.',
  '/restaurant/external-delivery': 'ربط منصات التوصيل الخارجية (طلبات aggregation).',
  '/restaurant/integrations': 'إعدادات التكاملات الخارجية وواجهات API.',
  '/restaurant/customers': 'بيانات عملاء المطعم وعلاقاتهم.',
  '/restaurant/loyalty': 'برنامج نقاط الولاء للعملاء.',
  '/restaurant/coupons': 'إدارة كوبونات الخصم والعروض.',
  '/restaurant/feedback': 'تقييمات العملاء وملاحظاتهم.',
  '/restaurant/reports': 'تقارير مبيعات وأداء المطعم.',
  '/restaurant/settings': 'إعدادات المطعم العامة.',
  '/hr/permissions-missions': 'إدارة الأذونات والمأموريات للموظفين.',
  '/hr/overtime': 'تسجيل واعتماد ساعات العمل الإضافي.',
  '/hr/shifts': 'إدارة ورديات الموارد البشرية.',
  '/hr/complaints': 'متابعة شكاوى واستفسارات الموظفين.',
  '/hr/hse': 'السلامة والصحة المهنية للموظفين.',
  '/hr/movements': 'الحركات الوظيفية: ترقية، نقل، جزاء.',
  '/hr/reports': 'تقارير الموارد البشرية والإحصاءات.',
  '/hr/notifications': 'إشعارات داخلية موجهة للموظفين.',
  '/hr/incentives': 'إدارة الحوافز والمكافآت للموظفين.',
  '/hr/advances-loans': 'إدارة السلف والقروض الخاصة بالموظفين.',
  '/hr/onboarding': 'تهيئة ومباشرة الموظفين الجدد.',
  '/reports/designer': 'مصمم تقارير مخصص بالسحب والإفلات.',
  '/reports/category/core': 'التقارير الأساسية للنشاط.',
  '/reports/category/operations': 'تقارير الحركة والعمليات التشغيلية.',
  '/reports/category/sales': 'تقارير المبيعات والربحية.',
  '/reports/category/credit': 'تقارير الائتمان والتحصيل والذمم.',
  '/reports/category/inventory': 'تقارير المخزون والمشتريات.',
  '/reports/category/finance': 'تقارير المالية والخزينة.',
  '/reports/category/forecast': 'تقارير التوقعات والتحليل المتقدم.',
  '/approvals/workflows': 'تصميم وإدارة سير عمل الاعتمادات.',
  '/contracts/commercial': 'إدارة العقود التجارية التفصيلية.',
  '/settings/company': 'بيانات الشركة والشعار والإعدادات العامة.',
  '/settings/devices': 'إدارة الأجهزة والطابعات والطرفيات المتصلة.',
  '/sales/targets': 'تحديد ومتابعة أهداف المبيعات.',
  '/sales/credit-control': 'الرقابة الائتمانية وحدود ائتمان العملاء.',
  '/sales/invoices/:id': 'صفحة تفاصيل فاتورة المبيعات.',
  '/quotations/:id': 'صفحة تفاصيل عرض السعر.',
  '/orders/:id': 'صفحة تفاصيل أمر البيع.',
  '/purchases/requests/:id': 'صفحة تفاصيل طلب الشراء.',
  '/purchases/orders/:id': 'صفحة تفاصيل أمر الشراء.',
  '/purchases/receipts/:id': 'صفحة تفاصيل إذن الاستلام.',
  '/purchases/invoices/:id': 'صفحة تفاصيل فاتورة الشراء.',
  '/deliveries/:id': 'صفحة تفاصيل أمر التسليم.',
  '/manufacturing/orders/:id': 'صفحة تفاصيل أمر الإنتاج.',
  '/reports/category/:categoryId': 'عرض تقارير تصنيف محدد.',
};

const infoFor = (to) => {
  const p = to.replace(/^\//, '');
  return pageInfo.get(p) || pageInfo.get('/' + p) || { title: '', desc: '' };
};

/* ---------- 4b. Activity profiles: what gets configured per activity ---------- */
const MODULE_AR = {
  sales: 'المبيعات ونقطة البيع', inventory: 'المخزون والمستودعات', customers: 'العملاء (CRM)',
  purchasing: 'المشتريات والموردون', finance: 'المالية والمحاسبة', operations: 'العمليات والتشغيل',
  reports: 'التقارير والتحليلات', approvals: 'الموافقات والاعتمادات', documents: 'المستندات والعقود',
  projects: 'إدارة المشاريع', hr: 'الموارد البشرية', manufacturing: 'التصنيع',
  restaurant: 'وحدة المطعم', branches: 'الفروع', warehouses: 'المخازن',
};
const restModules = (list) => list.filter((m) => m.startsWith('restaurant_')).length;
const UNIT_AR = {
  M2: 'متر مربع', LINEAR_METER: 'متر طولي', METER: 'متر', PIECE: 'قطعة', BOX: 'كرتونة',
  PACK: 'عبوة', KG: 'كيلوجرام', TON: 'طن', LITER: 'لتر', SET: 'طقم', SERVICE: 'خدمة',
};
const profiles = ['ceramics', 'showroom', 'restaurant', 'manufacturing', 'custom'];
let activitySetup = '';
for (const pid of profiles) {
  const p = JSON.parse(read(`src/config/business-profiles/${pid}.json`));
  const enabled = p.modules?.enabledByDefault || [];
  const core = enabled.filter((m) => MODULE_AR[m] && !m.startsWith('restaurant_'));
  const extraCount = restModules(enabled);
  const units = (p.configuration?.units || []).map((u) => UNIT_AR[u] || u);
  const customUnits = p.configuration?.customUnits || [];
  const attrs = p.configuration?.productAttributes || [];
  const feats = p.features || [];
  const li = (arr) => (arr.length ? arr.join('، ') : '—');
  activitySetup += `<div class="act wide">
    <b>${esc(p.name.ar)}</b>
    <div class="actrow"><span class="actk">الوحدات المفعّلة:</span> ${esc(core.map((m) => MODULE_AR[m]).join('، '))}${extraCount ? ` + ${extraCount} وحدة فرعية للمطعم` : ''}</div>
    <div class="actrow"><span class="actk">وحدات القياس:</span> ${esc(li(units.concat(customUnits)))}</div>
    ${attrs.length ? `<div class="actrow"><span class="actk">خصائص المنتجات:</span> ${esc(attrs.join('، '))}</div>` : ''}
    ${feats.length ? `<div class="actrow"><span class="actk">مميزات خاصة:</span> ${esc(feats.join('، '))}</div>` : ''}
  </div>`;
}

/* ---------- 5. Build HTML ---------- */
const sectionAnchors = [];
let body = '';
let totalPages = 0;

groups.forEach((g, gi) => {
  const anchor = `sec-${gi}`;
  sectionAnchors.push({ anchor, label: g.label, count: g.items.length });
  totalPages += g.items.length;
  let rows = '';
  for (const it of g.items) {
    const info = infoFor(it.to);
    const desc = cleanDesc(info.desc) || FALLBACK[it.to] || cleanDesc(info.title.replace(/^.*?—\s*/, ''));
    rows += `<tr>
      <td class="page">${esc(it.label)}</td>
      <td class="desc">${esc(desc)}</td>
    </tr>`;
  }
  let gal = '';
  for (const it of g.items) {
    for (const s of shotsByRoute.get(it.to) || []) {
      gal += `<a class="shot" href="${esc(s.full)}" target="_blank" title="اضغط لعرض الصورة بالحجم الكامل">
        <img src="${esc(s.thumb)}" alt="">
        <span class="cap">${esc(s.title || it.label)}</span>
      </a>`;
    }
  }
  if (gal) totalPages += 0; // counted via shots
  body += `<section id="${anchor}">
    <h2>${gi + 1}. ${esc(g.label)} <span class="cnt">(${g.items.length} صفحة)</span></h2>
    <table><thead><tr><th style="width:30%">الصفحة</th><th>الوظيفة باختصار</th></tr></thead>
    <tbody>${rows}</tbody></table>
    ${gal ? `<h3 class="gal-title">لقطات الشاشة — اضغط على أي صورة لعرضها بالحجم الكامل</h3><div class="shots">${gal}</div>` : ''}
  </section>`;
});

// Extra routes not present in sidebar (detail pages, hidden routes)
const extraReal = extraRoutes.filter((r) => !isDetail(r.path));
const detailRoutes = extraRoutes.filter((r) => isDetail(r.path));
if (extraReal.length || detailRoutes.length) {
  sectionAnchors.push({ anchor: 'sec-extra', label: 'صفحات تفصيلية ومسارات إضافية', count: extraReal.length + detailRoutes.length });
  totalPages += extraReal.length + detailRoutes.length;
  let rows = '';
  for (const r of [...extraReal, ...detailRoutes]) {
    const to = '/' + r.path;
    const info = infoFor(to);
    const title = info.title || info.desc || r.page;
    rows += `<tr>
      <td class="page">${esc(title)}</td>
      <td class="desc">${esc(cleanDesc(info.desc) || FALLBACK[to] || '')}</td>
    </tr>`;
  }
  let galExtra = '';
  for (const r of [...extraReal, ...detailRoutes]) {
    const to = '/' + r.path;
    for (const s of shotsByRoute.get(to) || []) {
      galExtra += `<a class="shot" href="${esc(s.full)}" target="_blank" title="اضغط لعرض الصورة بالحجم الكامل">
        <img src="${esc(s.thumb)}" alt="">
        <span class="cap">${esc(s.title || r.page)}</span>
      </a>`;
    }
  }
  body += `<section id="sec-extra">
    <h2>${sectionAnchors.length}. صفحات تفصيلية ومسارات إضافية <span class="cnt">(${extraReal.length + detailRoutes.length})</span></h2>
    <p class="note">صفحات تفاصيل السجلات (مثل <code dir="ltr">/orders/:id</code>) تُفتح من القوائم الرئيسية ولا تظهر كعناصر مستقلة في القائمة الجانبية.</p>
    <table><thead><tr><th style="width:34%">الصفحة</th><th>الوظيفة باختصار</th></tr></thead>
    <tbody>${rows}</tbody></table>
    ${galExtra ? `<h3 class="gal-title">لقطات الشاشة — اضغط على أي صورة لعرضها بالحجم الكامل</h3><div class="shots">${galExtra}</div>` : ''}
  </section>`;
}

const toc = sectionAnchors
  .map((s, i) => `<li><a href="#${s.anchor}">${i + 1}. ${esc(s.label)} <span class="cnt">(${s.count})</span></a></li>`)
  .join('');

const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<title>دليل الموقع — شرح مختصر — Ceramisys ERP</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #1f2937; font-size: 10.5pt; line-height: 1.55; }
  .cover { text-align: center; padding-top: 120px; page-break-after: always; }
  .cover h1 { font-size: 30pt; color: #0f3d63; margin-bottom: 8px; }
  .cover h2 { font-size: 16pt; color: #475569; font-weight: 600; }
  .cover .sub { margin-top: 40px; color: #64748b; font-size: 12pt; }
  h2 { font-size: 15pt; color: #0f3d63; border-bottom: 2px solid #0f3d63; padding-bottom: 4px; margin-top: 26px; }
  .cnt { font-size: 9.5pt; color: #64748b; font-weight: 400; }
  table { width: 100%; border-collapse: collapse; margin: 8px 0 4px; }
  th { background: #0f3d63; color: #fff; font-size: 9.5pt; padding: 5px 8px; text-align: right; }
  td { border-bottom: 1px solid #e2e8f0; padding: 4px 8px; vertical-align: top; font-size: 9.5pt; }
  tr:nth-child(even) td { background: #f8fafc; }
  .path { font-family: Consolas, monospace; font-size: 8.5pt; color: #0e7490; direction: ltr; text-align: left; }
  .page { font-weight: 600; color: #111827; }
  .desc { color: #4b5563; }
  .note { background: #f1f5f9; border-right: 3px solid #0f3d63; padding: 6px 10px; font-size: 9.5pt; color: #475569; }
  code { font-family: Consolas, monospace; direction: ltr; unicode-bidi: embed; }
  .toc { column-count: 2; column-gap: 30px; }
  .toc li { margin: 3px 0; font-size: 10pt; }
  .toc a { color: #0f3d63; text-decoration: none; }
  section { page-break-inside: auto; }
  h2 { page-break-after: avoid; }
  tr { page-break-inside: avoid; }
  .intro { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px 16px; }
  .gal-title { font-size: 11.5pt; color: #334155; margin: 14px 0 6px; }
  .shots { display: flex; flex-wrap: wrap; gap: 8px; }
  .shot { width: 31.5%; margin: 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; background: #fff; page-break-inside: avoid; display: block; text-decoration: none; cursor: zoom-in; }
  .shot:hover { border-color: #0e7490; }
  .shot img { width: 100%; display: block; }
  .shot .cap { display: block; font-size: 8pt; color: #334155; padding: 4px 6px; border-top: 1px solid #e2e8f0; }
  .acts { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .act { flex: 1 1 30%; border: 1px solid #bfdbfe; background: #fff; border-radius: 8px; padding: 8px 10px; font-size: 9.5pt; }
  .act b { color: #0f3d63; display: block; margin-bottom: 2px; }
  .act.wide { flex: 1 1 100%; margin-top: 6px; }
  .actrow { margin: 2px 0; }
  .actk { color: #0e7490; font-weight: 600; }
  .credit { margin-top: 30px; text-align: center; color: #64748b; font-size: 11pt; border-top: 1px solid #e2e8f0; padding-top: 14px; }
  .lightbox { display: none; position: fixed; inset: 0; background: rgba(15,23,42,.92); z-index: 99; align-items: center; justify-content: center; cursor: zoom-out; }
  .lightbox img { max-width: 94vw; max-height: 92vh; border-radius: 8px; box-shadow: 0 10px 40px rgba(0,0,0,.5); }
</style>
</head>
<body>

<div class="cover">
  <h1>دليل الموقع</h1>
  <h2>شرح مختصر ومنظم لجميع الصفحات والأقسام</h2>
  <div class="sub">نظام Ceramisys ERP — إدارة معارض السيراميك ومواد التشطيب<br>الإصدار 1.1.5 — سبتمبر 2026</div>
</div>

<h2>نبذة عن النظام</h2>
<div class="intro">
  <b>Ceramisys ERP</b> نظام تخطيط موارد مؤسسات (ERP) مكتبي يعمل على Windows، مصمم لإدارة معارض السيراميك ومواد التشطيب، ويغطي دورة العمل كاملة: المبيعات ونقطة البيع، المخزون والمستودعات، المشتريات والموردين، المالية والمحاسبة، الموارد البشرية والرواتب، التصنيع، تشغيل المطاعم، إدارة المشاريع والأسطول، والتقارير والتحليلات. كما يتضمن النظام وحدات رأسية جاهزة (مطعم/كافيه، سيراميك، تجارة تجزئة) وإدارة متعددة الفروع والشركات مع مزامنة مركزية.
</div>

<h2>الأنشطة التي يديرها النظام</h2>
<p>يمكن للنظام إدارة الأنشطة التالية، ويُفعَّل النشاط المناسب عند إنشاء الشركة حسب نوع عملها:</p>
<div class="acts">
  <div class="act"><b>سيراميك وبورسلين</b>مساحات ومقاسات بالمتر والكرتونة، صالة عرض، تصاميم وألوان، مخزون بالمتر المربع.</div>
  <div class="act"><b>معارض ومحلات البيع</b>إدارة شاملة لأي معرض أو محل: نقطة بيع، فواتير، مرتجعات، عروض أسعار، وعملاء.</div>
  <div class="act"><b>مطاعم ومقاهي</b>صالة وطاولات، طلبات POS، شاشة مطبخ KDS، وصفات، مخزون، توصيل، وولاء عملاء.</div>
  <div class="act"><b>التصنيع والإنتاج</b>مواد وعمليات، أوامر إنتاج، تخطيط MRP، جودة، صيانة، وتكاليف.</div>
  <div class="act"><b>نشاط مخصص</b>إمكانية تعريف نشاط تجاري آخر مع اختيار الوحدات والوحدات القياسية المناسبة.</div>
</div>

<h2>ماذا يجهّز النظام عند طلب إدارة أي نشاط</h2>
<p>عند إنشاء الشركة واختيار نوع النشاط، يجهّز النظام تلقائياً الوحدات والخصائص والمميزات المناسبة لذلك النشاط:</p>
<div class="acts">${activitySetup}</div>
<p style="margin-top:10px">وتدعم كل الأنشطة الوحدات الأساسية المشتركة: <b>المبيعات وPOS</b>، <b>المخزون والمستودعات</b>، <b>المشتريات والموردون</b>، <b>المالية والمحاسبة</b>، <b>الموارد البشرية والرواتب</b>، <b>إدارة المشاريع والأسطول</b>، <b>التقارير والتحليلات</b>، <b>المستندات والموافقات</b>، و<b>إدارة النظام والإعدادات</b>.</p>
<p>يحتوي هذا الدليل على <b>${totalPages} صفحة</b> موزعة على <b>${groups.length + 1} قسماً رئيسياً</b>، مرتبة حسب نفس ترتيب القائمة الجانبية في النظام. معظم الصفحات تتطلب صلاحيات محددة تظهر للمستخدم بحسب دوره.</p>
<p>في نهاية كل قسم توجد <b>لقطات شاشة حقيقية</b> (${shots.length} لقطة بدقة عالية) — اضغط على أي صورة لعرضها بالحجم الكامل.</p>

<h2>فهرس الأقسام</h2>
<ol class="toc">${toc}</ol>

${body}

<h2>ملاحظات عامة</h2>
<ul>
  <li>المسارات المعروضة نسبية لجذر النظام (مثل <code dir="ltr">/sales</code>) وتُفتح داخل التطبيق بعد تسجيل الدخول.</li>
  <li>صفحات التفاصيل التي تنتهي بـ <code dir="ltr">:id</code> تُفتح من القوائم ولا تظهر كعناصر مستقلة.</li>
  <li>بعض المسارات القديمة تُحوَّل تلقائياً (Redirect) إلى الصفحة الجديدة المكافئة.</li>
  <li>ظهور كل صفحة في القائمة الجانبية يتوقف على صلاحيات المستخدم ودور Activity المفعّل.</li>
</ul>

<div class="credit">تم إنشاء هذا النظام بواسطة: <b>يوسف التلواني</b></div>

<div class="lightbox" id="lb"><img src="" alt=""></div>
<script>
  var lb=document.getElementById('lb'),lbi=lb.querySelector('img');
  document.querySelectorAll('.shot').forEach(function(a){
    a.addEventListener('click',function(e){
      e.preventDefault();
      lbi.src=a.getAttribute('href');
      lb.style.display='flex';
    });
  });
  lb.addEventListener('click',function(){lb.style.display='none';lbi.src='';});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'){lb.style.display='none';lbi.src='';}});
</script>

</body>
</html>`;

const htmlPath = join(root, 'site-guide.html');
writeFileSync(htmlPath, html, 'utf8');
console.log('HTML written:', htmlPath);
console.log('Sections:', sectionAnchors.length, 'Total page entries:', totalPages);

/* ---------- 5. Print to PDF via headless Edge ---------- */
const pdfPath = join(root, 'Ceramisys-ERP-Site-Guide.pdf');
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
execFileSync(edge, [
  '--headless=new',
  '--disable-gpu',
  `--print-to-pdf=${pdfPath}`,
  '--no-pdf-header-footer',
  'file:///' + htmlPath.replace(/\\/g, '/'),
], { stdio: 'inherit' });
console.log('PDF written:', pdfPath);
