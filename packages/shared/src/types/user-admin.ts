import type { UserRole } from './auth';

/**
 * Paid extras the superadmin switches on per organization. Switching one off hides it and blocks
 * its API; the data it holds stays and comes back when it is switched on again.
 */
export interface OrganizationFeaturesDto {
  /** Workshop portal for mechanics: faults, work orders, vehicle off-road warnings. */
  workshop: boolean;
  /** SEF (Sistem e-faktura): the firm enters its own API key and sends invoices to SEF. */
  sef: boolean;
}

export const ORGANIZATION_FEATURES = ['workshop', 'sef'] as const;
export type OrganizationFeature = (typeof ORGANIZATION_FEATURES)[number];

export const ORGANIZATION_FEATURE_LABELS: Record<
  OrganizationFeature,
  { title: string; description: string }
> = {
  workshop: {
    title: 'Radionica (portal za majstora)',
    description:
      'Automehaničar kroz svoj link obrađuje prijave kvarova i vodi radne naloge; kancelarija vidi naloge i upozorenja za vozila van upotrebe.',
  },
  sef: {
    title: 'SEF (Sistem e-faktura)',
    description:
      'Firma u Podešavanjima unosi svoj SEF API ključ i šalje račune na SEF direktno iz aplikacije.',
  },
};

/** What counts against an organization's limits, next to the limits themselves (null = no limit). */
export interface OrganizationUsageDto {
  vehicles: number;
  maxVehicles: number | null;
  /** Active regular users; superadmins and deactivated users do not count. */
  users: number;
  maxUsers: number | null;
  /** Which paid extras the organization has switched on. */
  features: OrganizationFeaturesDto;
}

/** Company details the superadmin keeps on file. Every field is optional. */
export interface OrganizationProfileDto {
  /** PIB, 9 digits. */
  taxId: string | null;
  /** Matični broj, 8 digits. */
  registrationNumber: string | null;
  address: string | null;
  contactName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
}

/** A customer company and a few headline counts for the superadmin overview. */
export interface OrganizationDto {
  id: string;
  name: string;
  isActive: boolean;
  profile: OrganizationProfileDto;
  features: OrganizationFeaturesDto;
  usage: OrganizationUsageDto;
  userCount: number;
  vehicleCount: number;
  driverCount: number;
  tripCount: number;
  /** Latest sign-in of any of its users; null when nobody has signed in yet. */
  lastActivityAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Everything the superadmin sees on one organization's detail page. */
export interface OrganizationOverviewDto {
  organization: OrganizationDto;
  vehicles: { enabled: number; disabled: number; max: number | null };
  /** Regular users of the organization; only active ones count against the limit. */
  users: { active: number; inactive: number; max: number | null };
  drivers: number;
  trips: number;
  /** Issued invoices (računi), not pro forma ones. */
  invoices: number;
  /** Uploaded files and the bytes they take in storage. */
  files: number;
  storageBytes: number;
}

/** Headline numbers across every organization, for the top of the admin screen. */
export interface AdminSummaryDto {
  activeOrganizations: number;
  suspendedOrganizations: number;
  /** Vehicles that count against limits, i.e. enabled ones. */
  enabledVehicles: number;
  /** Active regular users; superadmins do not count. */
  activeUsers: number;
}

export interface ManagedUserDto {
  id: string;
  username: string;
  role: UserRole;
  isActive: boolean;
  organizationId: string | null;
  organizationName: string | null;
  /** How many vehicles this user personally added. */
  vehiclesCreated: number;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DeleteOrganizationResult {
  id: string;
  deleted: true;
}

export interface DeleteUserResult {
  id: string;
  deleted: true;
}
