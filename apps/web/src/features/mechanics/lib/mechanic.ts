import { MECHANIC_JOB_TITLE, type DriverDto } from '@rental-admin/shared';

import type { DriverFormValues } from '@/features/drivers/schemas/driver-form-schema';
import { toDriverFormValues } from '@/features/drivers/lib/driver';
import { EMPTY_DRIVER_FORM } from '@/features/drivers/schemas/driver-form-schema';

/**
 * A mechanic is stored as an employee with the mechanic's job title. The form shows only name,
 * address and phone; the identity and licence fields stay empty for a new one and are kept as
 * they are for an existing one.
 */
export const mechanicFormDefaults = (mechanic?: DriverDto): DriverFormValues =>
  mechanic ? toDriverFormValues(mechanic) : { ...EMPTY_DRIVER_FORM, jobTitle: MECHANIC_JOB_TITLE };
