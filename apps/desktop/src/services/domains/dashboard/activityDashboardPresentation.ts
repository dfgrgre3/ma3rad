import { getActivityDashboardKind, getActivityDisplayName } from '../../../config/activityDashboard';
import type {
  ActivityDashboardData,
  ActivityKpiCard,
  ActivityKpiGroup,
  ActivityListSection,
  ActivityProgress,
  ActivityTile,
} from './ActivityDashboardService';

/**
 * Activity-driven presentation layer for the activity dashboard panel.
 *
 * The builders in ActivityDashboardService produce kind-specific data; this
 * layer rewrites the Arabic labels/titles/empty texts so every selectable
 * activity reads as written for that activity (showroom vs ceramics vs
 * manufacturing vs restaurant vs custom) without changing the visual design.
 */

interface SectionCopy {
  title?: string;
  emptyText?: string;
}

interface KpiGroupCopy {
  title?: string;
  cards?: Record<string, string>;
  hideCards?: string[];
}

interface ActivityPresentation {
  tiles?: Record<string, string>;
  sections?: Record<string, SectionCopy>;
  /** Progress bars have no id — matched by their current label. */
  progress?: Record<string, string>;
  kpiGroups?: Record<string, KpiGroupCopy>;
}

const SHOWROOM: ActivityPresentation = {
  tiles: {
    today_sales: 'مبيعات المعرض اليوم',
    month_sales: 'مبيعات المعرض بالشهر',
    open_orders: 'طلبات المعرض المفتوحة',
    open_quotes: 'عروض أسعار المعرض',
    low_stock: 'أصناف المعرض منخفضة',
    receivables: 'ديون عملاء المعرض',
    payables: 'مستحقات موردي المعرض',
    net_profit: 'صافي ربح المعرض',
  },
  sections: {
    top_products: {
      title: 'أكثر أصناف المعرض مبيعًا (30 يوم)',
      emptyText: 'لا توجد مبيعات مسجلة للمعرض بعد.',
    },
    open_orders: {
      title: 'أحدث طلبات المعرض المفتوحة',
      emptyText: 'لا توجد طلبات مفتوحة بالمعرض.',
    },
    low_stock: {
      title: 'نواقص مخزون المعرض',
      emptyText: 'مخزون المعرض في مستوى آمن.',
    },
    expiry_lots: {
      title: 'دفعات قاربت على الانتهاء',
      emptyText: 'لا توجد دفعات قريبة من الانتهاء.',
    },
  },
};

const CERAMICS: ActivityPresentation = {
  tiles: {
    open_quotes: 'عروض مساحات مفتوحة',
    showroom_m2: 'مخزون الصالة بالمتر',
    designs: 'تصاميم البلاط',
    skus: 'أصناف ومقاسات',
    service_orders: 'أوامر خدمة السيراميك',
    commissions: 'عمولات الشركاء',
    low_stock: 'نواقص تصاميم البلاط',
  },
  sections: {
    top_designs: { emptyText: 'لا توجد مبيعات بلاط مسجلة بعد.' },
    area_quotes: { emptyText: 'لا توجد عروض مساحات مفتوحة.' },
    service_orders: {
      title: 'أوامر خدمة البلاط الجارية',
      emptyText: 'لا توجد أوامر خدمة جارية.',
    },
    commissions: {
      title: 'عمولات شركاء السيراميك المعلقة',
      emptyText: 'لا توجد عمولات معلقة.',
    },
  },
};

