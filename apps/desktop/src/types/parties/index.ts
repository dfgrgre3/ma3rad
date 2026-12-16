export interface Customer {
  id: string;
  code: string;
  name: string;
  phone: string;
  phone2?: string;
  email?: string;
  contactPerson?: string;
  website?: string;
  nationalId?: string;
  taxNumber?: string;
  address?: string;
  city?: string;
  customerType: 'RETAIL' | 'CONTRACTOR' | 'WHOLESALE' | 'ENGINEER';
  creditLimit: number;
  paymentTermsDays?: number;
  currentBalance: number; // مدين (+) أو دائن (-)
  totalPurchases: number;
  isActive?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Supplier {
  id: string;
  code: string;
  name: string;
  companyName?: string;
  phone: string;
  email?: string;
  contactPerson?: string;
  website?: string;
  taxNumber?: string;
  commercialRecord?: string;
  address?: string;
  bankName?: string;
  bankAccount?: string;
  iban?: string;
  leadTimeDays?: number;
  ratingQuality?: number;
  ratingDelivery?: number;
  evaluationNotes?: string;
  isActive?: number;
  currentBalance: number; // مستحق له (+) أو لنا (-)
  totalPurchases: number;
  paymentTermsDays?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}
