'use client';

import { useAllDrivers } from '@/features/drivers/hooks/use-all-drivers';
import { useAllVehicles } from '@/features/vehicles/hooks/use-all-vehicles';
import { selectableVehicles, vehicleLabel } from '@/features/vehicles/lib/vehicle';
import { sortAlphabetically } from '@/lib/sort-options';

interface PickerOption {
  id: string;
  label: string;
}

/**
 * Vehicles and drivers the office can move a driver's entry to. The ones the entry already has are
 * always offered, even when the vehicle was switched off or the driver is no longer active.
 */
export const useEntryPickers = (current: {
  vehicle: { id: string; licensePlate: string; make: string; model: string };
  driver: { id: string; name: string } | null;
}): { vehicles: PickerOption[]; drivers: PickerOption[]; isPending: boolean } => {
  const vehiclesQuery = useAllVehicles();
  const driversQuery = useAllDrivers({ status: 'ACTIVE' });

  const vehicles = sortAlphabetically(
    selectableVehicles(vehiclesQuery.data?.vehicles ?? [], [current.vehicle.id]),
    vehicleLabel,
  ).map((vehicle) => ({ id: vehicle.id, label: vehicleLabel(vehicle) }));

  const drivers = sortAlphabetically(
    driversQuery.data?.drivers ?? [],
    (driver) => `${driver.firstName} ${driver.lastName}`,
  ).map((driver) => ({ id: driver.id, label: `${driver.firstName} ${driver.lastName}` }));

  return {
    vehicles: vehicles.some((vehicle) => vehicle.id === current.vehicle.id)
      ? vehicles
      : [{ id: current.vehicle.id, label: vehicleLabel(current.vehicle) }, ...vehicles],
    drivers:
      !current.driver || drivers.some((driver) => driver.id === current.driver?.id)
        ? drivers
        : [{ id: current.driver.id, label: current.driver.name }, ...drivers],
    isPending: vehiclesQuery.isPending || driversQuery.isPending,
  };
};
