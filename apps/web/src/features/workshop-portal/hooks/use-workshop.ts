'use client';

import type {
  WorkOrderWriteRequest,
  WorkshopFaultDismissRequest,
  WorkshopFaultFilter,
} from '@rental-admin/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { isDriverLinkInvalid } from '@/features/driver-portal/lib/portal';
import {
  createWorkOrder,
  dismissWorkshopFault,
  fetchWorkOrder,
  fetchWorkshopFilePreview,
  fetchWorkshopFault,
  fetchWorkshopFaults,
  fetchWorkshopSummary,
  fetchWorkshopVehicle,
  fetchWorkshopVehicles,
  updateWorkOrder,
} from '@/features/workshop-portal/api/workshop-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys } from '@/lib/query-keys';

const retry = (failureCount: number, error: unknown) =>
  !isDriverLinkInvalid(error) && failureCount < 2;

const showError = (error: unknown) =>
  toast.error('Nije sačuvano.', { description: getApiErrorMessage(error) });

export const useWorkshopSummary = (token: string) =>
  useQuery({
    queryKey: queryKeys.workshop.summary(token),
    queryFn: ({ signal }) => fetchWorkshopSummary(token, signal),
    retry,
  });

export const useWorkshopFaults = (token: string, filter: WorkshopFaultFilter) =>
  useQuery({
    queryKey: queryKeys.workshop.faults(token, filter),
    queryFn: ({ signal }) => fetchWorkshopFaults(token, filter, signal),
    placeholderData: (previous) => previous,
    retry,
  });

export const useWorkshopFault = (token: string, faultId: string) =>
  useQuery({
    queryKey: queryKeys.workshop.fault(token, faultId),
    queryFn: ({ signal }) => fetchWorkshopFault(token, faultId, signal),
    retry,
  });

export const useWorkshopVehicles = (token: string) =>
  useQuery({
    queryKey: queryKeys.workshop.vehicles(token),
    queryFn: ({ signal }) => fetchWorkshopVehicles(token, signal),
    retry,
  });

export const useWorkshopVehicle = (token: string, vehicleId: string) =>
  useQuery({
    queryKey: queryKeys.workshop.vehicle(token, vehicleId),
    queryFn: ({ signal }) => fetchWorkshopVehicle(token, vehicleId, signal),
    retry,
  });

export const useWorkOrder = (token: string, workOrderId: string) =>
  useQuery({
    queryKey: queryKeys.workshop.workOrder(token, workOrderId),
    queryFn: ({ signal }) => fetchWorkOrder(token, workOrderId, signal),
    retry,
  });

/** Everything in the workshop can change after a save; the driver's own fault list too. */
const useInvalidateWorkshop = (token: string) => {
  const queryClient = useQueryClient();

  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.workshop.all(token) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.driverPortal.faults(token) }),
    ]);
};

export const useDismissWorkshopFault = (token: string, faultId: string) => {
  const invalidate = useInvalidateWorkshop(token);

  return useMutation({
    mutationFn: (input: WorkshopFaultDismissRequest) => dismissWorkshopFault(token, faultId, input),
    onSuccess: async () => {
      toast.success('Prijava je zatvorena. Vozač vidi vaš nalaz.');
      await invalidate();
    },
    onError: showError,
  });
};

export const useSaveWorkOrder = (token: string, workOrderId: string | null) => {
  const invalidate = useInvalidateWorkshop(token);

  return useMutation({
    mutationFn: (input: WorkOrderWriteRequest) =>
      workOrderId ? updateWorkOrder(token, workOrderId, input) : createWorkOrder(token, input),
    onSuccess: async (result) => {
      toast.success(
        result.workOrder.status === 'DONE'
          ? 'Nalog je završen. Vozač vidi da je kvar rešen.'
          : `Radni nalog #${result.workOrder.number} je sačuvan.`,
      );
      await invalidate();
    },
    onError: showError,
  });
};

/** Opens a fault photo or a work order picture in a new tab (opened in the click, so it is allowed). */
export const useWorkshopFilePreview = (token: string) =>
  useMutation({
    mutationFn: async ({ fileId, tab }: { fileId: string; tab: Window | null }) => {
      try {
        const result = await fetchWorkshopFilePreview(token, fileId);

        if (tab) {
          tab.opener = null;
          tab.location.replace(result.previewUrl);
        } else {
          window.open(result.previewUrl, '_blank', 'noopener,noreferrer');
        }

        return result;
      } catch (error) {
        tab?.close();
        throw error;
      }
    },
    onError: (error) => {
      toast.error('Slika nije otvorena.', { description: getApiErrorMessage(error) });
    },
  });
