import { getActivityDashboardKind, type ActivityDashboardKind } from './activityDashboard';

/**
 * Section-specific customizations per activity.
 * This controls the internal structure, tabs, buttons, and content of each section
 * (Sales, Purchases, HR, etc.) based on the selected business activity.
 */

export interface ActivitySectionSpec {
  /** Section identifier (matches route path) */
  sectionId: string;
  /** Section title override for this activity */
  title?: string;
  /** Section description override for this activity */
  description?: string;
  /** Tabs available in this section (tab id → label) */
  tabs?: Record<string, string>;
  /** Buttons/Actions available in this section */
  actions?: SectionAction[];
  /** Default tab to show when section opens */
  defaultTab?: string;
  /** Hidden tabs for this activity */
  hiddenTabs?: string[];
  /** Whether to show/hide specific fields or columns */
  fieldVisibility?: Record<string, boolean>;
  /** Custom labels for fields/columns */
  fieldLabels?: Record<string, string>;
}

export interface SectionAction {
  /** Action identifier */
  id: string;
  /** Button label */
  label: string;
  /** Button detail/subtitle */
  detail?: string;
  /** Route path for the action */
  to?: string;
  /** Whether this action is hidden for this activity */
  hidden?: boolean;
  /** Custom icon (optional) */
  icon?: string;
}

/**
 * Sales section customizations per activity.
 */
