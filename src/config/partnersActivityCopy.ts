/**
 * Partners/accounting wording that adapts to the selected business activity.
 * Resolution: activity override → family fallback → PARTNERS_DEFAULT_COPY.
 */
import { getEffectiveBusinessType } from '../services/domains/config/BusinessTypeService';
import { BUSINESS_ACTIVITY_CATALOG } from './businessProfiles';
import { useTheme } from '../contexts/useTheme';
import { useMemo } from 'react';

export interface PartnersActivityCopy {
  partnerSingular: string;
  partnerObj: string;
  partnerPlural: string;
  companyNoun: string;
  refreshLabel: string;
  exportLabel: string;
  distributeLabel: string;
  addPartnerLabel: string;
  statActivePartners: string;
  statCapital: string;
  statProfitsDue: string;
  statLoansDue: string;
  statDrawings: string;
  statNetBalance: string;
  tabStatement: string;
  tabOverview: string;
  tabDistributions: string;
  searchPlaceholder: string;
  loadingLabel: string;
  emptySearch: string;
  emptyPartners: string;
  addFirstLabel: string;
  activeLabel: string;
  inactiveLabel: string;
  ownershipTagTemplate: string;
  choosePartner: string;
  printTitle: string;
  inactiveBadge: string;
  noPhone: string;
  ownershipPercentLabel: string;
  addTxnAria: string;
  recordOperation: string;
  editLabel: string;
  printStatementLabel: string;
  sAgreedCapital: string;
  sActualContrib: string;
  sRemainingCapital: string;
  sCapitalWithdrawals: string;
  sNetBalance: string;
  sProfitsDue: string;
  sProfitsPaid: string;
  sNetLoans: string;
  sPersonalDrawings: string;
  capitalHistoryTitle: string;
  noCapitalChanges: string;
  colDate: string;
  colType: string;
  colFrom: string;
  colTo: string;
  colReason: string;
  colRecordedBy: string;
  typeOwnership: string;
  typeProfitShare: string;
  typeCapital: string;
  balanceNoteTemplate: string;
  expensesNoteTemplate: string;
  adjustmentsNoteTemplate: string;
  fromDate: string;
  toDate: string;
  txnType: string;
  allTransactions: string;
  searchDesc: string;
  clearFilters: string;
  detailTitle: string;
  inflowLabel: string;
  outflowLabel: string;
  txnCountTemplate: string;
  openingBalance: string;
  closingPeriod: string;
  refTag: string;
  attachmentTag: string;
  reversedTag: string;
  branchLabel: string;
  paymentMethodLabel: string;
  debitLabel: string;
  creditLabel: string;
  balanceLabel: string;
  journalNo: string;
  recordedByLabel: string;
  actionLabel: string;
  reverseLabel: string;
  emptyTxns: string;
  overviewTitle: string;
  activeTotalsNoteTemplate: string;
  reviewWarning: string;
  colPartner: string;
  colOwnership: string;
  colProfitShare: string;
  colCapital: string;
  colPaid: string;
  colRemaining: string;
  colContributions: string;
  colWithdrawals: string;
  colLoans: string;
  colProfitsDue: string;
  colProfitsPaid: string;
  colAdjustments: string;
  colNet: string;
  colStatus: string;
  grandTotal: string;
  emptyOverview: string;
  distTitle: string;
  batchCountTemplate: string;
  batchNo: string;
  partnersCount: string;
  totalDistributed: string;
  detailsLabel: string;
  hideLabel: string;
  showSharesLabel: string;
  emptyDist: string;
  sharesTitleTemplate: string;
}

export const partnersTpl = (template: string, vars: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? `{${key}}`));

