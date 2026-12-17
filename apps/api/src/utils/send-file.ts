import type { Response } from 'express';

import { buildContentDisposition } from './storage-key';

/** Sends a generated file as a download. */
export const sendFile = (
  res: Response,
  file: { buffer: Buffer; fileName: string; mimeType: string },
): void => {
  res.status(200);
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', buildContentDisposition(file.fileName));
  res.setHeader('Content-Length', String(file.buffer.length));
  res.end(file.buffer);
};
