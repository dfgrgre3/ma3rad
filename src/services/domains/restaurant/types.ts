export type RestaurantServiceMode =
  | 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'COUNTER'
  | 'PICKUP' | 'DRIVE_THRU' | 'CURBSIDE' | 'ROOM_SERVICE' | 'CATERING' | 'QR';

/** Per-order-type detail fields (pickup time, vehicle, room, catering event…). */
export interface RestaurantOrderTypeDetails {
  scheduledAt: string | null;
  vehicleInfo: string | null;
  roomNumber: string | null;
  eventGuests: number | null;
  depositMinor: number;
  /** Packaging fee billed with the order (minor units). */
  packagingFeeMinor: number;
  packagingNotes: string | null;
  deliveryInstructions: string | null;
  readyStatus: 'PREPARING' | 'READY' | 'HANDED_OVER';
}
export type RestaurantOrderStatus = 'OPEN' | 'BILLED' | 'CANCELLED';
export type RestaurantKitchenStatus = 'NEW' | 'PREPARING' | 'READY' | 'SERVED' | 'VOID';
export type RestaurantReservationStatus = 'PENDING' | 'CONFIRMED' | 'SEATED' | 'CANCELLED' | 'NO_SHOW';
export type RestaurantWaitlistStatus = 'WAITING' | 'NOTIFIED' | 'SEATED' | 'CANCELLED';
export type RestaurantDeliveryStatus = 'NEW' | 'ACCEPTED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'FAILED' | 'CANCELLED';
export type RestaurantExternalStatus = 'NEW' | 'ACCEPTED' | 'REJECTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
export type RestaurantTableShape = 'SQUARE' | 'ROUND' | 'RECTANGLE';
export type RestaurantOrderChannel = 'POS' | 'QR' | 'EXTERNAL';

export interface RestaurantSection {
  id: string;
  branchId: string;
  name: string;
  color: string | null;
  sortOrder: number;
  isActive: boolean;
}

export type RestaurantTableBoardStatus =
  | 'AVAILABLE' | 'OCCUPIED' | 'RESERVED' | 'WAITING_CLEANING' | 'CLEANING' | 'BLOCKED' | 'OUT_OF_SERVICE';

export interface RestaurantTableBoardEntry extends RestaurantTable {
  status: RestaurantTableBoardStatus;
  cleaningStartedAt: string | null;
  order: { id: string; orderNumber: string; totalMinor: number; seatedAt: string; waiterName: string | null; itemsCount: number } | null;
  nextReservation: { id: string; customerName: string; guestsCount: number; time: string; phone: string | null } | null;
}

export interface RestaurantTable {
  id: string;
  branchId: string;
  sectionId: string | null;
  sectionName: string | null;
  tableNumber: number;
  label: string | null;
  capacity: number;
  shape: RestaurantTableShape;
  posX: number | null;
  posY: number | null;
  waiterName: string | null;
  needsCleaning: boolean;
  isActive: boolean;
  occupied: boolean;
  billRequested: boolean;
  qrToken: string | null;
  /** NORMAL | CLOSED (not available for service) | MANAGER (needs manager attention). */
  tableState: 'NORMAL' | 'CLOSED' | 'MANAGER';
  stateReason: string | null;
  /** Set when this table was created by splitting another table. */
  parentTableId: string | null;
}

export interface RestaurantMenuCategory {
  /** True when the category belongs to no specific branch (shown everywhere). */
  allBranches: boolean;
  /** Owning branch plus extra branches that show this category (empty when allBranches). */
  visibleBranchIds: string[];
  id: string;
  branchId: string | null;
  name: string;
  nameEn: string | null;
  imagePath: string | null;
  icon: string | null;
  sortOrder: number;
  isActive: boolean;
  availableFrom: string | null;
  availableUntil: string | null;
}

export interface RestaurantStation {
  id: string;
  branchId: string;
  name: string;
  printerTarget: string | null;
  sortOrder: number;
  isActive: boolean;
}