export const PARTNERS_DEFAULT_COPY: PartnersActivityCopy = {
  partnerSingular: 'شريك',
  partnerObj: 'الشريك',
  partnerPlural: 'الشركاء',
  companyNoun: 'الشركة',
  refreshLabel: 'تحديث',
  exportLabel: 'تصدير CSV',
  distributeLabel: 'توزيع أرباح',
  addPartnerLabel: 'إضافة شريك',
  statActivePartners: 'الشركاء النشطون',
  statCapital: 'إجمالي رأس المال المساهم',
  statProfitsDue: 'أرباح مستحقة غير موزعة',
  statLoansDue: 'قروض شركاء مستحقة',
  statDrawings: 'مسحوبات شخصية',
  statNetBalance: 'إجمالي صافي أرصدة الشركاء',
  tabStatement: 'كشف الحساب',
  tabOverview: 'أرصدة الشركاء',
  tabDistributions: 'سجل توزيع الأرباح',
  searchPlaceholder: 'ابحث عن شريك...',
  loadingLabel: 'جارٍ تحميل الشركاء...',
  emptySearch: 'لا توجد نتائج مطابقة.',
  emptyPartners: 'لم تتم إضافة شركاء بعد.',
  addFirstLabel: 'أضف أول شريك',
  activeLabel: 'نشط',
  inactiveLabel: 'غير نشط',
  ownershipTagTemplate: '{pct}% ملكية',
  choosePartner: 'اختر شريكًا لعرض حسابه وتفاصيل حركاته.',
  printTitle: 'كشف حساب الشريك',
  inactiveBadge: 'غير نشط',
  noPhone: 'بدون هاتف',
  ownershipPercentLabel: 'نسبة الملكية',
  addTxnAria: 'إضافة حركة للشريك',
  recordOperation: 'تسجيل عملية...',
  editLabel: 'تعديل',
  printStatementLabel: 'طباعة الكشف',
  sAgreedCapital: 'رأس المال المتفق عليه',
  sActualContrib: 'المساهمات الفعلية',
  sRemainingCapital: 'المتبقي من رأس المال',
  sCapitalWithdrawals: 'المسحوبات من رأس المال',
  sNetBalance: 'صافي رصيد الشريك',
  sProfitsDue: 'الأرباح المستحقة',
  sProfitsPaid: 'الأرباح المصروفة',
  sNetLoans: 'قروض الشريك الصافية',
  sPersonalDrawings: 'مسحوبات شخصية',
  capitalHistoryTitle: 'تاريخ رأس المال ونسب الشريك',
  noCapitalChanges: 'لا توجد تغييرات موثقة بعد.',
  colDate: 'التاريخ',
  colType: 'النوع',
  colFrom: 'من',
  colTo: 'إلى',
  colReason: 'السبب',
  colRecordedBy: 'سجله',
  typeOwnership: 'ملكية',
  typeProfitShare: 'توزيع أرباح',
  typeCapital: 'رأس المال',
  balanceNoteTemplate: 'الرصيد الموجب مستحق لـ{partner} على {company}، والرصيد السالب مستحق لـ{company} على {partner}.',
  expensesNoteTemplate: ' مصروفات دفعتها {company} عنه: {amount}.',
  adjustmentsNoteTemplate: ' صافي التسويات: {amount}.',
  fromDate: 'من تاريخ',
  toDate: 'إلى تاريخ',
  txnType: 'نوع العملية',
  allTransactions: 'كل الحركات',
  searchDesc: 'بحث في البيان',
  clearFilters: 'مسح',
  detailTitle: 'كشف حساب تفصيلي',
  inflowLabel: 'وارد',
  outflowLabel: 'صادر',
  txnCountTemplate: '{n} عملية',
  openingBalance: 'رصيد افتتاحي',
  closingPeriod: 'الرصيد الختامي للفترة',
  refTag: 'مرجع',
  attachmentTag: 'إثبات',
  reversedTag: 'تم عكسها لاحقًا',
  branchLabel: 'الفرع',
  paymentMethodLabel: 'طريقة الدفع',
  debitLabel: 'مدين',
  creditLabel: 'دائن',
  balanceLabel: 'الرصيد',
  journalNo: 'رقم القيد',
  recordedByLabel: 'سجلها',
  actionLabel: 'إجراء',
  reverseLabel: 'عكس',
  emptyTxns: 'لا توجد حركات مطابقة للفلاتر الحالية.',
  overviewTitle: 'أرصدة جميع الشركاء',
  activeTotalsNoteTemplate: 'الملكية النشطة: {ownership}% · مشاركة الأرباح النشطة: {profit}%.',
  reviewWarning: 'راجع مجموع نسب الملكية ومشاركة الأرباح',
  colPartner: 'الشريك',
  colOwnership: 'الملكية',
  colProfitShare: 'الأرباح %',
  colCapital: 'رأس المال',
  colPaid: 'المسدد',
  colRemaining: 'المتبقي',
  colContributions: 'المساهمات',
  colWithdrawals: 'المسحوبات',
  colLoans: 'القروض',
  colProfitsDue: 'الأرباح المستحقة',
  colProfitsPaid: 'المصروفة',
  colAdjustments: 'التسويات',
  colNet: 'صافي الرصيد',
  colStatus: 'الحالة',
  grandTotal: 'الإجمالي',
  emptyOverview: 'لا توجد بيانات شركاء.',
  distTitle: 'سجل توزيعات الأرباح',
  batchCountTemplate: '{n} دفعة',
  batchNo: 'رقم الدفعة',
  partnersCount: 'عدد الشركاء',
  totalDistributed: 'إجمالي الموزع',
  detailsLabel: 'التفاصيل',
  hideLabel: 'إخفاء',
  showSharesLabel: 'عرض الحصص',
  emptyDist: 'لم يتم توزيع أرباح بعد.',
  sharesTitleTemplate: 'حصص الدفعة {id}',
};

