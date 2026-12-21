import { API_ERROR_CODES, DRIVER_ACCESS_HEADER } from '@rental-admin/shared';
import type { Request } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';

import { env } from '../config/env';
import { verifyAccessToken } from '../utils/access-token';
import { buildErrorBody } from '../utils/api-response';

const rateLimitedBody = buildErrorBody({
  code: API_ERROR_CODES.RATE_LIMITED,
  message: 'Previše zahteva u kratkom roku. Sačekajte minut pa pokušajte ponovo.',
});

const baseOptions = {
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => env.isTest,
  handler: (
    _req: unknown,
    res: { status: (code: number) => { json: (body: unknown) => void } },
  ) => {
    res.status(429).json(rateLimitedBody);
  },
} as const;

const signedInUsers = new WeakMap<Request, string | null>();

/** The account a request is signed in as, when its token verifies; null otherwise. */
const signedInUserId = (req: Request): string | null => {
  if (signedInUsers.has(req)) {
    return signedInUsers.get(req) ?? null;
  }

  const header = req.header('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice('Bearer '.length).trim() : '';
  let userId: string | null = null;

  if (token) {
    try {
      userId = verifyAccessToken(token).id;
    } catch {
      userId = null;
    }
  }

  signedInUsers.set(req, userId);
  return userId;
};

/**
 * One office shares one address, and settling a bank statement refreshes a dozen lists per link:
 * counted per address, two people reconciling hit the cap within minutes. A signed-in account
 * gets its own, larger budget; anonymous requests keep the per-address cap.
 */
const SIGNED_IN_LIMIT_FACTOR = 10;

/** Applies to every API route. */
export const apiRateLimiter = rateLimit({
  ...baseOptions,
  windowMs: env.rateLimitWindowMs,
  limit: (req) =>
    signedInUserId(req) === null
      ? env.RATE_LIMIT_MAX_REQUESTS
      : env.RATE_LIMIT_MAX_REQUESTS * SIGNED_IN_LIMIT_FACTOR,
  keyGenerator: (req) => {
    const userId = signedInUserId(req);

    return userId ? `user:${userId}` : ipKeyGenerator(req.ip ?? '');
  },
});

/** Login is cheaper to brute-force than file uploads, so it gets a tighter cap. */
export const loginRateLimiter = rateLimit({
  ...baseOptions,
  windowMs: env.rateLimitWindowMs,
  limit: 20,
});

/**
 * Tighter budget for endpoints that issue presigned URLs or mutate storage,
 * since each one costs an S3 operation.
 */
export const uploadRateLimiter = rateLimit({
  ...baseOptions,
  windowMs: env.rateLimitWindowMs,
  limit: env.RATE_LIMIT_MAX_UPLOAD_REQUESTS,
});

/**
 * The driver portal is reachable without signing in, so it gets its own caps:
 * one per client address and one per link, so a shared address (a depot's
 * Wi-Fi) or a single leaked link cannot exhaust it for everyone.
 */
export const driverPortalIpRateLimiter = rateLimit({
  ...baseOptions,
  windowMs: env.rateLimitWindowMs,
  limit: 300,
});

export const driverPortalTokenRateLimiter = rateLimit({
  ...baseOptions,
  windowMs: env.rateLimitWindowMs,
  limit: 120,
  keyGenerator: (req) => {
    const token = req.header(DRIVER_ACCESS_HEADER)?.trim();

    return token ? `driver:${token.slice(0, 16)}` : ipKeyGenerator(req.ip ?? '');
  },
});
