'use client';

import {
  ORGANIZATION_FEATURE_LABELS,
  ORGANIZATION_FEATURES,
  type OrganizationDto,
} from '@rental-admin/shared';
import { useState } from 'react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useUpdateOrganizationFeatures } from '@/features/admin/hooks/use-update-organization-features';
import { cn } from '@/lib/utils';

/** Paid extras of one organization, each with an on/off switch that takes effect at once. */
export function OrganizationFeaturesCard({ organization }: { organization: OrganizationDto }) {
  const mutation = useUpdateOrganizationFeatures();
  // What the user has just switched, shown at once; dropped when the server's answer is in, so
  // a failed save falls back to the stored value.
  const [pending, setPending] = useState<Partial<OrganizationDto['features']>>({});
  const shown = { ...organization.features, ...pending };

  return (
    <Card className="shadow-none">
      <CardHeader>
        <CardTitle>Dodatne opcije</CardTitle>
        <CardDescription>
          Plaćaju se posebno. Isključivanje sakriva opciju i ništa ne briše; podaci se vraćaju kad
          se opcija ponovo uključi.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {ORGANIZATION_FEATURES.map((feature) => {
          const enabled = shown[feature];
          const { title, description } = ORGANIZATION_FEATURE_LABELS[feature];
          const id = `feature-${feature}`;

          return (
            <div key={feature} className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <p id={`${id}-label`} className="text-sm font-medium">
                  {title}
                </p>
                <p id={`${id}-description`} className="text-muted-foreground text-xs">
                  {description}
                </p>
              </div>
              <button
                id={id}
                type="button"
                role="switch"
                aria-checked={enabled}
                aria-labelledby={`${id}-label`}
                aria-describedby={`${id}-description`}
                onClick={() => {
                  setPending((current) => ({ ...current, [feature]: !enabled }));
                  mutation.mutate(
                    {
                      id: organization.id,
                      body: { ...shown, [feature]: !enabled },
                      before: shown,
                    },
                    { onSettled: () => setPending({}) },
                  );
                }}
                className={cn(
                  'focus-visible:ring-ring flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:ring-2 focus-visible:outline-none',
                  enabled ? 'bg-primary' : 'bg-input',
                )}
              >
                <span
                  className={cn(
                    'bg-background block size-5 rounded-full shadow-sm transition-transform duration-200',
                    enabled && 'translate-x-5',
                  )}
                />
              </button>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
