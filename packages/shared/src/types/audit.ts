/** Mirrors the `AuditAction` Prisma enum; a test in the API keeps the two equal. */
export const AUDIT_ACTIONS = [
  'LOGIN_SUCCEEDED',
  'LOGIN_FAILED',
  'PASSWORD_CHANGED',
  'USER_CREATED',
  'USER_DELETED',
  'USER_ROLE_CHANGED',
  'USER_ACTIVATED',
  'USER_DEACTIVATED',
  'USER_PASSWORD_RESET',
  'USER_SESSIONS_REVOKED',
  'ORGANIZATION_CREATED',
  'ORGANIZATION_DELETED',
  'ORGANIZATION_LIMITS_CHANGED',
  'ORGANIZATION_FEATURES_CHANGED',
  'ORGANIZATION_SUSPENDED',
  'ORGANIZATION_ACTIVATED',
  'ORGANIZATION_EXPORTED',
  'VEHICLE_CREATED',
  'VEHICLE_DELETED',
  'VEHICLE_ENABLED',
  'VEHICLE_DISABLED',
  'INVOICE_CREATED',
  'INVOICE_VOIDED',
  'EXPENSE_CREATED',
  'EXPENSE_DELETED',
  'DRIVER_LINK_CREATED',
  'DRIVER_LINK_REVOKED',
  'DRIVER_LINK_VIEWED',
  'DRIVER_TRIP_CONFIRMED',
  'DRIVER_ADVANCE_ACCEPTED',
  'PAYMENT_CARD_SAVED',
  'DRIVER_REPORT_SUBMITTED',
  'DRIVER_REPORT_ACCEPTED',
  'DRIVER_REPORT_RETURNED',
  'VEHICLE_FAULT_REPORTED',
  'VEHICLE_FAULT_UPDATED',
  'VEHICLE_FAULT_EDITED',
  'VEHICLE_FAULT_CHECKED',
  'VEHICLE_WORK_ORDER_SAVED',
  'DRIVER_TOOL_SAVED',
  'DRIVER_TOOL_RESPONDED',
  'DRIVER_FUEL_ENTRY_SUBMITTED',
  'DRIVER_FUEL_ENTRY_REVIEWED',
  'DRIVER_FUEL_ENTRY_EDITED',
  'SEF_SETTINGS_CHANGED',
  'SEF_INVOICE_SENT',
  'SEF_INVOICE_CANCELLED',
  'SEF_INVOICE_STORNO',
  'SEF_INVOICE_REISSUED',
  'SEF_PURCHASE_INVOICE_ACCEPTED',
  'SEF_PURCHASE_INVOICE_REJECTED',
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  LOGIN_SUCCEEDED: 'Uspešna prijava',
  LOGIN_FAILED: 'Neuspešna prijava',
  PASSWORD_CHANGED: 'Promena lozinke',
  USER_CREATED: 'Kreiran korisnik',
  USER_DELETED: 'Obrisan korisnik',
  USER_ROLE_CHANGED: 'Promena uloge',
  USER_ACTIVATED: 'Aktiviran korisnik',
  USER_DEACTIVATED: 'Deaktiviran korisnik',
  USER_PASSWORD_RESET: 'Reset lozinke',
  USER_SESSIONS_REVOKED: 'Odjava sa svih uređaja',
  ORGANIZATION_CREATED: 'Kreirana firma',
  ORGANIZATION_DELETED: 'Obrisana firma',
  ORGANIZATION_LIMITS_CHANGED: 'Promena limita',
  ORGANIZATION_FEATURES_CHANGED: 'Promena dodatnih opcija',
  ORGANIZATION_SUSPENDED: 'Suspendovana firma',
  ORGANIZATION_ACTIVATED: 'Aktivirana firma',
  ORGANIZATION_EXPORTED: 'Izvezeni podaci firme',
  VEHICLE_CREATED: 'Dodato vozilo',
  VEHICLE_DELETED: 'Obrisano vozilo',
  VEHICLE_ENABLED: 'Aktivirano vozilo',
  VEHICLE_DISABLED: 'Deaktivirano vozilo',
  INVOICE_CREATED: 'Izdata faktura',
  INVOICE_VOIDED: 'Poništena faktura (obrisana vožnja)',
  EXPENSE_CREATED: 'Unet trošak',
  EXPENSE_DELETED: 'Obrisan trošak',
  DRIVER_LINK_CREATED: 'Napravljen link za vozača',
  DRIVER_LINK_REVOKED: 'Ukinut link za vozača',
  DRIVER_LINK_VIEWED: 'Prikazan link za vozača',
  DRIVER_TRIP_CONFIRMED: 'Vozač potvrdio zaduženje',
  DRIVER_ADVANCE_ACCEPTED: 'Vozač prihvatio akontaciju',
  PAYMENT_CARD_SAVED: 'Sačuvana kartica za plaćanje',
  DRIVER_REPORT_SUBMITTED: 'Vozač poslao podatke',
  DRIVER_REPORT_ACCEPTED: 'Obrađen unos vozača',
  DRIVER_REPORT_RETURNED: 'Unos vraćen vozaču',
  VEHICLE_FAULT_REPORTED: 'Vozač prijavio kvar',
  VEHICLE_FAULT_UPDATED: 'Izmenjen status kvara',
  VEHICLE_FAULT_EDITED: 'Kancelarija ispravila prijavu kvara',
  VEHICLE_FAULT_CHECKED: 'Majstor pregledao kvar',
  VEHICLE_WORK_ORDER_SAVED: 'Sačuvan radni nalog',
  DRIVER_TOOL_SAVED: 'Sačuvano zaduženje alata',
  DRIVER_TOOL_RESPONDED: 'Vozač odgovorio na zaduženje alata',
  DRIVER_FUEL_ENTRY_SUBMITTED: 'Vozač poslao slobodan unos dizela',
  DRIVER_FUEL_ENTRY_REVIEWED: 'Obrađen slobodan unos dizela',
  DRIVER_FUEL_ENTRY_EDITED: 'Kancelarija ispravila slobodan unos dizela',
  SEF_SETTINGS_CHANGED: 'Promena SEF podešavanja',
  SEF_INVOICE_SENT: 'Račun poslat na SEF',
  SEF_INVOICE_CANCELLED: 'Račun otkazan na SEF-u',
  SEF_INVOICE_STORNO: 'Račun storniran na SEF-u',
  SEF_INVOICE_REISSUED: 'Stornirana faktura ponovo fakturisana',
  SEF_PURCHASE_INVOICE_ACCEPTED: 'Ulazni račun prihvaćen na SEF-u',
  SEF_PURCHASE_INVOICE_REJECTED: 'Ulazni račun odbijen na SEF-u',
};

