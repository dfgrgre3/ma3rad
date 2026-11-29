import { Order, OrderStatus } from '../../../services/domains/sales/OrderService';
import type { OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';

export interface OrderDetailModalProps {
  order: Order;
  canUpdate: boolean;
  canApprove: boolean;
  onClose: () => void;
  onPrint: (order: Order) => void;
  onShareOnWhatsApp: (order: Order) => void;
  onOpenTimeline: (order: Order) => void;
  onOpenDelivery: (order: Order) => void;
  onAdvance: (order: Order) => void;
  onSetStatus: (order: Order, status: OrderStatus) => void;
  onOpenConvert: (order: Order) => void;
  onCancel: (order: Order) => void;
  canSendToProduction?: boolean;
  canReschedule?: boolean;
  onUpdateDeliveryDate?: (order: Order) => void;
  onAddNote?: (order: Order) => void;
  onSendToProduction?: (order: Order) => void;
  operationalFields: OperationalFieldDefinition[];
  operationalFieldValues: Record<string, string>;
}
