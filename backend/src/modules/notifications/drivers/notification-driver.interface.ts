import type { NotificationPayload } from '../events.js';

/** Transport abstraction. v1 ships a log driver; WhatsApp/SMS/email plug in later. */
export interface NotificationDriver {
  readonly name: string;
  send(payload: NotificationPayload): Promise<void>;
}