export type ModifierRuleType = 'CONFLICT' | 'REQUIRES' | 'REQUIRES_SIZE';
/** Rule on a modifier, referencing other options / sizes of the same item by name. */
export interface ModifierRule {
  type: ModifierRuleType;
  /** CONFLICT / REQUIRES: the other modifier's name. */
  targetName?: string;
  /** REQUIRES_SIZE: sizes that allow this modifier. */
  sizeNames?: string[];
}
export type TemperatureCode = 'HOT' | 'ICED' | 'EXTRA_HOT' | 'ROOM';

export interface RestaurantModifier {
  /** Pre-selected when the item opens in the POS. */
  isDefault?: boolean;
  rules?: ModifierRule[];
  id: string;
  groupId: string;
  name: string;
  priceMinor: number;
  sortOrder: number;
  isActive: boolean;
  recipeItems?: Array<{
    productId: string;
    productName: string;
    quantity: number;
    unit: string | null;
    wastePercent: number;
    unitCost: number;
  }>;
}

export interface RestaurantModifierGroup {
  id: string;
  branchId: string;
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  /** The first N selections in this group are free of charge (0 = none). */
  freeSelectCount: number;
  sortOrder: number;
  isActive: boolean;
  modifiers: RestaurantModifier[];
}

export interface RestaurantMenuSize {
  id: string;
  menuItemId: string;
  name: string;
  /** Effective selling price in the current branch (major units). */
  price: number;
  /** Size price before any branch override. */
  basePrice: number;
  sku: string | null;
  volumeMl: number | null;
  isAvailable: boolean;
  isDefault: boolean;
  sortOrder: number;
  prepInstructions?: string | null;
}

export interface RestaurantBranchPrice {
  branchId: string;
  /** null = the item's base price, otherwise the size this price applies to. */
  sizeId: string | null;
  price: number;
}

/** An ingredient the customer may ask to leave out; productId links it to stock. */
export interface RestaurantExclusion {
  id?: string;
  name: string;
  productId?: string | null;
}

export interface RestaurantMenuItem {
  /** Selling this item needs a manager's approval (non-admin cashiers). */
  requiresApproval?: boolean;
  exclusions?: RestaurantExclusion[];
  productNameEn?: string | null;
  /** Alternative names the cashier can search by. */
  aliases?: string[];
  /** Short code typed by the cashier. */
  shortcut?: string | null;
  temperatureOptions?: TemperatureCode[];
  defaultTemperature?: TemperatureCode | null;
  /** Price before any branch override (`unitPrice` is the effective price in the current branch). */
  basePrice: number;
  /** Explicit per-branch price overrides for this item and its sizes. */
  branchPrices: RestaurantBranchPrice[];
  /** Branches that show this item: the owning branch plus the extra branches it is shared with. */
  visibleBranchIds: string[];
  /** Independent sizes with their own price; empty when the item has a single price. */
  sizes: RestaurantMenuSize[];
  id: string;
  branchId: string;
  productId: string;
  foodType?: 'SANDWICH' | 'MEAL' | 'PIZZA' | 'DESSERT' | 'DRINK' | 'COMBO' | 'OTHER';
  publicationStatus?: 'DRAFT' | 'PUBLISHED';
  availableFrom?: string | null;
  availableUntil?: string | null;
  serviceModes?: RestaurantServiceMode[];
  prepMinutes?: number | null;
  prepInstructions?: string | null;
  productName: string;
  productSku: string | null;
  productBarcode: string | null;
  baseUnit: string;
  menuCategoryId: string | null;
  categoryName: string | null;
  description: string | null;
  unitPrice: number;
  imagePath: string | null;
  spiceLevel: number | null;
  allergens: string | null;
  isFeatured: boolean;
  sortOrder: number;
  isAvailable: boolean;
  isHidden: boolean;
  stationId: string | null;
  stationName: string | null;
  modifierGroupIds: string[];
}

