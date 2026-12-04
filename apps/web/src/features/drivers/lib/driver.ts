import type { DriverDto } from '@rental-admin/shared';

import type { DriverFormValues } from '@/features/drivers/schemas/driver-form-schema';

export const driverFullName = (driver: Pick<DriverDto, 'firstName' | 'lastName'>): string =>
  `${driver.firstName} ${driver.lastName}`.trim();

export const toDriverFormValues = (driver: DriverDto): DriverFormValues => ({
  firstName: driver.firstName,
  lastName: driver.lastName,
  jmbg: driver.jmbg ?? '',
  dateOfBirth: driver.dateOfBirth ?? '',
  residencePlace: driver.residencePlace,
  residenceAddress: driver.residenceAddress,
  educationLevel: driver.educationLevel,
  idCardNumber: driver.idCardNumber,
  drivingLicenseNumber: driver.drivingLicenseNumber,
  drivingLicenseCategory: driver.drivingLicenseCategory,
  licenseNumber: driver.licenseNumber,
  phone: driver.phone,
  email: driver.email,
  jobTitle: driver.jobTitle,
  status: driver.status,
  employmentType: driver.employmentType,
});

/** The driver portal address for a link token, on the site the office is using. */
export const driverPortalUrl = (origin: string, token: string): string =>
  `${origin.replace(/\/$/, '')}/v/${encodeURIComponent(token)}`;
