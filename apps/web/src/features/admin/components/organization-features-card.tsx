'use client';

import {
  ORGANIZATION_FEATURE_LABELS,
  ORGANIZATION_FEATURES,
  type OrganizationDto,
} from '@rental-admin/shared';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useUpdateOrganizationFeatures } from '@/features/admin/hooks/use-update-organization-features';
import { cn } from '@/lib/utils';

/** Paid extras of one organization, each with an on/off switch that takes effect at once. */
export function OrganizationFeaturesCard({ organization }: { organization: OrganizationDto }) {
  const mutation = useUpdateOrganizationFeatures();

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
          const enabled = organization.features[feature];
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
                disabled={mutation.isPending}
                onClick={() =>
                  mutation.mutate({
                    id: organization.id,
                    body: { ...organization.features, [feature]: !enabled },
                    before: organization.features,
                  })
                }
                className={cn(
                  'focus-visible:ring-ring flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60',
                  enabled ? 'bg-primary justify-end' : 'bg-input justify-start',
                )}
              >
                <span className="bg-background block size-5 rounded-full shadow-sm" />
              </button>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