export interface RestaurantOrderItemModifier {
  id: string;
  orderItemId: string;
  modifierId: string | null;
  name: string;
  priceMinor: number;
}

export type RestaurantCourse = 'APPETIZER' | 'MAIN' | 'DESSERT' | 'DRINK';
export const RESTAURANT_COURSES: RestaurantCourse[] = ['APPETIZER', 'MAIN', 'DESSERT', 'DRINK'];
export const RESTAURANT_COURSE_LABELS: Record<RestaurantCourse, string> = { APPETIZER: 'مقبلات', MAIN: 'رئيسي', DESSERT: 'حلويات', DRINK: 'مشروبات' };

export interface RestaurantOrderItem {
  /** Cashier-defined group («وجبة 1», «حلوى»…) used for split bills and separate kitchen sends. */
  groupLabel: string | null;
  /** 0 = normal, 1 = urgent (kitchen shows it first). */
  priority: number;
  course: RestaurantCourse | null;
  exclusions: RestaurantExclusion[];
  id: string;
  orderId: string;
  productId: string;
  productName: string;
  menuItemId: string | null;
  baseUnit: string;
  quantity: number;
  unitPrice: number;
  discountMinor: number;
  notes: string | null;
  seatNo: number | null;
  stationId: string | null;
  stationName: string | null;
  kitchenStatus: RestaurantKitchenStatus;
  productionOrderId: string | null;
  billedInvoiceId: string | null;
  modifiers: RestaurantOrderItemModifier[];
  lineTotal: number;
}

export interface RestaurantOrder {
  id: string;
  orderNumber: string;
  branchId: string;
  tableId: string | null;
  tableNumber: number | null;
  tableLabel: string | null;
  sectionName: string | null;
  serviceMode: RestaurantServiceMode;
  channel: RestaurantOrderChannel;
  guestName: string | null;
  guestPhone: string | null;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  warehouseId: string;
  warehouseName: string;
  waiterId: string | null;
  waiterName: string | null;
  guestCount: number;
  status: RestaurantOrderStatus;
  billRequested: boolean;
  notes: string | null;
  deliveryZone: string | null;
  deliveryAddress: string | null;
  deliveryPhone: string | null;
  deliveryFee: number;
  deliveryLat: number | null;
  deliveryLng: number | null;
  typeDetails: RestaurantOrderTypeDetails;
  couponCode: string | null;
  discountMinor: number;
  serviceChargeMinor: number;
  taxMinor: number;
  invoiceId: string | null;
  invoiceNumber: string | null;
  createdAt: string;
  updatedAt: string;
  items: RestaurantOrderItem[];
  subtotal: number;
  total: number;
}

export interface RestaurantOrderItemInput {
  productId: string;
  menuItemId?: string;
  sizeId?: string;
  quantity: number;
  unitPrice?: number;
  priceChangeReason?: string;
  /** Line discount in major currency units (applied once per line, not per unit). */
  discount?: number;
  notes?: string;
  seatNo?: number;
  modifiers?: Array<{ modifierId?: string; name: string; priceMinor?: number }>;
  /** Ingredients left out (names must be among the menu item's exclusions). */
  exclusions?: Array<{ name: string }>;
  /** Approved request id for an item that requires approval. */
  approvalId?: string;
  /** Explicit, audited shortage override for the responsible channel. */
  stockOverride?: {
    reason: string;
    requiredStock: Record<string, number>;
    availableStock: Record<string, number>;
  };
  priority?: number;
  course?: RestaurantCourse | null;
  groupLabel?: string | null;
}

