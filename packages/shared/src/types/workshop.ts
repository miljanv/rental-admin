import type {
  DriverPortalVehicleOptionDto,
  VehicleFaultDto,
  WorkplaceFileDto,
} from './driver-workplace';
import type { VehicleStatus } from './vehicle';

// ---------------------------------------------------------------------------
// Work orders (radni nalozi)
// ---------------------------------------------------------------------------

export const VEHICLE_WORK_ORDER_STATUSES = [
  'DIAGNOSIS',
  'IN_REPAIR',
  'WAITING_PART',
  'DONE',
] as const;
export type VehicleWorkOrderStatus = (typeof VEHICLE_WORK_ORDER_STATUSES)[number];

export const VEHICLE_WORK_ORDER_STATUS_LABELS: Record<VehicleWorkOrderStatus, string> = {
  DIAGNOSIS: 'Dijagnostika',
  IN_REPAIR: 'U popravci',
  WAITING_PART: 'Čeka deo',
  DONE: 'Završeno',
};

/** What the driver sees on the fault while the work order is in each status. */
export const WORK_ORDER_FAULT_STATUS = {
  DIAGNOSIS: 'IN_REPAIR',
  IN_REPAIR: 'IN_REPAIR',
  WAITING_PART: 'WAITING_PART',
  DONE: 'RESOLVED',
} as const satisfies Record<VehicleWorkOrderStatus, VehicleFaultDto['status']>;

/** How the workshop words the vehicle's status: may it be driven? */
export const WORKSHOP_VEHICLE_STATUS_LABELS: Record<VehicleStatus, string> = {
  ACTIVE: 'Može u vožnju',
  IN_SERVICE: 'Samo do radionice',
  OUT_OF_SERVICE: 'Van upotrebe',
};

export interface VehicleWorkOrderDto {
  id: string;
  number: number;
  vehicle: DriverPortalVehicleOptionDto;
  faultId: string | null;
  mechanic: { id: string; name: string } | null;
  status: VehicleWorkOrderStatus;
  /** Local "yyyy-mm-ddTHH:mm". */
  startedAt: string | null;
  odometerKm: number | null;
  workDone: string;
  partsUsed: string;
  laborHours: number | null;
  externalService: boolean;
  externalServiceName: string | null;
  externalAmount: number | null;
  receiptFile: WorkplaceFileDto | null;
  beforePhoto: WorkplaceFileDto | null;
  afterPhoto: WorkplaceFileDto | null;
  waitingPart: string | null;
  partExpectedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Workshop portal
// ---------------------------------------------------------------------------

/** A vehicle in the workshop's fleet list. */
export interface WorkshopVehicleDto extends DriverPortalVehicleOptionDto {
  status: VehicleStatus;
  currentMileage: number;
  openFaults: number;
  openWorkOrders: number;
}

/** A driver's fault as the mechanic opens it: with the driver's phone and the work order. */
export interface WorkshopFaultDetailDto {
  fault: VehicleFaultDto;
  driverPhone: string | null;
  vehicle: WorkshopVehicleDto;
  workOrder: VehicleWorkOrderDto | null;
}

/** A work order with what the screen needs around it. */
export interface WorkshopWorkOrderDetailDto {
  workOrder: VehicleWorkOrderDto;
  fault: VehicleFaultDto | null;
  driverPhone: string | null;
  vehicle: WorkshopVehicleDto;
}

/** One vehicle's card in the workshop: faults and work orders, newest first. */
export interface WorkshopVehicleHistoryDto {
  vehicle: WorkshopVehicleDto;
  faults: VehicleFaultDto[];
  workOrders: VehicleWorkOrderDto[];
}

/** Counts for the workshop start screen. */
export interface WorkshopSummaryDto {
  newFaults: number;
  openFaults: number;
  vehicles: number;
}

// ---------------------------------------------------------------------------
// Office
// ---------------------------------------------------------------------------

/** A vehicle the workshop took off the road that still has trips assigned. */
export interface VehicleOffRoadWarningDto {
  vehicle: DriverPortalVehicleOptionDto;
  status: VehicleStatus;
  trips: Array<{
    id: string;
    departureDate: string;
    origin: string;
    destination: string;
  }>;
}