const MANUFACTURING: ActivityPresentation = {
  tiles: {
    planned: 'أوامر إنتاج مخططة',
    released: 'أوامر إنتاج محررة',
    in_progress: 'أوامر قيد التنفيذ',
    completed_month: 'أوامر مكتملة هذا الشهر',
    wip: 'قيمة تحت التصنيع',
    today_purchases: 'توريدات الخامات اليوم',
    low_stock: 'نواقص الخامات',
    bom_alerts: 'خامات حرجة (BOM)',
    purchase_suggestions: 'خامات مطلوبة للشراء',
    efficiency: 'كفاءة مراكز العمل',
  },
  sections: {
    orders: {
      title: 'أحدث أوامر الإنتاج',
      emptyText: 'لا توجد أوامر إنتاج.',
    },
    floor: {
      title: 'أوامر قيد التنفيذ على الأرضية',
      emptyText: 'لا توجد أوامر على الأرضية.',
    },
    purchase_suggestions: {
      title: 'اقتراحات شراء الخامات',
      emptyText: 'لا توجد خامات ناقصة.',
    },
    bom_alerts: {
      title: 'خامات تحت حد الطلب (BOM)',
      emptyText: 'جميع الخامات فوق حدود الطلب.',
    },
    wip_orders: {
      title: 'أوامر تحت التصنيع',
      emptyText: 'لا توجد أوامر WIP.',
    },
  },
  kpiGroups: {
    // Manufacturing hides the sales cycle; keep only purchasing/supplier cards.
    sales_purchasing: {
      title: 'المشتريات والتوريدات',
      hideCards: ['total_sales', 'sales_orders', 'overdue_orders'],
      cards: {
        total_purchases: 'إجمالي التوريدات',
        pending_purchase_orders: 'أوامر شراء معلقة',
        supplier_dues: 'مستحقات الموردين',
      },
    },
  },
};

const RESTAURANT: ActivityPresentation = {
  progress: {
    'هامش الربح': 'هامش ربح المطعم',
  },
  kpiGroups: {
    floor: {
      cards: {
        open_orders: 'طلبات مفتوحة',
        occupied_tables: 'طاولات مشغولة',
        bill_requests: 'طلبات فاتورة',
        late_kitchen: 'أصناف متأخرة بالمطبخ',
        waiting_guests: 'ضيوف في الانتظار',
        reservations_today: 'حجوزات اليوم',
      },
    },
    revenue: {
      cards: {
        today_revenue: 'إيراد اليوم',
        today_orders: 'طلبات مفوترة',
        avg_ticket: 'متوسط الفاتورة',
        net_profit_month: 'صافي ربح الشهر',
      },
    },
    kitchen_stock: {
      cards: {
        low_stock: 'مكونات تحت حد الطلب',
        out_of_stock: 'مكونات نفدت',
        today_purchases: 'مشتريات الخامات اليوم',
        payables: 'مستحقات الموردين',
      },
    },
  },
  sections: {
    open_orders: {
      title: 'الطلبات المفتوحة الآن',
      emptyText: 'لا توجد طلبات مفتوحة.',
    },
    top_dishes: {
      title: 'الوجبات الأكثر طلبًا اليوم',
      emptyText: 'لا توجد مبيعات وجبات اليوم.',
    },
    reservations: {
      title: 'حجوزات اليوم',
      emptyText: 'لا توجد حجوزات اليوم.',
    },
    kitchen_low_stock: {
      title: 'مكونات تحتاج إعادة طلب',
      emptyText: 'مخزن المطبخ بمستوى آمن.',
    },
  },
};

function customPresentation(activityName: string): ActivityPresentation {
  const name = activityName.trim() || 'النشاط';
  return {
    tiles: {
      today_sales: `مبيعات ${name} اليوم`,
      month_sales: `مبيعات ${name} بالشهر`,
      net_profit: `صافي ربح ${name}`,
      receivables: `ديون عملاء ${name}`,
      today_purchases: 'مشتريات اليوم',
      payables: 'مستحقات الموردين',
      out_of_stock: 'أصناف نافدة',
      inventory_sale: 'قيمة المخزون',
      avg_order: 'متوسط الفاتورة',
      urgent_debts: 'ديون متأخرة',
      overdue_debts: 'ديون متأخرة',
      month_expenses: 'مصروفات الشهر',
      open_orders: 'طلبات مفتوحة',
      open_quotes: 'عروض أسعار مفتوحة',
      low_stock_ops: 'أصناف تحت الحد الأدنى',
      active_projects: 'مشاريع نشطة',
      contract_total: 'قيمة العقود',
      top_customer: 'أعلى عميل',
    },
    sections: {
      top_products: {
        title: `أكثر أصناف ${name} طلبًا`,
        emptyText: `لا توجد مبيعات ${name} مسجلة بعد.`,
      },
      top_customers: {
        title: `أفضل عملاء ${name}`,
        emptyText: `لا توجد بيانات عملاء ${name} بعد.`,
      },
      recent_activity: {
        title: `آخر نشاطات ${name}`,
        emptyText: 'لا توجد حركات حديثة.',
      },
      open_orders: {
        title: `أحدث طلبات ${name} المفتوحة`,
        emptyText: `لا توجد طلبات مفتوحة في ${name}.`,
      },
      low_stock: {
        title: `نواقص مخزون ${name}`,
        emptyText: `مخزون ${name} في مستوى آمن.`,
      },
      projects: {
        title: `مشاريع ${name} الجارية`,
        emptyText: `لا توجد مشاريع مسجلة في ${name}.`,
      },
      debt_aging: {
        title: `أعمار ديون عملاء ${name}`,
        emptyText: 'لا توجد ديون قائمة.',
      },
      top_debtors: {
        title: `أكبر مدينين ${name}`,
        emptyText: 'لا توجد ديون قائمة.',
      },
      expense_categories: {
        title: `مصروفات ${name} حسب الفئة`,
        emptyText: 'لا توجد مصروفات مسجلة.',
      },
      payment_methods: {
        title: `تحصيلات ${name} حسب وسيلة الدفع`,
        emptyText: 'لا توجد تحصيلات مسجلة.',
      },
    },
    progress: {
      'نمو المبيعات عن الشهر السابق': 'نمو الإيرادات عن الشهر السابق',
      'نسبة الديون المتأخرة': 'نسبة الذمم المتأخرة',
    },
  };
}