export interface CreateRestaurantOrderInput {
  serviceMode: RestaurantServiceMode;
  channel?: RestaurantOrderChannel;
  guestName?: string;
  guestPhone?: string;
  tableId?: string;
  customerId: string;
  warehouseId: string;
  waiterId?: string;
  guestCount?: number;
  notes?: string;
  deliveryZone?: string;
  deliveryAddress?: string;
  deliveryPhone?: string;
  /** بالوحدة الصغرى (piastres) — يُخزَّن كما هو. */
  deliveryFeeMinor?: number;
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  typeDetails?: Partial<RestaurantOrderTypeDetails>;
  items: RestaurantOrderItemInput[];
}

export interface RestaurantReservation {
  id: string;
  branchId: string;
  customerName: string;
  phone: string | null;
  guestsCount: number;
  reservationDate: string;
  reservationTime: string | null;
  tableId: string | null;
  tableNumber: number | null;
  status: RestaurantReservationStatus;
  occasion: string | null;
  depositMinor: number;
  notes: string | null;
  createdAt: string;
}

export interface RestaurantWaitlistEntry {
  id: string;
  branchId: string;
  customerName: string;
  phone: string | null;
  guestsCount: number;
  notes: string | null;
  status: RestaurantWaitlistStatus;
  createdAt: string;
}

export interface RestaurantDeliveryZone {
  id: string;
  branchId: string;
  name: string;
  fee: number;
  isActive: boolean;
  boundaries: string | null;
  minOrder: number;
  etaMinutes: number;
  branchIds: string[];
}

export type RestaurantDriverVehicle = 'MOTORCYCLE' | 'CAR' | 'BICYCLE' | 'OTHER';
export type RestaurantDriverStatus = 'AVAILABLE' | 'BUSY' | 'OFF_SHIFT';

export interface RestaurantDriver {
  id: string;
  branchId: string;
  userId: string | null;
  name: string;
  phone: string | null;
  vehicle: RestaurantDriverVehicle;
  status: RestaurantDriverStatus;
  isActive: boolean;
  shiftStartedAt: string | null;
  currentOrders: number;
  completedOrders: number;
  cashCollected: number;
  custody: number;
  cashSettled: number;
  /** المتبقي في ذمة المندوب = التحصيل + العهدة − ما تم توريده. */
  balance: number;
}

export interface RestaurantDeliveryItem { name: string; quantity: number; }

export interface RestaurantDeliveryOrder {
  id: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  phone: string | null;
  address: string | null;
  zoneName: string | null;
  deliveryFee: number;
  driverName: string | null;
  driverPhone: string | null;
  status: RestaurantDeliveryStatus;
  proofNote: string | null;
  total: number;
  createdAt: string;
  driverId: string | null;
  etaAt: string | null;
  failureReason: string | null;
  locationLat: number | null;
  locationLng: number | null;
  items: RestaurantDeliveryItem[];
}

export interface RestaurantDriverSettlement {
  id: string;
  branchId: string;
  driverName: string;
  periodFrom: string;
  periodTo: string;
  orderCount: number;
  amount: number;
  method: 'CASH' | 'TRANSFER';
  status: 'PENDING' | 'SETTLED';
  settledAt: string | null;
  notes: string | null;
}

export interface RestaurantExternalOrder {
  id: string;
  platform: string;
  externalRef: string;
  branchId: string | null;
  customerName: string | null;
  phone: string | null;
  address: string | null;
  itemsSummary: string | null;
  items?: RestaurantExternalMenuItem[];
  status: RestaurantExternalStatus;
  restaurantOrderId: string | null;
  subtotal: number;
  total: number;
  commission: number;
  fees: number;
  currency: string;
  acceptedAt: string | null;
  syncedAt: string | null;
  syncError: string | null;
  createdAt: string;
}

export interface RestaurantLoyaltyAccount {
  id: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  pointsBalance: number;
  isFrozen: boolean;
}

export interface RestaurantLoyaltyTransaction {
  id: string;
  accountId: string;
  orderId: string | null;
  points: number;
  type: 'EARN' | 'REDEEM' | 'ADJUST';
  balanceAfter: number;
  notes: string | null;
  createdAt: string;
}