const SALES_SECTION_SPECS: Record<ActivityDashboardKind, ActivitySectionSpec> = {
  ceramics: {
    sectionId: '/sales',
    title: 'مبيعات السيراميك',
    description: 'فواتير بيع البلاط والسيراميك وأوامر العملاء',
    tabs: {
      invoices: 'فواتير البيع',
      orders: 'طلبات المقاسات',
      returns: 'المرتجعات',
      quotations: 'عروض الأسعار',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة بيع جديدة', detail: 'بيع مباشر من الصالة', to: '/pos' },
      { id: 'new-quotation', label: 'عرض سعر', detail: 'مساحة أو مشروع', to: '/quotations' },
      { id: 'new-order', label: 'طلب مقاسات', detail: 'حجز بلاط بمقاس محدد', to: '/orders' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'التصميم والفرز',
      quantity: 'المساحة (م²)',
      unit: 'الكرتونة',
    },
  },
  hospitality: {
    sectionId: '/sales',
    title: 'إقامات الفندق',
    description: 'فواتير الإقامة وخدمات الضيافة',
    tabs: {
      checkins: 'الحجوزات والإشغال',
      invoices: 'فواتير الإقامة',
      folio: 'الفوليو',
    },
    actions: [
      { id: 'new-checkin', label: 'حجز جديد', detail: 'تسجيل نزيل جديد', to: '/hospitality/checkin' },
      { id: 'new-invoice', label: 'فاتورة إقامة', detail: 'إصدار فاتورة للنزيل', to: '/sales/new' },
    ],
    defaultTab: 'checkins',
    fieldLabels: {
      product: 'الغرفة أو الخدمة',
      quantity: 'عدد الليالي',
      unit: 'الليلة',
    },
  },
  education: {
    sectionId: '/sales',
    title: 'الرسوم الدراسية',
    description: 'تسجيل الأقساط والرسوم',
    tabs: {
      installments: 'الأقساط',
      invoices: 'فواتير الرسوم',
      students: 'الطلاب',
    },
    actions: [
      { id: 'new-installment', label: 'تسجيل قسط', detail: 'دفع قسط دراسي', to: '/education/installments' },
      { id: 'new-invoice', label: 'فاتورة رسوم', detail: 'إصدار فاتورة', to: '/sales/new' },
    ],
    defaultTab: 'installments',
    fieldLabels: {
      product: 'السنة الدراسية',
      quantity: 'عدد الأشهر',
      unit: 'الشهر',
    },
  },
  workshop: {
    sectionId: '/sales',
    title: 'فواتير الورشة',
    description: 'فواتير الصيانة والقطع والخدمات',
    tabs: {
      invoices: 'فواتير الصيانة',
      orders: 'أوامر العمل',
      warranties: 'الضمانات',
    },
    actions: [
      { id: 'new-order', label: 'أمر شغل', detail: 'تسجيل أمر صيانة', to: '/workshop/orders' },
      { id: 'new-invoice', label: 'فاتورة صيانة', detail: 'إصدار فاتورة', to: '/sales/new' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'الخدمة أو القطعة',
      quantity: 'عدد الساعات/القطع',
      unit: 'الساعة/القطعة',
    },
  },
  manufacturing: {
    sectionId: '/sales',
    title: 'أوامر البيع',
    description: 'فواتير المنتجات المصنعة وأوامر التسليم',
    tabs: {
      orders: 'أوامر الإنتاج',
      deliveries: 'أوامر التسليم',
      invoices: 'فواتير البيع',
    },
    actions: [
      { id: 'new-order', label: 'أمر إنتاج', detail: 'تسجيل أمر تصنيع', to: '/manufacturing/orders' },
      { id: 'new-delivery', label: 'أمر تسليم', detail: 'جدولة التسليم', to: '/manufacturing/deliveries' },
    ],
    defaultTab: 'orders',
    fieldLabels: {
      product: 'المنتج المصنع',
      quantity: 'الكمية المنتجة',
      unit: 'الوحدة',
    },
  },
  construction: {
    sectionId: '/sales',
    title: 'أعمال التنفيذ',
    description: 'مستخلصات الأعمال، فواتير التنفيذ، وتسليم الدفعات',
    tabs: {
      projects: 'المشاريع',
      invoices: 'المستخلصات',
      contracts: 'العقود',
    },
    actions: [
      { id: 'new-invoice', label: 'مستخلص جديد', detail: 'إصدار مستخلص أعمال', to: '/projects/invoice' },
      { id: 'new-project', label: 'مشروع جديد', detail: 'تسجيل مشروع', to: '/projects/new' },
    ],
    defaultTab: 'projects',
    fieldLabels: {
      product: 'بند العمل',
      quantity: 'الكمية المنفذة',
      unit: 'الوحدة',
    },
  },
  professional: {
    sectionId: '/sales',
    title: 'الأتعاب والخدمات',
    description: 'فواتير أتعاب المهن والخدمات الاستشارية',
    tabs: {
      invoices: 'فواتير الأتعاب',
      time: 'الفوترة الزمنية',
      clients: 'العملاء',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة أتعاب', detail: 'إصدار فاتورة', to: '/sales/new' },
      { id: 'new-time', label: 'تسجيل ساعات', detail: 'تسجيل ساعات العمل', to: '/time-billing' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'الخدمة المهنية',
      quantity: 'عدد الساعات',
      unit: 'الساعة',
    },
  },
  retail: {
    sectionId: '/sales',
    title: 'مبيعات المتجر',
    description: 'فواتير البيع وأوامر العملاء',
    tabs: {
      invoices: 'فواتير البيع',
      orders: 'طلبات العملاء',
      returns: 'المرتجعات',
      quotations: 'عروض الأسعار',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة بيع', detail: 'بيع مباشر', to: '/pos' },
      { id: 'new-quotation', label: 'عرض سعر', detail: 'إنشاء عرض', to: '/quotations' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'المنتج',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  distribution: {
    sectionId: '/sales',
    title: 'المبيعات والتوزيع',
    description: 'فواتير العملاء وشحنات التوزيع',
    tabs: {
      invoices: 'فواتير العملاء',
      deliveries: 'الشحنات',
      returns: 'المرتجعات',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة بيع', detail: 'إصدار فاتورة', to: '/sales/new' },
      { id: 'new-delivery', label: 'شحنة جديدة', detail: 'جدولة شحنة', to: '/deliveries' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'البضاعة',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  import_export: {
    sectionId: '/sales',
    title: 'التصدير والمبيعات',
    description: 'فواتير التصدير وأوامر العملاء الدوليين',
    tabs: {
      invoices: 'فواتير التصدير',
      orders: 'طلبات التصدير',
      shipping: 'الشحنات',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة تصدير', detail: 'إصدار فاتورة تصدير', to: '/sales/new' },
      { id: 'new-order', label: 'طلب تصدير', detail: 'تسجيل طلب', to: '/sales/orders' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'البضاعة التجارية',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  logistics: {
    sectionId: '/sales',
    title: 'الخدمات اللوجستية',
    description: 'بوالص الشحن، فواتير الخدمات، ومتابعة التسليم',
    tabs: {
      invoices: 'فواتير الخدمات',
      shipments: 'الشحنات',
      tracking: 'التتبع',
    },
    actions: [
      { id: 'new-shipment', label: 'شحنة جديدة', detail: 'تسجيل شحنة', to: '/deliveries' },
      { id: 'new-invoice', label: 'فاتورة خدمة', detail: 'إصدار فاتورة', to: '/sales/new' },
    ],
    defaultTab: 'shipments',
    fieldLabels: {
      product: 'خدمة الشحن',
      quantity: 'الوزن/الحجم',
      unit: 'كجم/م³',
    },
  },
  restaurant: {
    sectionId: '/restaurant/orders',
    title: 'طلبات المطعم',
    description: 'طلبات الصالة والتوصيل وفواتير الوجبات',
    tabs: {
      orders: 'طلبات الصالة',
      delivery: 'طلبات التوصيل',
      invoices: 'فواتير المبيعات',
    },
    actions: [
      { id: 'new-order', label: 'طلب جديد', detail: 'فتح طلب على طاولة', to: '/restaurant/orders' },
      { id: 'new-pos', label: 'كاشير سريع', detail: 'إصدار فاتورة مباشرة', to: '/restaurant/pos' },
    ],
    defaultTab: 'orders',
    fieldLabels: {
      product: 'الصنف من المنيو',
      quantity: 'الكمية',
      unit: 'الطبق',
    },
  },
  generic: {
    sectionId: '/sales',
    title: 'المبيعات',
    description: 'فواتير البيع وأوامر العملاء',
    tabs: {
      invoices: 'فواتير البيع',
      orders: 'طلبات العملاء',
      returns: 'المرتجعات',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة بيع', detail: 'إصدار فاتورة', to: '/sales/new' },
    ],
    defaultTab: 'invoices',
  },
};

/**
 * Purchases section customizations per activity.
 */
const PURCHASES_SECTION_SPECS: Record<ActivityDashboardKind, ActivitySectionSpec> = {
  ceramics: {
    sectionId: '/purchases',
    title: 'مشتريات السيراميك',
    description: 'توريد البلاط والسيراميك من الموردين',
    tabs: {
      invoices: 'فواتير المشتريات',
      orders: 'أوامر الشراء',
      returns: 'المرتجعات',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة شراء', detail: 'تسجيل فاتورة مورد', to: '/purchases/new' },
      { id: 'new-order', label: 'أمر شراء', detail: 'إصدار أمر شراء', to: '/purchases/orders' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'التصميم والفرز',
      quantity: 'المساحة (م²)',
      unit: 'الكرتونة',
    },
  },
  hospitality: {
    sectionId: '/purchases',
    title: 'مشتريات التشغيل',
    description: 'مستلزمات التشغيل والمرافق والخدمات',
    tabs: {
      invoices: 'فواتير المشتريات',
      orders: 'أوامر الشراء',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة شراء', detail: 'تسجيل فاتورة', to: '/purchases/new' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'المستلزمات',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  education: {
    sectionId: '/purchases',
    title: 'مشتريات المؤسسة',
    description: 'مستلزمات تعليمية ومكتبية',
    tabs: {
      invoices: 'فواتير المشتريات',
      orders: 'أوامر الشراء',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة شراء', detail: 'تسجيل فاتورة', to: '/purchases/new' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'المستلزمات',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  workshop: {
    sectionId: '/purchases',
    title: 'مشتريات القطع',
    description: 'توريد قطع الغيار ومستلزمات الورشة',
    tabs: {
      invoices: 'فواتير القطع',
      orders: 'أوامر الشراء',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة قطع', detail: 'تسجيل فاتورة', to: '/purchases/new' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'القطعة أو المستلزم',
      quantity: 'الكمية',
      unit: 'القطعة',
    },
  },
  manufacturing: {
    sectionId: '/purchases',
    title: 'مشتريات المواد',
    description: 'توريد المواد الخام ومستلزمات الإنتاج',
    tabs: {
      invoices: 'فواتير المواد',
      orders: 'أوامر الشراء',
      raw: 'المواد الخام',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة خامات', detail: 'تسجيل فاتورة', to: '/purchases/new' },
      { id: 'new-order', label: 'أمر شراء', detail: 'إصدار أمر', to: '/purchases/orders' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'المادة الخام',
      quantity: 'الوزن/الكمية',
      unit: 'كجم/وحدة',
    },
  },
  construction: {
    sectionId: '/purchases',
    title: 'مشتريات المواد',
    description: 'توريد مواد البناء والمعدات من الموردين',
    tabs: {
      invoices: 'فواتير المواد',
      orders: 'أوامر الشراء',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة مواد', detail: 'تسجيل فاتورة', to: '/purchases/new' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'مادة البناء',
      quantity: 'الوزن/الطول',
      unit: 'طن/متر',
    },
  },
  professional: {
    sectionId: '/purchases',
    title: 'مشتريات المكتب',
    description: 'مستلزمات المكتب والخدمات',
    tabs: {
      invoices: 'فواتير المشتريات',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة شراء', detail: 'تسجيل فاتورة', to: '/purchases/new' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'المستلزمات',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  retail: {
    sectionId: '/purchases',
    title: 'مشتريات البضاعة',
    description: 'توريد البضاعة من الموردين',
    tabs: {
      invoices: 'فواتير المشتريات',
      orders: 'أوامر الشراء',
      returns: 'المرتجعات',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة شراء', detail: 'تسجيل فاتورة', to: '/purchases/new' },
      { id: 'new-order', label: 'أمر شراء', detail: 'إصدار أمر', to: '/purchases/orders' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'المنتج',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  distribution: {
    sectionId: '/purchases',
    title: 'المشتريات',
    description: 'فواتير الموردين',
    tabs: {
      invoices: 'فواتير المشتريات',
      orders: 'أوامر الشراء',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة شراء', detail: 'تسجيل فاتورة', to: '/purchases/new' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'البضاعة',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  import_export: {
    sectionId: '/purchases',
    title: 'الاستيراد والمشتريات',
    description: 'أوامر الشراء الدولية، الشحن، ومستندات الاستيراد',
    tabs: {
      invoices: 'فواتير الاستيراد',
      orders: 'أوامر الشراء',
      shipping: 'الشحنات',
      customs: 'الجمارك',
    },
    actions: [
      { id: 'new-order', label: 'أمر استيراد', detail: 'إصدار أمر شراء دولي', to: '/purchases/orders' },
    ],
    defaultTab: 'orders',
    fieldLabels: {
      product: 'البضاعة المستوردة',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  logistics: {
    sectionId: '/purchases',
    title: 'مشتريات التشغيل',
    description: 'مستلزمات التشغيل وقطع الغيار',
    tabs: {
      invoices: 'فواتير المشتريات',
      orders: 'أوامر الشراء',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة شراء', detail: 'تسجيل فاتورة', to: '/purchases/new' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'المستلزمات',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  restaurant: {
    sectionId: '/purchases',
    title: 'مشتريات المطبخ',
    description: 'توريد المكونات والأصناف لمخزن المطبخ',
    tabs: {
      invoices: 'فواتير المشتريات',
      orders: 'أوامر الشراء',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة مشتريات', detail: 'تسجيل فاتورة مورد', to: '/purchases/new' },
    ],
    defaultTab: 'invoices',
    fieldLabels: {
      product: 'المكوّن أو الصنف',
      quantity: 'الكمية',
      unit: 'الوحدة',
    },
  },
  generic: {
    sectionId: '/purchases',
    title: 'المشتريات',
    description: 'توريد البضاعة والخدمات من الموردين',
    tabs: {
      invoices: 'فواتير المشتريات',
      orders: 'أوامر الشراء',
      suppliers: 'الموردين',
    },
    actions: [
      { id: 'new-invoice', label: 'فاتورة شراء', detail: 'تسجيل فاتورة', to: '/purchases/new' },
    ],
    defaultTab: 'invoices',
  },
};

/**
 * HR section customizations per activity.
 */
const HR_SECTION_SPECS: Record<ActivityDashboardKind, ActivitySectionSpec> = {
  ceramics: {
    sectionId: '/hr',
    title: 'فريق العمل',
    description: 'الموظفون والورديات والرواتب',
    tabs: {
      employees: 'الموظفون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
      commissions: 'العمولات',
    },
    actions: [
      { id: 'new-employee', label: 'موظف جديد', detail: 'تسجيل موظف', to: '/employees/new' },
      { id: 'attendance', label: 'تسجيل حضور', detail: 'تسجيل يومي', to: '/employees/attendance' },
    ],
    defaultTab: 'employees',
    fieldLabels: {
      employee: 'الموظف',
      position: 'المسمى الوظيفي',
    },
  },
  hospitality: {
    sectionId: '/hr',
    title: 'فريق العمل',
    description: 'الموظفون والورديات والرواتب',
    tabs: {
      employees: 'الموظفون',
      attendance: 'الحضور',
      shifts: 'الورديات',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-employee', label: 'موظف جديد', detail: 'تسجيل موظف', to: '/employees/new' },
      { id: 'attendance', label: 'تسجيل حضور', detail: 'تسجيل يومي', to: '/employees/attendance' },
    ],
    defaultTab: 'employees',
    fieldLabels: {
      employee: 'الموظف',
      position: 'المسمى الوظيفي',
    },
  },
  education: {
    sectionId: '/hr',
    title: 'الكادر التعليمي',
    description: 'المعلمون والموظفون والرواتب',
    tabs: {
      teachers: 'المعلمون',
      staff: 'الموظفون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-teacher', label: 'معلم جديد', detail: 'تسجيل معلم', to: '/employees/new' },
      { id: 'attendance', label: 'تسجيل حضور', detail: 'تسجيل يومي', to: '/employees/attendance' },
    ],
    defaultTab: 'teachers',
    fieldLabels: {
      employee: 'المعلم/الموظف',
      position: 'المادة/المسمى',
    },
  },
  workshop: {
    sectionId: '/hr',
    title: 'الفنيون والموظفون',
    description: 'الفنيون والمشغلون والورديات والرواتب',
    tabs: {
      technicians: 'الفنيون',
      staff: 'الموظفون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-technician', label: 'فني جديد', detail: 'تسجيل فني', to: '/employees/new' },
      { id: 'attendance', label: 'تسجيل حضور', detail: 'تسجيل يومي', to: '/employees/attendance' },
    ],
    defaultTab: 'technicians',
    fieldLabels: {
      employee: 'الفني/الموظف',
      position: 'التخصص',
    },
  },
  manufacturing: {
    sectionId: '/hr',
    title: 'عمال الإنتاج',
    description: 'عمال الإنتاج والفنيون والرواتب',
    tabs: {
      workers: 'العمال',
      technicians: 'الفنيون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-worker', label: 'عامل جديد', detail: 'تسجيل عامل', to: '/employees/new' },
      { id: 'attendance', label: 'تسجيل حضور', detail: 'تسجيل يومي', to: '/employees/attendance' },
    ],
    defaultTab: 'workers',
    fieldLabels: {
      employee: 'العامل/الفني',
      position: 'الوظيفة',
    },
  },
  construction: {
    sectionId: '/hr',
    title: 'العمالة والموظفون',
    description: 'العمالة الفنية والإدارية والرواتب',
    tabs: {
      workers: 'العمالة',
      staff: 'الموظفون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-worker', label: 'عامل جديد', detail: 'تسجيل عامل', to: '/employees/new' },
      { id: 'attendance', label: 'تسجيل حضور', detail: 'تسجيل يومي', to: '/employees/attendance' },
    ],
    defaultTab: 'workers',
    fieldLabels: {
      employee: 'العامل/الموظف',
      position: 'المهنة',
    },
  },
  professional: {
    sectionId: '/hr',
    title: 'الموظفون',
    description: 'الموظفون والرواتب والمهام',
    tabs: {
      employees: 'الموظفون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-employee', label: 'موظف جديد', detail: 'تسجيل موظف', to: '/employees/new' },
    ],
    defaultTab: 'employees',
    fieldLabels: {
      employee: 'الموظف',
      position: 'المسمى الوظيفي',
    },
  },
  retail: {
    sectionId: '/hr',
    title: 'فريق العمل',
    description: 'البائعون والموظفون والورديات والرواتب',
    tabs: {
      employees: 'الموظفون',
      attendance: 'الحضور',
      shifts: 'الورديات',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-employee', label: 'موظف جديد', detail: 'تسجيل موظف', to: '/employees/new' },
      { id: 'attendance', label: 'تسجيل حضور', detail: 'تسجيل يومي', to: '/employees/attendance' },
    ],
    defaultTab: 'employees',
    fieldLabels: {
      employee: 'الموظف',
      position: 'المسمى الوظيفي',
    },
  },
  distribution: {
    sectionId: '/hr',
    title: 'فريق العمل',
    description: 'الموظفون والورديات والرواتب',
    tabs: {
      employees: 'الموظفون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-employee', label: 'موظف جديد', detail: 'تسجيل موظف', to: '/employees/new' },
    ],
    defaultTab: 'employees',
    fieldLabels: {
      employee: 'الموظف',
      position: 'المسمى الوظيفي',
    },
  },
  import_export: {
    sectionId: '/hr',
    title: 'فريق العمليات',
    description: 'المشغلون والمخلصون والموظفون والرواتب',
    tabs: {
      employees: 'الموظفون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-employee', label: 'موظف جديد', detail: 'تسجيل موظف', to: '/employees/new' },
    ],
    defaultTab: 'employees',
    fieldLabels: {
      employee: 'الموظف',
      position: 'المسمى الوظيفي',
    },
  },
  logistics: {
    sectionId: '/hr',
    title: 'السائقون والموظفون',
    description: 'السائقون والمشغلون والورديات والرواتب',
    tabs: {
      drivers: 'السائقون',
      staff: 'الموظفون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-driver', label: 'سائق جديد', detail: 'تسجيل سائق', to: '/employees/new' },
      { id: 'attendance', label: 'تسجيل حضور', detail: 'تسجيل يومي', to: '/employees/attendance' },
    ],
    defaultTab: 'drivers',
    fieldLabels: {
      employee: 'السائق/الموظف',
      position: 'المسمى الوظيفي',
    },
  },
  restaurant: {
    sectionId: '/hr',
    title: 'فريق المطعم',
    description: 'النُدُل والمطبخ والورديات والرواتب',
    tabs: {
      employees: 'الموظفون',
      attendance: 'الحضور',
      shifts: 'الورديات',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-employee', label: 'موظف جديد', detail: 'تسجيل موظف', to: '/employees/new' },
      { id: 'attendance', label: 'تسجيل حضور', detail: 'تسجيل يومي', to: '/employees/attendance' },
    ],
    defaultTab: 'employees',
    fieldLabels: {
      employee: 'الموظف',
      position: 'المسمى الوظيفي',
    },
  },
  generic: {
    sectionId: '/hr',
    title: 'فريق العمل',
    description: 'الموظفون والورديات والرواتب',
    tabs: {
      employees: 'الموظفون',
      attendance: 'الحضور',
      payroll: 'الرواتب',
    },
    actions: [
      { id: 'new-employee', label: 'موظف جديد', detail: 'تسجيل موظف', to: '/employees/new' },
    ],
    defaultTab: 'employees',
  },
};

/**
 * All section specs indexed by section path.
 */
const SECTION_SPECS: Record<string, Record<ActivityDashboardKind, ActivitySectionSpec>> = {
  '/sales': SALES_SECTION_SPECS,
  '/purchases': PURCHASES_SECTION_SPECS,
  '/hr': HR_SECTION_SPECS,
};

/**
 * Gets the section specification for a given section path and business type.
 */
export function getActivitySectionSpec(
  sectionPath: string,
  businessType?: string,
): ActivitySectionSpec | undefined {
  const type = businessType ?? (() => {
    // Lazy import to avoid circular dependency
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getEffectiveBusinessType } = require('../services/domains/config/BusinessTypeService');
    return getEffectiveBusinessType();
  })();
  const kind = getActivityDashboardKind(type);
  return SECTION_SPECS[sectionPath]?.[kind];
}

/**
 * Gets all section specs for the current business type.
 */
export function getAllActivitySectionSpecs(businessType?: string): ActivitySectionSpec[] {
  const type = businessType ?? (() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getEffectiveBusinessType } = require('../services/domains/config/BusinessTypeService');
    return getEffectiveBusinessType();
  })();
  const kind = getActivityDashboardKind(type);
  const specs: ActivitySectionSpec[] = [];
  for (const sectionPath of Object.keys(SECTION_SPECS)) {
    const spec = SECTION_SPECS[sectionPath]?.[kind];
    if (spec) {
      specs.push(spec);
    }
  }
  return specs;
}
