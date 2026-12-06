import type { Request } from 'express';
import type { AuthenticatedUser } from './authenticated-user.type.js';

/** Express request augmented by our auth layer and request-id interceptor. */
export interface RequestContext extends Request {
  user?: AuthenticatedUser;
  requestId?: string;
}
