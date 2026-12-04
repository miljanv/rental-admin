import type {
  VehicleFaultStatus,
  VehicleStatus,
  VehicleWorkOrderStatus,
} from '@rental-admin/shared';

import type { PortalTone } from '@/features/driver-portal/components/portal-ui';

const base = (token: string): string => `/v/${encodeURIComponent(token)}`;

/** Workshop addresses keep the link token in the path, like the driver portal's. */
export const workshopHref = {
  home: (token: string, tab?: 'sanduce' | 'park'): string =>
    tab && tab !== 'sanduce' ? `${base(token)}?tab=${tab}` : base(token),
  fault: (token: string, faultId: string): string =>
    `${base(token)}/radionica/kvar/${encodeURIComponent(faultId)}`,
  workOrder: (token: string, workOrderId: string): string =>
    `${base(token)}/radionica/nalog/${encodeURIComponent(workOrderId)}`,
  vehicle: (token: string, vehicleId: string): string =>
    `${base(token)}/radionica/vozilo/${encodeURIComponent(vehicleId)}`,
  newWorkOrder: (token: string, vehicleId: string): string =>
    `${base(token)}/radionica/vozilo/${encodeURIComponent(vehicleId)}/novi-nalog`,
};

export const FAULT_STATUS_TONES: Record<VehicleFaultStatus, PortalTone> = {
  REPORTED: 'red',
  IN_REPAIR: 'amber',
  WAITING_PART: 'blue',
  RESOLVED: 'green',
  NOT_A_FAULT: 'neutral',
};

export const WORK_ORDER_STATUS_TONES: Record<VehicleWorkOrderStatus, PortalTone> = {
  DIAGNOSIS: 'amber',
  IN_REPAIR: 'amber',
  WAITING_PART: 'blue',
  DONE: 'green',
};

export const VEHICLE_STATUS_TONES: Record<VehicleStatus, PortalTone> = {
  ACTIVE: 'green',
  IN_SERVICE: 'amber',
  OUT_OF_SERVICE: 'red',
};

/** Local "yyyy-mm-ddTHH:mm" of the phone's clock, for "work started now". */
export const localNowDateTime = (now: Date = new Date()): string => {
  const pad = (value: number) => String(value).padStart(2, '0');

  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours(),
  )}:${pad(now.getMinutes())}`;
};

/** "tel:" link that works with spaces and dashes in the stored number. */
export const phoneHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`;

/** "1 otvoren kvar", "3 otvorena kvara", "5 otvorenih kvarova"; "Nema" for zero. */
export const openFaultsLabel = (count: number): string => {
  if (count === 0) {
    return 'Nema';
  }

  const lastTwo = count % 100;
  const last = count % 10;

  if (last === 1 && lastTwo !== 11) {
    return `${count} otvoren kvar`;
  }

  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) {
    return `${count} otvorena kvara`;
  }

  return `${count} otvorenih kvarova`;
};
