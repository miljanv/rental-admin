import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { organization: { findUnique: vi.fn() } },
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: prismaMock }));

import { errorHandler } from './error-handler';
import { requireWorkshopFeature } from './require-workshop-feature';

const buildApp = () => {
  const app = express();
  app.get(
    '/workshop',
    (req, _res, next) => {
      req.driverAccess = { tokenId: 'tok_1', driverId: 'drv_1', organizationId: 'org_1' };
      next();
    },
    requireWorkshopFeature,
    (_req, res) => {
      res.json({ ok: true });
    },
  );
  app.use(errorHandler);
  return app;
};

beforeEach(() => {
  prismaMock.organization.findUnique.mockReset();
});

describe('requireWorkshopFeature', () => {
  it('lets the request through when the organization pays for the workshop', async () => {
    prismaMock.organization.findUnique.mockResolvedValue({ workshopEnabled: true });

    expect((await request(buildApp()).get('/workshop')).status).toBe(200);
  });

  it('blocks it the moment the superadmin switches the workshop off', async () => {
    prismaMock.organization.findUnique.mockResolvedValue({ workshopEnabled: false });

    const response = await request(buildApp()).get('/workshop');

    expect(response.status).toBe(403);
    expect(response.body.error.message).toBe('Radionica nije uključena za ovu firmu.');
  });
});
