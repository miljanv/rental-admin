import { z } from 'zod';

import { VEHICLE_STATUSES } from '../types/vehicle';
import { VEHICLE_WORK_ORDER_STATUSES } from '../types/workshop';
import { isoDateSchema } from './driver';
import { vehicleIdSchema } from './vehicle';
import { optionalFileId } from './vehicle-document';

const recordIdSchema = z.string().trim().min(1, 'Unos je obavezan.').max(64);

const optionalText = (max: number, label: string) =>
  z
    .union([
      z.string().trim().max(max, `${label} sme imati najviše ${max} karaktera.`),
      z.literal(''),
      z.null(),
    ])
    .optional()
    .transform((value) => (value ? value : null));

/** Free text that may be left empty; stored as "" rather than null. */
const longText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} sme imati najviše ${max} karaktera.`).optional().default('');

const optionalNumber = (schema: z.ZodNumber) =>
  z
    .union([schema, z.nan(), z.null()])
    .optional()
    .transform((value) =>
      value === undefined || value === null || Number.isNaN(value) ? null : value,
    );

const optionalLocalDateTime = z
  .union([
    z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Unesite datum i vreme.'),
    z.literal(''),
    z.null(),
  ])
  .optional()
  .transform((value) => (value ? value : null));

const optionalIsoDate = z
  .union([isoDateSchema, z.literal(''), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

export const workshopFaultParamsSchema = z.object({ id: recordIdSchema });
export type WorkshopFaultParams = z.output<typeof workshopFaultParamsSchema>;

export const workshopWorkOrderParamsSchema = z.object({ id: recordIdSchema });
export type WorkshopWorkOrderParams = z.output<typeof workshopWorkOrderParamsSchema>;

export const workshopVehicleParamsSchema = z.object({ id: vehicleIdSchema });
export type WorkshopVehicleParams = z.output<typeof workshopVehicleParamsSchema>;

export const WORKSHOP_FAULT_FILTERS = ['all', 'open', 'closed'] as const;
export type WorkshopFaultFilter = (typeof WORKSHOP_FAULT_FILTERS)[number];

export const workshopFaultListQuerySchema = z.object({
  filter: z.enum(WORKSHOP_FAULT_FILTERS).default('all'),
});
export type WorkshopFaultListQuery = z.output<typeof workshopFaultListQuerySchema>;

/** The mechanic checked a fault and found nothing to repair: close it and tell the driver why. */
export const workshopFaultDismissSchema = z.object({
  note: z
    .string()
    .trim()
    .min(3, 'Napišite vozaču šta ste utvrdili.')
    .max(1000, 'Nalaz sme imati najviše 1000 karaktera.'),
  vehicleStatus: z.enum(VEHICLE_STATUSES),
});

export type WorkshopFaultDismissInput = z.input<typeof workshopFaultDismissSchema>;
export type WorkshopFaultDismissRequest = z.output<typeof workshopFaultDismissSchema>;

/**
 * A work order as the mechanic saves it. `faultId` ties it to a driver's report (only when it is
 * created); `vehicleStatus` says whether the vehicle may be driven; `driverNote` is shown to the
 * driver on the fault.
 */
export const workOrderWriteSchema = z
  .object({
    vehicleId: vehicleIdSchema.min(1, 'Izaberite vozilo.'),
    faultId: z
      .union([recordIdSchema, z.literal(''), z.null()])
      .optional()
      .transform((value) => (value ? value : null)),
    status: z.enum(VEHICLE_WORK_ORDER_STATUSES),
    vehicleStatus: z.enum(VEHICLE_STATUSES),
    startedAt: optionalLocalDateTime,
    odometerKm: optionalNumber(
      z
        .number()
        .int('Stanje km sata mora biti ceo broj.')
        .min(0, 'Stanje km sata ne može biti negativno.')
        .max(9_999_999, 'Stanje km sata nije ispravno.'),
    ),
    workDone: longText(4000, 'Opis radova'),
    partsUsed: longText(2000, 'Spisak delova'),
    laborHours: optionalNumber(
      z
        .number()
        .min(0, 'Radni sati ne mogu biti negativni.')
        .max(1000, 'Radni sati nisu ispravni.'),
    ),
    externalService: z.boolean().default(false),
    externalServiceName: optionalText(200, 'Naziv servisa'),
    externalAmount: optionalNumber(
      z.number().min(0, 'Iznos ne može biti negativan.').max(100_000_000, 'Iznos nije ispravan.'),
    ),
    receiptFileId: optionalFileId,
    beforePhotoFileId: optionalFileId,
    afterPhotoFileId: optionalFileId,
    waitingPart: optionalText(300, 'Naziv dela'),
    partExpectedAt: optionalIsoDate,
    driverNote: optionalText(1000, 'Napomena za vozača'),
  })
  .superRefine((value, ctx) => {
    if (value.status === 'DONE' && !value.workDone) {
      ctx.addIssue({
        code: 'custom',
        path: ['workDone'],
        message: 'Upišite izvršene radove pre nego što završite nalog.',
      });
    }

    if (value.status === 'WAITING_PART' && !value.waitingPart) {
      ctx.addIssue({ code: 'custom', path: ['waitingPart'], message: 'Upišite koji deo se čeka.' });
    }

    if (value.externalService && !value.externalServiceName) {
      ctx.addIssue({
        code: 'custom',
        path: ['externalServiceName'],
        message: 'Upišite naziv spoljnog servisa.',
      });
    }
  })
  .transform((value) => ({
    ...value,
    externalServiceName: value.externalService ? value.externalServiceName : null,
    externalAmount: value.externalService ? value.externalAmount : null,
    receiptFileId: value.externalService ? value.receiptFileId : null,
    waitingPart: value.status === 'WAITING_PART' ? value.waitingPart : null,
    partExpectedAt: value.status === 'WAITING_PART' ? value.partExpectedAt : null,
  }));

export type WorkOrderWriteInput = z.input<typeof workOrderWriteSchema>;
export type WorkOrderWriteRequest = z.output<typeof workOrderWriteSchema>;