export type RestaurantCouponAudience = 'ALL' | 'NEW' | 'EXISTING';
export type RestaurantCouponChannel = 'ALL' | 'POS' | 'QR' | 'DELIVERY';

export interface RestaurantCoupon {
  id: string;
  code: string;
  branchId: string | null;
  branchName?: string | null;
  type: 'PERCENT' | 'FIXED';
  percentValue: number | null;
  value: number;
  minOrder: number;
  maxUses: number | null;
  usedCount: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  /** Hard cap on the discount a single use may give (major units); null = no cap. */
  maxDiscount: number | null;
  /** ALL | ITEMS | CATEGORIES */
  appliesTo: 'ALL' | 'ITEMS' | 'CATEGORIES';
  channel: RestaurantCouponChannel;
  audience: RestaurantCouponAudience;
  /** When false the coupon cannot be combined with another offer. */
  stackable: boolean;
  perCustomerLimit: number | null;
  /** Buy-X-get-Y definition (buys `buyQty`, gets `getQty` with `getPercent` off). */
  buyQty: number | null;
  getQty: number | null;
  getPercent: number | null;
  menuItemIds: string[];
  categoryIds: string[];
  /** من يتحمل تكلفة الخصم: المطعم أو منصة التوصيل أو مشتركة. */
  /** عرض مقصور على عملاء مستوى ولاء معيّن فأعلى (null = الجميع). */
  requiredTierId: string | null;
  costBearer: 'RESTAURANT' | 'PLATFORM' | 'SHARED';
  /** حصة المنصة من الخصم % (للحالة المشتركة؛ 100 للمنصة). */
  platformSharePercent: number;
  /** Number of redemptions and total discount cost for reports. */
  redemptionCount?: number;
  discountCost?: number;
}

export interface RestaurantExternalMenuItem {
  name: string;
  quantity: number;
  unitPrice?: number;
  modifiers?: string[];
  notes?: string;
}

export interface RestaurantExternalMenuMapping {
  id: string;
  platform: string;
  branchId: string | null;
  externalName: string;
  menuItemId: string;
  menuItemName?: string | null;
}

export interface RestaurantExternalSyncLogEntry {
  id: string;
  platform: string;
  externalRef: string | null;
  direction: 'IN' | 'OUT';
  action: string;
  status: 'PENDING' | 'SENT' | 'FAILED';
  attempts: number;
  error: string | null;
  createdAt: string;
}

export interface RestaurantFeedback {
  id: string;
  branchId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  customerName: string | null;
  rating: number;
  comment: string | null;
  isComplaint: boolean;
  response: string | null;
  respondedAt: string | null;
  createdAt: string;
  category: RestaurantComplaintCategory | null;
  status: RestaurantComplaintStatus;
  customerId: string | null;
  compensationType: RestaurantCompensationType | null;
  compensationValue: number | null;
  compensationNote: string | null;
  resolvedAt: string | null;
  followUpRating: number | null;
  foodRating: number | null;
  serviceRating: number | null;
  speedRating: number | null;
  cleanlinessRating: number | null;
  assignedTo: string | null;
  employeeId: string | null;
}

export type RestaurantComplaintCategory = 'FOOD_QUALITY' | 'SERVICE' | 'DELAY' | 'CLEANLINESS' | 'WRONG_ORDER' | 'PRICE' | 'OTHER';
export type RestaurantComplaintStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type RestaurantCompensationType = 'POINTS' | 'COUPON' | 'REFUND' | 'COMP_ITEM';

export interface RestaurantRecoveryStats {
  open: number; resolved: number; avgResolutionHours: number;
  followUps: number; recoveredPct: number;
  byCategory: { category: string; count: number }[];
}

export interface RestaurantDashboardKpis {
  todaySales: number;
  todayOrders: number;
  openOrders: number;
  occupiedTables: number;
  totalTables: number;
  avgTicket: number;
  lateKitchenItems: number;
}
