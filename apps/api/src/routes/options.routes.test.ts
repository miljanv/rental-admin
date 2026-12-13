import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { app } from '../app';
import type * as AuthService from '../services/auth.service';
import type * as ContractService from '../services/contract.service';
import * as contractService from '../services/contract.service';
import type * as DriverService from '../services/driver.service';
import * as driverService from '../services/driver.service';
import type * as PartnerService from '../services/partner.service';
import * as partnerService from '../services/partner.service';
import type * as SupplierService from '../services/supplier.service';
import * as supplierService from '../services/supplier.service';
import type * as VehicleService from '../services/vehicle.service';
import * as vehicleService from '../services/vehicle.service';
import { testAuthHeader } from '../test/auth-header';

vi.mock('../services/auth.service', async (importOriginal) => ({
  ...(await importOriginal<typeof AuthService>()),
  findActiveAuthUser: vi.fn(async (id: string) => ({
    id,
    username: 'admin',
    role: 'USER' as const,
    organizationId: 'org-test',
    organizationName: 'Test firma',
    mustChangePassword: false,
  })),
}));

vi.mock('../services/partner.service', async (importOriginal) => ({
  ...(await importOriginal<typeof PartnerService>()),
  listPartnerOptions: vi.fn(),
  getPartner: vi.fn(),
}));
vi.mock('../services/supplier.service', async (importOriginal) => ({
  ...(await importOriginal<typeof SupplierService>()),
  listSupplierOptions: vi.fn(),
  getSupplier: vi.fn(),
}));
vi.mock('../services/driver.service', async (importOriginal) => ({
  ...(await importOriginal<typeof DriverService>()),
  listDriverOptions: vi.fn(),
  getDriver: vi.fn(),
}));
vi.mock('../services/vehicle.service', async (importOriginal) => ({
  ...(await importOriginal<typeof VehicleService>()),
  listVehicleOptions: vi.fn(),
  getVehicle: vi.fn(),
}));
vi.mock('../services/contract.service', async (importOriginal) => ({
  ...(await importOriginal<typeof ContractService>()),
  listContractOptions: vi.fn(),
  getContract: vi.fn(),
}));

const auth = testAuthHeader();

describe('picker option routes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(partnerService.listPartnerOptions).mockResolvedValue([]);
    vi.mocked(supplierService.listSupplierOptions).mockResolvedValue([]);
    vi.mocked(driverService.listDriverOptions).mockResolvedValue([]);
    vi.mocked(vehicleService.listVehicleOptions).mockResolvedValue([]);
    vi.mocked(contractService.listContractOptions).mockResolvedValue([]);
  });

  it.each([
    ['partners', () => partnerService.listPartnerOptions, () => partnerService.getPartner],
    ['suppliers', () => supplierService.listSupplierOptions, () => supplierService.getSupplier],
    ['drivers', () => driverService.listDriverOptions, () => driverService.getDriver],
    ['vehicles', () => vehicleService.listVehicleOptions, () => vehicleService.getVehicle],
    ['contracts', () => contractService.listContractOptions, () => contractService.getContract],
  ])('serves /%s/options as a list, not as a record id', async (resource, options, detail) => {
    const response = await request(app).get(`/api/v1/${resource}/options`).set(auth);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, data: [] });
    expect(options()).toHaveBeenCalledTimes(1);
    expect(detail()).not.toHaveBeenCalled();
  });

  it('requires a bearer token', async () => {
    const response = await request(app).get('/api/v1/vehicles/options');

    expect(response.status).toBe(401);
    expect(vehicleService.listVehicleOptions).not.toHaveBeenCalled();
  });

  it('passes the driver kind and status filters through', async () => {
    const response = await request(app)
      .get('/api/v1/drivers/options?kind=mechanics&status=ACTIVE')
      .set(auth);

    expect(response.status).toBe(200);
    expect(driverService.listDriverOptions).toHaveBeenCalledWith({
      kind: 'mechanics',
      status: 'ACTIVE',
    });
  });

  it('defaults the driver kind to all', async () => {
    await request(app).get('/api/v1/drivers/options').set(auth);

    expect(driverService.listDriverOptions).toHaveBeenCalledWith({ kind: 'all' });
  });

  it('reads the vehicle enabled filter as a boolean', async () => {
    await request(app).get('/api/v1/vehicles/options?enabled=true').set(auth);

    expect(vehicleService.listVehicleOptions).toHaveBeenCalledWith({ enabled: true });
  });

  it('rejects an unknown driver kind', async () => {
    const response = await request(app).get('/api/v1/drivers/options?kind=bosses').set(auth);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});
