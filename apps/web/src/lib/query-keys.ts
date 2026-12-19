import type {
  IssuedInvoiceListQueryInput,
  CounterpartyRequest,
  ContractSortField,
  CompanyExpenseDateField,
  CompanyExpenseSortField,
  CompanyExpenseScope,
  CashTripPaymentStatus,
  ContractStatus,
  DriverListKind,
  DriverOptionsQueryInput,
  DriverReportStatus,
  DriverSortField,
  DriverStatus,
  FileSortField,
  FuelLogFuelType,
  ListAuditEventsQueryInput,
  PartnerSortField,
  PartnerType,
  PartnerLedgerQuery,
  PaymentMethod,
  SefPurchaseInvoiceListQuery,
  SefSalesInvoiceListQueryInput,
  SortOrder,
  SupplierSortField,
  SupplierLedgerQuery,
  TransactionCategory,
  TransactionSourceType,
  TransactionSortField,
  TransactionStatus,
  TransactionType,
  SettlementTargetType,
  TripSortField,
  TransportPermitScope,
  AvailableTransportPermitsQuery,
  TripStatus,
  VehicleSortField,
  VehicleStatus,
  VehicleType,
  VehicleOptionsQueryInput,
} from '@rental-admin/shared';

export interface TransportPermitListQueryParams {
  page: number;
  limit: number;
  scope: TransportPermitScope;
  search?: string;
}

export interface FileListQueryParams {
  page: number;
  limit: number;
  search?: string;
  sortBy: FileSortField;
  sortOrder: SortOrder;
}

export interface DriverReportListQueryParams {
  page: number;
  limit: number;
  status?: DriverReportStatus;
  driverId?: string;
  tripId?: string;
  from?: string;
  to?: string;
}

export interface DriverListQueryParams {
  page: number;
  limit: number;
  search?: string;
  sortBy: DriverSortField;
  sortOrder: SortOrder;
  status?: DriverStatus;
  /** `employees` leaves out mechanics who do not drive; `mechanics` lists only them. */
  kind?: DriverListKind;
}

export interface VehicleListQueryParams {
  page: number;
  limit: number;
  search?: string;
  sortBy: VehicleSortField;
  sortOrder: SortOrder;
  status?: VehicleStatus;
  type?: VehicleType;
  enabled?: boolean;
}

export interface FuelLogListQueryParams {
  vehicleId?: string;
  supplier?: string;
  /** Supplier, description, invoice number or amount. */
  search?: string;
  from?: string;
  to?: string;
  fuelType?: FuelLogFuelType;
  driverId?: string;
  sortOrder?: SortOrder;
}

export interface FuelConsumptionQueryParams {
  vehicleId: string;
  from?: string;
  to?: string;
}

export interface VehicleTripsQueryParams {
  from?: string;
  to?: string;
}

export interface CashTripLedgerQueryParams {
  page: number;
  limit: number;
  search?: string;
  status?: CashTripPaymentStatus;
  from?: string;
  to?: string;
}

export interface CompanyExpenseListQueryParams {
  vehicleId?: string;
  commonOnly?: boolean;
  scope?: CompanyExpenseScope;
  supplier?: string;
  /** Supplier, description, invoice number or amount. */
  search?: string;
  from?: string;
  to?: string;
  dateField?: CompanyExpenseDateField;
  missingSupplyDate?: boolean;
  paymentMethod?: PaymentMethod;
  sortBy?: CompanyExpenseSortField;
  sortOrder?: SortOrder;
}

export interface CompanyExpenseSummaryParams {
  vehicleId?: string;
  commonOnly?: boolean;
  scope?: CompanyExpenseScope;
  supplier?: string;
  /** Supplier, description, invoice number or amount. */
  search?: string;
  from?: string;
  to?: string;
  dateField?: CompanyExpenseDateField;
  missingSupplyDate?: boolean;
  paymentMethod?: PaymentMethod;
}

export interface DriverWorkRecordsQueryParams {
  from?: string;
  to?: string;
}