export const AUDIT_ENTITY_TYPES = [
  'User',
  'Organization',
  'Vehicle',
  'TripBillingDocument',
  'PaymentCard',
  'CompanyExpense',
  'Driver',
  'Trip',
  'VehicleFault',
  'VehicleWorkOrder',
  'DriverTool',
  'DriverFuelEntry',
  'SefInvoice',
  'SefPurchaseInvoice',
] as const;

export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export interface AuditEventDto {
  id: string;
  createdAt: string;
  action: AuditAction;
  entityType: string;
  entityId: string | null;
  /** Null for a failed sign-in with an unknown username, or once the user is deleted. */
  actor: { id: string; username: string } | null;
  organization: { id: string; name: string } | null;
  /** What changed, e.g. the username tried or old and new limits. Never secrets. */
  metadata: Record<string, unknown> | null;
  ip: string | null;
}

/** Every action the API writes to the finance log (`recordFinanceAudit`). */
export const FINANCE_AUDIT_ACTIONS = [
  'ALLOCATION_CREATED',
  'ALLOCATION_REVERSED',
  'ALLOCATION_PLAN_CONFIRMED',
  'ALLOCATION_ROUNDED',
  'COUNTERPARTY_LINKED',
  'PAYMENT_DELETED',
  'OPENING_DRAFT_CREATED',
  'OPENING_DRAFT_UPDATED',
  'OPENING_CONFIRMED',
  'OPENING_REVERSED',
] as const;

export type FinanceAuditAction = (typeof FINANCE_AUDIT_ACTIONS)[number];

export const FINANCE_AUDIT_ACTION_LABELS: Record<string, string> = {
  ALLOCATION_CREATED: 'Uplata povezana sa računom',
  ALLOCATION_REVERSED: 'Poništeno povezivanje uplate',
  ALLOCATION_PLAN_CONFIRMED: 'Potvrđen raspored uplate',
  ALLOCATION_ROUNDED: 'Zaokružena razlika na fakturi',
  COUNTERPARTY_LINKED: 'Uplata povezana sa strankom',
  PAYMENT_DELETED: 'Obrisana transakcija',
  OPENING_DRAFT_CREATED: 'Kreiran nacrt početnog stanja',
  OPENING_DRAFT_UPDATED: 'Izmenjen nacrt početnog stanja',
  OPENING_CONFIRMED: 'Potvrđeno početno stanje',
  OPENING_REVERSED: 'Stornirano početno stanje',
} satisfies Record<FinanceAuditAction, string>;

/** An entry of the finance log kept by transactions, opening balances and settlements. */
export interface AdminFinanceAuditEventDto {
  id: string;
  createdAt: string;
  action: string;
  entityId: string;
  reason: string | null;
  actor: { id: string; username: string } | null;
  organization: { id: string; name: string };
}
