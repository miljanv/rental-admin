import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: { organization: { findUnique: vi.fn() } },
}));

vi.mock('../config/prisma', () => ({ prisma: prismaMock, prismaUnscoped: prismaMock }));

import { runWithTenant } from '../utils/tenant-context';
import { errorHandler } from './error-handler';
import { requireSefFeature } from './require-sef-feature';

const buildApp = (organizationId: string | null) => {
  const app = express();
  app.get(
    '/sef',
    (_req, _res, next) => runWithTenant({ userId: 'usr_1', organizationId }, next),
    requireSefFeature,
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

describe('requireSefFeature', () => {
  it('lets the request through when the organization pays for SEF', async () => {
    prismaMock.organization.findUnique.mockResolvedValue({ sefEnabled: true });

    expect((await request(buildApp('org_1')).get('/sef')).status).toBe(200);
  });

  it('blocks it while SEF is switched off', async () => {
    prismaMock.organization.findUnique.mockResolvedValue({ sefEnabled: false });

    const response = await request(buildApp('org_1')).get('/sef');

    expect(response.status).toBe(403);
    expect(response.body.error.message).toBe('SEF nije uključen za ovu firmu.');
  });

  it('blocks a request without an organization', async () => {
    expect((await request(buildApp(null)).get('/sef')).status).toBe(403);
    expect(prismaMock.organization.findUnique).not.toHaveBeenCalled();
  });
});
