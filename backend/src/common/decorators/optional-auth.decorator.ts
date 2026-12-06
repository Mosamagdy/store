import { SetMetadata } from '@nestjs/common';

export const OPTIONAL_AUTH_KEY = 'optionalAuth';
/** Route works for guests and logged-in users; OptionalJwtAuthGuard attaches user when present. */
export const OptionalAuth = () => SetMetadata(OPTIONAL_AUTH_KEY, true);
