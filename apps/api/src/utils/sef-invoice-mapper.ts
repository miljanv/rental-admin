import type {
  SefEnvironment,
  SefInvoiceDto,
  SefInvoiceStatus,
  SefInvoiceTargetType,
} from '@rental-admin/shared';

export interface SefInvoiceRecord {
  id: string;
  targetType: SefInvoiceTargetType;
  targetId: string;
  invoiceNumber: string;
  environment: SefEnvironment;
  requestId: string;
  status: SefInvoiceStatus;
  sefSalesInvoiceId: string | null;
  lastError: string | null;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  sentAt: Date | null;
  statusCheckedAt: Date | null;
  cancelComment: string | null;
  stornoNumber: string | null;
  stornoComment: string | null;
  voidedAt: Date | null;
  voidedSupplyDate: Date | null;
  partnerId: string | null;
  contractNumber: string | null;
  orderNumber: string | null;
  createdAt: Date;
  updatedAt: Date;
  sentBy: { username: string } | null;
}

/** Leaves out the UBL, the requestId and SEF's internal ids: the office does not need them. */
export const toSefInvoiceDto = (record: SefInvoiceRecord): SefInvoiceDto => ({
  id: record.id,
  targetType: record.targetType,
  invoiceNumber: record.invoiceNumber,
  environment: record.environment,
  status: record.status,
  sefSalesInvoiceId: record.sefSalesInvoiceId,
  lastError: record.lastError,
  netAmount: record.netAmount,
  vatAmount: record.vatAmount,
  grossAmount: record.grossAmount,
  sentAt: record.sentAt?.toISOString() ?? null,
  sentByUsername: record.sentBy?.username ?? null,
  statusCheckedAt: record.statusCheckedAt?.toISOString() ?? null,
  cancelComment: record.cancelComment,
  stornoNumber: record.stornoNumber,
  stornoComment: record.stornoComment,
  contractNumber: record.contractNumber,
  orderNumber: record.orderNumber,
  createdAt: record.createdAt.toISOString(),
});
