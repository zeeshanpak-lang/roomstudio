import { handle } from '../../lib/api.mjs';
import { netlifyStore } from '../../lib/limits.mjs';
export default async (req, context) => handle('status', req, { env: process.env, store: await netlifyStore(), ip: context.ip });
export const config = { path: '/api/status' };
