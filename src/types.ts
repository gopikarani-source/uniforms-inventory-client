export type MovementType = 'Delivery' | 'Return' | 'Purchase' | 'Adjustment';

export interface Item {
  id: string;
  sku: string;
  category: string;
  name: string;
  variant: string;
  size: string;
  unitPrice: number;
  reorderLevel: number;
  reorderQty: number;
  reorderLocked?: boolean;
  defaultVendorId?: string | null;
  agSku?: string;
  rateSource?: string;
  uom?: string;
  hsn?: string;
  gstRate?: number;
  description?: string;
  active: boolean;
}
export interface Contract {
  code: string;
  name: string;
  opManager: string;
  approvedPoHeadcount: number | null;
  monthlyBudget: number;
  budgetSource: string;
  active: boolean;
  /** v4.3.0: kept in step with the Contracts master */
  contractId?: string;
  ratePerHead?: number;
  status?: string;
  poNumber?: string;
  startDate?: string;
  endDate?: string;
}
/** v4.3.0: Segment / Business unit / Region */
export interface OrgClass { segment?: string; businessUnit?: string; region?: string }
export interface OrgOptions { segment: string[]; businessUnit: string[]; region: string[]; gaps: { customers: number; sites: number }; contractStatuses: string[] }
/** v4.3.0: Contracts master (one contract, one or more sites) */
export interface MasterContract {
  id: string;
  code: string;
  name: string;
  customerCode?: string;
  customerName?: string;
  siteIds: string[];
  sites?: { id: string; name: string; siteCode?: string }[];
  siteNames?: string;
  opManager: string;
  startDate?: string;
  endDate?: string;
  approvedPoHeadcount: number | null;
  ratePerHead: number;
  poNumber?: string;
  monthlyBudget?: number;
  budget?: number;
  budgetSource?: string;
  status: string;
  active: boolean;
  allocation?: Record<string, { hc?: number | null; budget?: number | null }>;
  segment?: string;
  businessUnit?: string;
  region?: string;
  expired?: boolean;
  /** v4.4.0: rate table or the contract's own rate; budget of the current month from the headcount timeline */
  rateOverride?: boolean;
  rateSource?: string;
  zone?: string;
  budgetMonth?: string;
  monthHeadcount?: number | null;
  headcountBasis?: string;
  carriedFrom?: string;
  timelineMonths?: number;
  addedByTimeline?: boolean;
  needsReview?: boolean;
}
/** v4.4.0: one month of a contract's approved headcount timeline */
export interface TimelineMonth {
  month: string;
  hc: number | null;
  rate: number;
  rateSource: string;
  budget: number;
  basis: string;
  storedHc: number | null;
  carriedFrom: string;
  id: string | null;
  source: string;
  poHc: number | null;
  note: string;
  flags: string[];
  batchId: string;
}
export interface RateRow { id?: string; field: string; value: string; rate: number; from: string; note?: string }
export interface Site {
  id: string;
  name: string;
  siteCode?: string;
  customerCode?: string;
  customerName?: string;
  opManager?: string;
  aliases?: string[];
  contracts: Contract[];
  monthlyBudget?: number;
  siteManager: string;
  city: string;
  contact: string;
  active: boolean;
  /** v4.3.0: own values (blank = inherited from the customer) and the effective values */
  segment?: string;
  businessUnit?: string;
  region?: string;
  effSegment?: string;
  effBusinessUnit?: string;
  effRegion?: string;
  classInherited?: Record<string, boolean>;
}
export interface Customer {
  id: string;
  code: string;
  name: string;
  approvalMode?: 'Inherit' | 'Mandatory' | 'Optional';
  active: boolean;
  segment?: string;
  businessUnit?: string;
  region?: string;
}
export interface OpManager {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  active: boolean;
}
export interface Vendor {
  id: string;
  name: string;
  contact: string;
  phone: string;
  email: string;
  gst: string;
  active: boolean;
}
export interface Employee {
  id: string;
  employeeId: string;
  name: string;
  siteId: string;
  designation: string;
  gender: string;
  phone: string;
  status?: 'Joining' | 'Active' | 'Exited';
  joiningDate?: string;
  sizes?: Record<string, string>;
  active: boolean;
}
export interface Line {
  itemId: string;
  qty: number | '';
  unitPrice: number;
  employeeId?: string | null;
  key?: string;
  received?: number;
  pending?: number;
  fulfilled?: number;
  remaining?: number;
}
export interface Receipt {
  grnNo: string;
  date: string;
  by?: string;
  remarks?: string;
  externalNo?: string;
  lines: { itemId: string; qty: number }[];
}
export interface Movement {
  id: string;
  docNo: string;
  type: MovementType;
  date: string;
  status: string;
  siteId?: string;
  vendorId?: string;
  customerCode?: string;
  contractCode?: string;
  opManager?: string;
  requestId?: string;
  requestDocNo?: string;
  requesterName?: string;
  requesterRole?: string;
  siteManager?: string;
  requestSource?: string;
  deliveryMode?: string;
  courierId?: string;
  porterCost?: number;
  invoiceNo?: string;
  expectedDate?: string;
  deliveredOn?: string | null;
  receivedOn?: string | null;
  condition?: string;
  reason?: string;
  remarks?: string;
  reference?: string;
  externalNo?: string;
  source?: string;
  lines: Line[];
  receipts?: Receipt[];
  totalQty: number;
  totalAmount: number;
  receivedQty?: number;
  receivedAmount?: number;
  createdBy?: string;
  createdAt?: string;
  updatedAt?: string;
  updatedBy?: string;
  siteName?: string;
  customerName?: string;
  contractName?: string;
  vendorName?: string;
  lineCount?: number;
  steps?: { key: string; label: string; done: boolean; detail: string; at: string | null; cancelled: boolean }[];
  mails?: MailRef[];
  mailedAt?: string;
  rol?: boolean;
  dispatchedAt?: string;
  dispatchedBy?: string;
  vehicleNo?: string;
  transporter?: string;
  ewayBillNo?: string;
  placeOfSupply?: string;
  ack?: { date: string; at: string; by: string; receivedBy?: string; remarks?: string; shortage?: boolean; documentIds?: string[]; onBehalf?: boolean } | null;
  lifecycle?: { stage: string; steps: any[]; sla: any; ageDays: number | null };
  stage?: string;
  sla?: any;
  ageDays?: number | null;
  acknowledged?: boolean;
  attachments?: number;
  createdByUserId?: string;
}
export interface MailRef { id: string; type: string; status: string; subject: string; to: string[]; createdAt: string; sentAt: string | null }
export interface Mail {
  id: string; type: string; label?: string; status: string; mode: string; to: string[]; cc: string[]; subject: string; body?: string;
  attachments: { kind: string; refId: string; name: string }[]; ref: { kind: string; id: string; docNo: string } | null; warning?: string; error?: string;
  createdAt: string; createdBy: string; sentAt?: string; sentBy?: string; method?: string; attempts?: number; history?: { at: string; by: string; what: string }[]; canSend?: boolean;
}
export interface UniformRequest {
  id: string;
  docNo: string;
  date: string;
  siteId: string;
  customerCode?: string;
  contractCode?: string;
  opManager?: string;
  requesterName?: string;
  requesterRole?: string;
  channel?: string;
  reference?: string;
  remarks?: string;
  lines: Line[];
  status: 'Pending OM Approval' | 'Approved' | 'Rejected' | 'Pending' | 'Partial' | 'Fulfilled' | 'Cancelled';
  approval?: { required: boolean; state: 'Pending' | 'Approved' | 'Rejected' | 'NotRequired'; by?: string; at?: string; remark?: string; reason?: string; mode?: string; source?: string };
  requesterEmail?: string;
  cancelReason?: string;
  cancelledBy?: string;
  mails?: MailRef[];
  requestedQty: number;
  fulfilledQty: number;
  remainingQty: number;
  amount: number;
  cancelled?: boolean;
  deliveries: { id: string; docNo: string; date: string; status: string; totalQty: number; totalAmount: number; ack?: any }[];
  siteName?: string;
  customerName?: string;
  contractName?: string;
  createdBy?: string;
  createdAt?: string;
  createdByUserId?: string;
  kind?: 'Replenishment' | 'New joiner' | 'Replacement';
  joiningDate?: string;
  accepted?: { by: string; at: string; remark?: string; auto?: boolean } | null;
  stage?: string;
  sla?: any;
  ageDays?: number | null;
  waitingOn?: string;
  steps?: any[];
  attachments?: number;
}
export interface StockRow extends Item {
  itemId: string;
  onHand: number;
  committed: number;
  onOrder: number;
  available: number;
  value: number;
  status: 'OK' | 'Low' | 'Out';
  monthsCover: number | null;
  suggestedOrder: number;
  lastMovement: string | null;
}
export interface DcRow {
  id: string;
  docNo: string;
  date: string;
  status: string;
  siteId: string;
  siteName: string;
  customerName: string;
  contractCode: string;
  contractName: string;
  opManager: string;
  deliveryMode: string;
  courierId: string;
  porterCost: number;
  qty: number;
  amount: number;
  requesterName: string;
}