export interface DriverPerDiemsQueryParams {
  from?: string;
  to?: string;
}

export interface DriverStatisticsQueryParams {
  from?: string;
  to?: string;
}

export interface MaintenanceCostSummaryParams {
  vehicleId?: string;
  from?: string;
  to?: string;
  supplier?: string;
}

export interface PartnerListQueryParams {
  page: number;
  limit: number;
  search?: string;
  sortBy: PartnerSortField;
  sortOrder: SortOrder;
  type?: PartnerType;
}

export interface SupplierListQueryParams {
  page: number;
  limit: number;
  search?: string;
  sortBy: SupplierSortField;
  sortOrder: SortOrder;
}

export interface BusinessAnalyticsParams {
  from?: string;
  to?: string;
}

export interface ContractListQueryParams {
  page: number;
  limit: number;
  search?: string;
  sortBy: ContractSortField;
  sortOrder: SortOrder;
  status?: ContractStatus;
  partnerId?: string;
  periodFrom?: string;
  periodTo?: string;
}

export interface ContractAvailabilityParams {
  vehicleId?: string;
  driverId?: string;
  serviceStartDate: string;
  serviceEndDate: string;
  excludeContractId?: string;
}

export interface TransactionListQueryParams {
  page: number;
  limit: number;
  search?: string;
  sortBy: TransactionSortField;
  sortOrder: SortOrder;
  type?: TransactionType;
  category?: TransactionCategory;
  paymentMethod?: PaymentMethod;
  sourceType?: TransactionSourceType;
  status?: TransactionStatus;
  unallocatedOnly?: boolean;
  isAdvance?: boolean;
  supplier?: string;
  vehicleId?: string;
  driverId?: string;
  from?: string;
  to?: string;
}

export interface SettlementTargetsParams {
  transactionId?: string;
  type?: TransactionType;
  search?: string;
  limit?: number;
  targetType?: SettlementTargetType;
}

export interface TripListQueryParams {
  page: number;
  limit: number;
  search?: string;
  sortBy: TripSortField;
  sortOrder: SortOrder;
  status?: TripStatus;
  vehicleId?: string;
  driverId?: string;
  partnerId?: string;
  country?: string;
  paymentMethod?: PaymentMethod;
  seriesId?: string;
  from?: string;
  to?: string;
}

export interface TripStatsParams {
  from?: string;
  to?: string;
}

export interface UserListQueryParams {
  organizationId?: string;
}

/**
 * Central query key factory. Mutations invalidate the `all` key for a domain,
 * which covers every list page and related details.
 */
