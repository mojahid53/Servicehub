export type Lang = 'en' | 'bn';

export type UserRole = 'customer' | 'worker' | 'admin';

export type WorkerApprovalStatus = 'pending' | 'approved' | 'rejected';

export type RequestStatus =
  | 'Pending'
  | 'Priced'
  | 'Confirmed'
  | 'Assigned'
  | 'In Progress'
  | 'Completed'
  | 'Paid'
  | 'Rejected'
  | 'Cancelled';

export type PaymentMethod = 'Cash' | 'bKash' | 'Nagad';
export type PaymentStatus = 'Awaiting confirmation' | 'Paid';

export interface ServiceItem {
  id: string;
  nameEn: string;
  nameBn: string;
}

export interface AreaItem {
  id: string;
  nameEn: string;
  nameBn: string;
}

export interface UserRecord {
  id: string;
  role: UserRole;
  name: string;
  phone: string;
  address: string;
  passwordHash: string;
  blocked: boolean;
  createdAt: string;
  // Worker-specific fields
  areaId?: string;
  nidNumber?: string;
  nidPhoto?: string;
  profilePhoto?: string;
  skills?: string[];
  experienceYears?: number;
  workHistory?: string;
  approvalStatus?: WorkerApprovalStatus;
  available?: boolean;
}

export type PublicUser = Omit<UserRecord, 'passwordHash'> & {
  nidPhotoUrl?: string;
  profilePhotoUrl?: string;
  areaNameEn?: string;
  areaNameBn?: string;
};

export interface SessionRecord {
  token: string;
  userId: string;
  role: UserRole;
  expiresAt: string;
}

export interface ServiceRequestRecord {
  id: string;
  customerId: string;
  serviceId: string;
  areaId: string;
  address: string;
  problem: string;
  issuePhoto?: string;
  preferredDateTime: string;
  status: RequestStatus;
  price: number;
  rejectReason?: string;
  workerId?: string;
  workerCompleted?: boolean;
  workerCompletedAt?: string;
  customerCompleted?: boolean;
  customerCompletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  requestId: string;
  customerId: string;
  amount: number;
  method: PaymentMethod;
  trxId: string;
  senderNumber: string;
  status: PaymentStatus;
  createdAt: string;
  confirmedAt?: string;
}

export interface ReviewRecord {
  id: string;
  requestId: string;
  customerId: string;
  workerId: string;
  rating: number;
  comment: string;
  createdAt: string;
}

export interface SmsLogRecord {
  id: string;
  phone: string;
  message: string;
  sentAt: string;
}

export interface AdminActionLog {
  id: string;
  category: 'worker' | 'request' | 'payment' | 'user' | 'catalog' | 'settings';
  action: string;
  detail: string;
  createdAt: string;
}

export interface EnrichedRequest extends ServiceRequestRecord {
  serviceNameEn: string;
  serviceNameBn: string;
  areaNameEn: string;
  areaNameBn: string;
  customerName?: string;
  customerPhone?: string;
  workerName?: string;
  workerPhone?: string;
  workerAreaEn?: string;
  workerAreaBn?: string;
  issuePhotoUrl?: string;
  payment?: PaymentRecord;
  review?: ReviewRecord;
}

export interface EnrichedPayment extends PaymentRecord {
  customerName: string;
  customerPhone: string;
  serviceNameEn: string;
  serviceNameBn: string;
  areaNameEn: string;
  areaNameBn: string;
  requestStatus: RequestStatus;
}

export interface EnrichedReview extends ReviewRecord {
  customerName: string;
  workerName: string;
  serviceNameEn: string;
  serviceNameBn: string;
  areaNameEn: string;
  areaNameBn: string;
}

export interface AdminStats {
  customers: number;
  totalCustomers: number;
  workers: number;
  totalWorkers: number;
  availableWorkers: number;
  pendingWorkers: number;
  rejectedWorkers: number;
  blockedUsers: number;
  pendingRequests: number;
  pricedRequests: number;
  confirmedRequests: number;
  activeJobs: number;
  completedJobs: number;
  unpaidJobs: number;
  paidJobs: number;
  rejectedCancelledRequests: number;
  awaitingPayments: number;
  totalRevenue: number;
  totalAdminActions: number;
}

export interface BootstrapPayload {
  user: PublicUser | null;
  lang: Lang;
  services: ServiceItem[];
  areas: AreaItem[];
  companyPaymentNumber: string;
  adminSetupAvailable: boolean;
  publicStats: {
    verifiedWorkers: number;
    completedJobs: number;
    areasCovered: number;
    servicesOffered: number;
  };
}

export interface FlashMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}
