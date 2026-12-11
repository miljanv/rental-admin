'use client';

import {
  ORGANIZATION_FEATURE_LABELS,
  ORGANIZATION_FEATURES,
  type OrganizationDto,
  type OrganizationFeaturesRequest,
} from '@rental-admin/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { updateOrganizationFeatures } from '@/features/admin/api/organizations-api';
import { getApiErrorMessage } from '@/lib/api-error';
import { queryKeys } from '@/lib/query-keys';

/** Switches a paid extra on or off for one organization. */
export const useUpdateOrganizationFeatures = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (variables: {
      id: string;
      body: OrganizationFeaturesRequest;
      before: OrganizationDto['features'];
    }) => updateOrganizationFeatures(variables.id, variables.body),
    onSuccess: async (organization, { before }) => {
      const changed = ORGANIZATION_FEATURES.find(
        (feature) => before[feature] !== organization.features[feature],
      );
      toast.success(
        changed
          ? `${ORGANIZATION_FEATURE_LABELS[changed].title}: ${organization.features[changed] ? 'uključeno' : 'isključeno'}.`
          : 'Dodatne opcije su sačuvane.',
        { description: organization.name },
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.organizations.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.organizationUsage.all }),
      ]);
    },
    onError: (error) => {
      toast.error('Promena nije sačuvana.', { description: getApiErrorMessage(error) });
    },
  });
};
