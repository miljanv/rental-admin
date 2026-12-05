'use client';

import type { CompanyProfileDto } from '@rental-admin/shared';
import { useEffect, useRef } from 'react';

import { useCompanyProfile } from '@/features/company-profile/hooks/use-company-profile';

/**
 * Runs `fill` once when the firm profile arrives, so a document form can prefill the firm's
 * city, address or activity. `fill` should only write fields that are still empty, which keeps
 * values the user typed or loaded from an earlier version of the document.
 */
export const useFillCompanyDefaults = (fill: (company: CompanyProfileDto) => void): void => {
  const { data } = useCompanyProfile();
  const filled = useRef(false);

  // `fill` is usually an inline closure; the ref keeps it to one run per form.
  useEffect(() => {
    if (data && !filled.current) {
      filled.current = true;
      fill(data);
    }
  }, [data, fill]);
};