const PRESENTATION_BY_ACTIVITY: Record<string, ActivityPresentation | ((name: string) => ActivityPresentation)> = {
  ceramics: CERAMICS,
  showroom: SHOWROOM,
  manufacturing: MANUFACTURING,
  restaurant: RESTAURANT,
  custom: customPresentation,
};

function presentationFor(businessType: string): ActivityPresentation | null {
  const entry = PRESENTATION_BY_ACTIVITY[businessType];
  if (!entry) return null;
  return typeof entry === 'function' ? entry(getActivityDisplayName(businessType)) : entry;
}

function applyTiles(tiles: ActivityTile[], copy?: Record<string, string>): ActivityTile[] {
  if (!copy) return tiles;
  return tiles.map((tile) => (copy[tile.id] ? { ...tile, label: copy[tile.id] } : tile));
}

function applySections(sections: ActivityListSection[], copy?: Record<string, SectionCopy>): ActivityListSection[] {
  if (!copy) return sections;
  return sections.map((section) => {
    const c = copy[section.id];
    if (!c) return section;
    return {
      ...section,
      title: c.title ?? section.title,
      emptyText: c.emptyText ?? section.emptyText,
    };
  });
}

function applyProgress(progress: ActivityProgress[], copy?: Record<string, string>): ActivityProgress[] {
  if (!copy) return progress;
  return progress.map((p) => (copy[p.label] ? { ...p, label: copy[p.label] } : p));
}

function applyKpiCard(card: ActivityKpiCard, copy?: string): ActivityKpiCard {
  return copy ? { ...card, label: copy } : card;
}

function applyKpiGroups(groups: ActivityKpiGroup[] | undefined, copy?: Record<string, KpiGroupCopy>): ActivityKpiGroup[] | undefined {
  if (!groups?.length || !copy) return groups;
  return groups
    .map((group) => {
      const c = copy[group.id];
      if (!c) return group;
      const cards = (group.cards ?? [])
        .filter((card) => !c.hideCards?.includes(card.id))
        .map((card) => applyKpiCard(card, c.cards?.[card.id]));
      return { ...group, title: c.title ?? group.title, cards };
    })
    .filter((group) => group.cards.length > 0);
}

/** Rewrites activity-dashboard copy for the selected activity. */
export function applyActivityDashboardPresentation(
  data: ActivityDashboardData,
  businessType: string,
): ActivityDashboardData {
  const kind = getActivityDashboardKind(businessType);
  const copy = presentationFor(businessType);
  if (!copy) return { ...data, kind };

  return {
    ...data,
    kind,
    tiles: applyTiles(data.tiles, copy.tiles),
    progress: applyProgress(data.progress, copy.progress),
    sections: applySections(data.sections, copy.sections),
    kpiGroups: applyKpiGroups(data.kpiGroups, copy.kpiGroups),
  };
}