type PartnersCopyOverrides = Partial<PartnersActivityCopy>;

const base = (overrides: PartnersCopyOverrides): PartnersActivityCopy => ({ ...PARTNERS_DEFAULT_COPY, ...overrides });

export const PARTNERS_FAMILY_COPY: Record<string, PartnersCopyOverrides> = {
  retail: {},
  manufacturing: {},
  food_service: {},
  professional_services: {},
};

export const PARTNERS_ACTIVITY_COPY: Record<string, PartnersCopyOverrides> = {
  ceramics: {},
  showroom: {},
  manufacturing: {
    partnerSingular: 'مساهم',
    partnerObj: 'المساهم',
    partnerPlural: 'المساهمون',
    companyNoun: 'المؤسسة',
    statActivePartners: 'المساهمون النشطون',
    statNetBalance: 'إجمالي صافي أرصدة المساهمين',
    tabOverview: 'أرصدة المساهمين',
    searchPlaceholder: 'ابحث عن مساهم...',
    loadingLabel: 'جارٍ تحميل المساهمين...',
    emptyPartners: 'لم تتم إضافة مساهمين بعد.',
    addFirstLabel: 'أضف أول مساهم',
    choosePartner: 'اختر مساهمًا لعرض حسابه وتفاصيل حركاته.',
    printTitle: 'كشف حساب المساهم',
    sNetBalance: 'صافي رصيد المساهم',
    capitalHistoryTitle: 'تاريخ رأس المال ونسب المساهم',
    balanceNoteTemplate: 'الرصيد الموجب مستحق لـ{partner} على {company}، والرصيد السالب مستحق لـ{company} على {partner}.',
    overviewTitle: 'أرصدة جميع المساهمين',
    colPartner: 'المساهم',
    emptyOverview: 'لا توجد بيانات مساهمين.',
  },
  restaurant: {
    partnerSingular: 'شريك',
    partnerObj: 'الشريك',
    partnerPlural: 'الشركاء',
    companyNoun: 'المشروع',
    statLoansDue: 'قروض الشركاء مستحقة',
    balanceNoteTemplate: 'الرصيد الموجب مستحق لـ{partner} على {company}، والرصيد السالب مستحق لـ{company} على {partner}.',
    expensesNoteTemplate: ' مصروفات دفعها {company} عنه: {amount}.',
    printTitle: 'كشف حساب الشريك',
  },
  custom: {},
};

export function resolvePartnersActivityCopy(businessType: string, familyId?: string): PartnersActivityCopy {
  const family = familyId ? PARTNERS_FAMILY_COPY[familyId] : undefined;
  const activity = PARTNERS_ACTIVITY_COPY[businessType];
  let merged = base({});
  if (family) merged = { ...merged, ...family };
  if (activity) merged = { ...merged, ...activity };
  return merged;
}

export function usePartnersActivityCopy(): PartnersActivityCopy {
  useTheme();
  const businessType = getEffectiveBusinessType();
  return useMemo(() => {
    const activity = BUSINESS_ACTIVITY_CATALOG.find((item) => item.id === businessType);
    return resolvePartnersActivityCopy(businessType, activity?.familyId);
  }, [businessType]);
}
