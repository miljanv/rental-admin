import type { DriverExpensePaymentMethod } from './driver-portal';
import type { FuelLogFuelType } from './fuel-log';
import type { VehicleWorkOrderStatus } from './workshop';

/** A vehicle as the driver portal offers it in a picker. */
export interface DriverPortalVehicleOptionDto {
  id: string;
  licensePlate: string;
  make: string;
  model: string;
}

/** A vehicle in the portal's pickers, with its last known odometer to type against. */
export interface DriverPortalVehicleChoiceDto extends DriverPortalVehicleOptionDto {
  currentMileage: number;
}

export interface WorkplaceFileDto {
  id: string;
  originalName: string;
}

// ---------------------------------------------------------------------------
// Faults (kvarovi)
// ---------------------------------------------------------------------------

export const VEHICLE_FAULT_STATUSES = [
  'REPORTED',
  'IN_REPAIR',
  'WAITING_PART',
  'RESOLVED',
  'NOT_A_FAULT',
] as const;
export type VehicleFaultStatus = (typeof VEHICLE_FAULT_STATUSES)[number];

export const VEHICLE_FAULT_STATUS_LABELS: Record<VehicleFaultStatus, string> = {
  REPORTED: 'Prijavljeno',
  IN_REPAIR: 'U popravci',
  WAITING_PART: 'Čeka deo',
  RESOLVED: 'Rešeno',
  NOT_A_FAULT: 'Pregledano – nije kvar',
};

/** Statuses after which nothing is left to do on the fault. */
export const CLOSED_VEHICLE_FAULT_STATUSES: readonly VehicleFaultStatus[] = [
  'RESOLVED',
  'NOT_A_FAULT',
];

/** The work order opened for a fault, as far as the fault lists need it. */
export interface VehicleFaultWorkOrderRefDto {
  id: string;
  number: number;
  status: VehicleWorkOrderStatus;
}

export interface VehicleFaultDto {
  id: string;
  vehicle: DriverPortalVehicleOptionDto;
  driver: { id: string; name: string } | null;
  reportedAt: string;
  odometerKm: number;
  description: string;
  file: WorkplaceFileDto | null;
  status: VehicleFaultStatus;
  officeNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  workOrder: VehicleFaultWorkOrderRefDto | null;
}

// ---------------------------------------------------------------------------
// Tools (zaduženje alata)
// ---------------------------------------------------------------------------

export const DRIVER_TOOL_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'DECLINED',
  'LOST',
  'RETURNED',
] as const;
export type DriverToolStatus = (typeof DRIVER_TOOL_STATUSES)[number];

export const DRIVER_TOOL_SOURCES = ['OFFICE', 'DRIVER'] as const;
export type DriverToolSource = (typeof DRIVER_TOOL_SOURCES)[number];

export const DRIVER_TOOL_STATUS_LABELS: Record<DriverToolStatus, string> = {
  PENDING: 'Čeka potvrdu',
  CONFIRMED: 'Potvrđeno',
  DECLINED: 'Nije primljeno',
  LOST: 'Izgubljeno',
  RETURNED: 'Razduženo',
};

/** "Čeka vozača" or "Čeka kancelariju": who has to answer a pending tool. */
export const driverToolStatusLabel = (tool: {
  status: DriverToolStatus;
  source: DriverToolSource;
}): string =>
  tool.status === 'PENDING'
    ? tool.source === 'DRIVER'
      ? 'Čeka kancelariju'
      : 'Čeka vozača'
    : DRIVER_TOOL_STATUS_LABELS[tool.status];

export interface DriverToolDto {
  id: string;
  driverId: string;
  vehicle: { id: string; licensePlate: string } | null;
  name: string;
  quantity: number;
  source: DriverToolSource;
  status: DriverToolStatus;
  assignedAt: string;
  respondedAt: string | null;
  lostAt: string | null;
  lostNote: string | null;
  returnedAt: string | null;
  note: string | null;
}

// ---------------------------------------------------------------------------
// Free diesel entries (slobodan unos dizela)
// ---------------------------------------------------------------------------

export const DRIVER_FUEL_ENTRY_STATUSES = ['PENDING', 'ACCEPTED', 'REJECTED'] as const;
export type DriverFuelEntryStatus = (typeof DRIVER_FUEL_ENTRY_STATUSES)[number];

export const DRIVER_FUEL_ENTRY_STATUS_LABELS: Record<DriverFuelEntryStatus, string> = {
  PENDING: 'Poslato',
  ACCEPTED: 'Prihvaćeno',
  REJECTED: 'Odbijeno',
};

export interface DriverFuelEntryDto {
  id: string;
  driver: { id: string; name: string };
  vehicle: DriverPortalVehicleOptionDto;
  /** Local "yyyy-mm-ddTHH:mm". */
  fueledAt: string;
  odometerKm: number;
  liters: number;
  amount: number;
  fuelType: FuelLogFuelType;
  paymentMethod: DriverExpensePaymentMethod;
  paymentCard: { id: string; name: string } | null;
  file: WorkplaceFileDto | null;
  note: string | null;
  status: DriverFuelEntryStatus;
  rejectionReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

/** A tool that needs the office, with whose it is. */
export interface DriverToolAttentionDto extends DriverToolDto {
  driverName: string;
}

/** What the office still has to look at, for the "Unosi vozača" badge. */
export interface DriverWorkplacePendingDto {
  faults: number;
  fuelEntries: number;
  tools: number;
  /** Vehicles with workshop changes the office has not opened yet (0 without the workshop). */
  workshopUpdates: number;
}
