import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { driver: { findUnique: vi.fn() } },
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: prismaMock }));

import { errorHandler } from './error-handler';
import { requireMechanic } from './require-mechanic';

const buildApp = () => {
  const app = express();
  app.get(
    '/workshop',
    (req, _res, next) => {
      req.driverAccess = { tokenId: 'tok_1', driverId: 'drv_1', organizationId: 'org_1' };
      next();
    },
    requireMechanic,
    (_req, res) => {
      res.json({ ok: true });
    },
  );
  app.use(errorHandler);
  return app;
};

beforeEach(() => {
  prismaMock.driver.findUnique.mockReset();
});

describe('requireMechanic', () => {
  it('lets an employee with the mechanic title through', async () => {
    prismaMock.driver.findUnique.mockResolvedValue({
      jobTitle: 'Vozač autobusa u zemlji i inostranstvu, Automehaničar',
    });

    const response = await request(buildApp()).get('/workshop');

    expect(response.status).toBe(200);
  });

  it('turns away a driver link', async () => {
    prismaMock.driver.findUnique.mockResolvedValue({
      jobTitle: 'Vozač autobusa u zemlji i inostranstvu',
    });

    const response = await request(buildApp()).get('/workshop');

    expect(response.status).toBe(403);
  });
});