export const queryKeys = {
  announcements: {
    all: ['announcements'] as const,
    /** What the signed-in user sees; a change of organization resets every query anyway. */
    active: () => ['announcements', 'active'] as const,
    list: () => ['announcements', 'list'] as const,
  },
  organizations: {
    all: ['organizations'] as const,
    list: () => ['organizations', 'list'] as const,
    auditEvents: (params: ListAuditEventsQueryInput) =>
      ['organizations', 'audit-events', params] as const,
    financeAuditEvents: (params: ListAuditEventsQueryInput) =>
      ['organizations', 'finance-audit-events', params] as const,
    overview: (id: string) => ['organizations', 'overview', id] as const,
    /** Under `organizations` so every organization, user and vehicle change refreshes it. */
    summary: () => ['organizations', 'summary'] as const,
    vehicles: (id: string, page: number) => ['organizations', 'vehicles', id, page] as const,
  },
  /** Limits and usage of the organization the session currently works in. */
  organizationUsage: {
    all: ['organization-usage'] as const,
  },
  users: {
    all: ['users'] as const,
    list: (params: UserListQueryParams) => ['users', 'list', params] as const,
  },
  files: {
    all: ['files'] as const,
    list: (params: FileListQueryParams) => ['files', 'list', params] as const,
    preview: (fileId: string) => ['files', 'preview', fileId] as const,
  },
  dashboard: {
    all: ['dashboard'] as const,
    stats: () => ['dashboard', 'stats'] as const,
  },
  alarms: {
    all: ['alarms'] as const,
    list: () => ['alarms', 'list'] as const,
    thresholds: () => ['alarms', 'thresholds'] as const,
  },
  analytics: {
    all: ['analytics'] as const,
    business: (params: BusinessAnalyticsParams) => ['analytics', 'business', params] as const,
  },
  paymentCards: {
    all: ['payment-cards'] as const,
    list: () => ['payment-cards', 'list'] as const,
  },
  /** The firm's SEF (Sistem e-faktura) connection. */
  sef: {
    all: ['sef'] as const,
    settings: () => ['sef', 'settings'] as const,
    trip: (tripId: string) => ['sef', 'trip', tripId] as const,
    preview: (tripId: string) => ['sef', 'preview', tripId] as const,
    salesInvoices: (params: SefSalesInvoiceListQueryInput) =>
      ['sef', 'sales-invoices', params] as const,
    purchaseInvoices: (params: SefPurchaseInvoiceListQuery) =>
      ['sef', 'purchase-invoices', params] as const,
    purchaseExpenseDraft: (invoiceId: string) =>
      ['sef', 'purchase-invoices', invoiceId, 'expense-draft'] as const,
  },
  companyProfile: {
    all: ['company-profile'] as const,
    detail: () => ['company-profile', 'detail'] as const,
    stampPreview: (fileId: string) => ['company-profile', 'stamp-preview', fileId] as const,
  },
  driverPortal: {
    all: ['driver-portal'] as const,
    me: (token: string) => ['driver-portal', token, 'me'] as const,
    trips: (token: string) => ['driver-portal', token, 'trips'] as const,
    trip: (token: string, tripId: string) => ['driver-portal', token, 'trips', tripId] as const,
    vehicles: (token: string) => ['driver-portal', token, 'vehicles'] as const,
    faults: (token: string) => ['driver-portal', token, 'faults'] as const,
    tools: (token: string) => ['driver-portal', token, 'tools'] as const,
    fuelEntries: (token: string) => ['driver-portal', token, 'fuel-entries'] as const,
  },
  /** The workshop portal of a mechanic's link. */
  workshop: {
    all: (token: string) => ['workshop', token] as const,
    summary: (token: string) => ['workshop', token, 'summary'] as const,
    faults: (token: string, filter: string) => ['workshop', token, 'faults', filter] as const,
    fault: (token: string, faultId: string) => ['workshop', token, 'fault', faultId] as const,
    vehicles: (token: string) => ['workshop', token, 'vehicles'] as const,
    vehicle: (token: string, vehicleId: string) =>
      ['workshop', token, 'vehicle', vehicleId] as const,
    workOrder: (token: string, workOrderId: string) =>
      ['workshop', token, 'work-order', workOrderId] as const,
  },
  /** Faults, free diesel entries and tools drivers sent, as the office sees them. */
  driverWorkplace: {
    all: ['driver-workplace'] as const,
    faults: (status?: string) => ['driver-workplace', 'faults', status ?? 'all'] as const,
    fuelEntries: (status?: string) =>
      ['driver-workplace', 'fuel-entries', status ?? 'all'] as const,
    pendingCount: () => ['driver-workplace', 'pending-count'] as const,
    toolsNeedingOffice: () => ['driver-workplace', 'tools-needing-office'] as const,
    driverTools: (driverId: string) => ['driver-workplace', 'tools', driverId] as const,
    vehicleWarnings: () => ['driver-workplace', 'vehicle-warnings'] as const,
    vehicleWorkOrders: (vehicleId: string) =>
      ['driver-workplace', 'work-orders', vehicleId] as const,
    vehicleFaultChecks: (vehicleId: string) =>
      ['driver-workplace', 'fault-checks', vehicleId] as const,
  },
  driverReports: {
    all: ['driver-reports'] as const,
    list: (params: DriverReportListQueryParams) => ['driver-reports', 'list', params] as const,
    pendingCount: () => ['driver-reports', 'pending-count'] as const,
    missing: () => ['driver-reports', 'missing'] as const,
  },
  drivers: {
    all: ['drivers'] as const,
    list: (params: DriverListQueryParams) => ['drivers', 'list', params] as const,
    options: (params: DriverOptionsQueryInput) => ['drivers', 'options', params] as const,
    detail: (id: string) => ['drivers', 'detail', id] as const,
    documents: (driverId: string) => ['drivers', driverId, 'documents'] as const,
    absenceAttestations: (driverId: string) =>
      ['drivers', driverId, 'absence-attestations'] as const,
    statusOverview: (driverId: string) => ['drivers', driverId, 'status-overview'] as const,
    accessLink: (driverId: string) => ['drivers', driverId, 'access-link'] as const,
    workRecords: (driverId: string, params?: DriverWorkRecordsQueryParams) =>
      ['drivers', driverId, 'work-records', params] as const,
    perDiems: (driverId: string, params?: DriverPerDiemsQueryParams) =>
      ['drivers', driverId, 'per-diems', params] as const,
    statistics: (driverId: string, params?: DriverStatisticsQueryParams) =>
      ['drivers', driverId, 'statistics', params] as const,
    expiring: (days: number) => ['drivers', 'expiring-documents', days] as const,
  },
  vehicles: {
    all: ['vehicles'] as const,
    list: (params: VehicleListQueryParams) => ['vehicles', 'list', params] as const,
    options: (params: VehicleOptionsQueryInput) => ['vehicles', 'options', params] as const,
    detail: (id: string) => ['vehicles', 'detail', id] as const,
    inspections: (vehicleId: string) => ['vehicles', vehicleId, 'inspections'] as const,
    expiringInspections: (days: number) => ['vehicles', 'expiring-inspections', days] as const,
    calibrations: (vehicleId: string) => ['vehicles', vehicleId, 'calibrations'] as const,
    expiringCalibrations: (days: number) => ['vehicles', 'expiring-calibrations', days] as const,
    safetyEquipment: (vehicleId: string) => ['vehicles', vehicleId, 'safety-equipment'] as const,
    expiringSafetyEquipment: (days: number) =>
      ['vehicles', 'expiring-safety-equipment', days] as const,
    fuelLogs: (vehicleId: string, params?: FuelLogListQueryParams) =>
      ['vehicles', vehicleId, 'fuel-logs', params] as const,
    fuelConsumption: (params: FuelConsumptionQueryParams) =>
      ['vehicles', params.vehicleId, 'fuel-consumption', params] as const,
    maintenance: (vehicleId: string) => ['vehicles', vehicleId, 'maintenance'] as const,
    maintenanceCostSummary: (params?: MaintenanceCostSummaryParams) =>
      ['vehicles', 'maintenance-cost-summary', params] as const,
    documents: (vehicleId: string) => ['vehicles', vehicleId, 'documents'] as const,
    tripsSummary: (vehicleId: string, params: VehicleTripsQueryParams) =>
      ['vehicles', vehicleId, 'trips-summary', params] as const,
  },
  partners: {
    all: ['partners'] as const,
    list: (params: PartnerListQueryParams) => ['partners', 'list', params] as const,
    options: () => ['partners', 'options'] as const,
    detail: (id: string) => ['partners', 'detail', id] as const,
    ledger: (id: string, params: PartnerLedgerQuery) => ['partners', 'ledger', id, params] as const,
  },
  suppliers: {
    all: ['suppliers'] as const,
    list: (params: SupplierListQueryParams) => ['suppliers', 'list', params] as const,
    options: () => ['suppliers', 'options'] as const,
    detail: (id: string) => ['suppliers', 'detail', id] as const,
    ledger: (id: string, params: SupplierLedgerQuery) =>
      ['suppliers', 'ledger', id, params] as const,
  },
  contracts: {
    all: ['contracts'] as const,
    list: (params: ContractListQueryParams) => ['contracts', 'list', params] as const,
    options: () => ['contracts', 'options'] as const,
    detail: (id: string) => ['contracts', 'detail', id] as const,
    documents: (contractId: string) => ['contracts', contractId, 'documents'] as const,
    passengerLists: (contractId: string) => ['contracts', contractId, 'passenger-lists'] as const,
    travelPermits: (contractId: string) => ['contracts', contractId, 'travel-permits'] as const,
    availability: (params: ContractAvailabilityParams) =>
      ['contracts', 'availability', params] as const,
  },
  openingBalances: {
    all: ['opening-balances'] as const,
    list: (party: CounterpartyRequest) => ['opening-balances', party] as const,
  },
  transactions: {
    allocations: (id: string) => ['transactions', id, 'allocations'] as const,
    all: ['transactions'] as const,
    list: (params: TransactionListQueryParams) => ['transactions', 'list', params] as const,
    detail: (id: string) => ['transactions', 'detail', id] as const,
    unsettledAdvances: (supplier?: string) =>
      ['transactions', 'unsettled-advances', supplier] as const,
    settlementTargets: (params: SettlementTargetsParams) =>
      ['transactions', 'settlement-targets', params] as const,
    reports: (from?: string, to?: string, paymentMethod?: PaymentMethod) =>
      ['transactions', 'reports', from, to, paymentMethod] as const,
    vatReport: (from?: string, to?: string) => ['transactions', 'vat-report', from, to] as const,
    openItems: ['transactions', 'open-items'] as const,
    receivablesAging: ['transactions', 'receivables-aging'] as const,
    reconciliation: ['transactions', 'reconciliation'] as const,
    missingSupplyDates: ['transactions', 'missing-supply-dates'] as const,
    missingStatements: ['transactions', 'missing-statements'] as const,
  },
  trips: {
    all: ['trips'] as const,
    list: (params: TripListQueryParams) => ['trips', 'list', params] as const,
    calendar: (params: Pick<TripListQueryParams, 'from' | 'to' | 'status'>) =>
      ['trips', 'calendar', params] as const,
    detail: (id: string) => ['trips', 'detail', id] as const,
    stats: (params?: TripStatsParams) => ['trips', 'stats', params] as const,
    cashLedger: (params: CashTripLedgerQueryParams) => ['trips', 'cash-ledger', params] as const,
    series: (id: string) => ['trips', 'series', id] as const,
    settlement: (id: string) => ['trips', 'settlement', id] as const,
    billingDocuments: (id: string) => ['trips', id, 'billing-documents'] as const,
    /** Issued invoices read from the trips: trip, payment and SEF changes all refresh them. */
    invoices: (params: IssuedInvoiceListQueryInput) => ['trips', 'invoices', params] as const,
  },
  fuelLogs: {
    all: ['fuel-logs'] as const,
    list: (params?: FuelLogListQueryParams) => ['fuel-logs', 'list', params] as const,
    suppliers: () => ['fuel-logs', 'suppliers'] as const,
    consumption: (params: FuelConsumptionQueryParams) =>
      ['fuel-logs', 'consumption', params] as const,
  },
  companyExpenses: {
    all: ['company-expenses'] as const,
    list: (params?: CompanyExpenseListQueryParams) => ['company-expenses', 'list', params] as const,
    summary: (params?: CompanyExpenseSummaryParams) =>
      ['company-expenses', 'summary', params] as const,
    suppliers: () => ['company-expenses', 'suppliers'] as const,
    vehicleList: (vehicleId: string, params?: CompanyExpenseListQueryParams) =>
      ['company-expenses', 'vehicles', vehicleId, 'list', params] as const,
  },
  transportPermits: {
    all: ['transport-permits'] as const,
    list: (params: TransportPermitListQueryParams) =>
      ['transport-permits', 'list', params] as const,
    available: (params: AvailableTransportPermitsQuery) =>
      ['transport-permits', 'available', params] as const,
  },
} as const;
