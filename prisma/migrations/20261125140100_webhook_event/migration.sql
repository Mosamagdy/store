-- Idempotent webhook audit trail (Paymob and future providers).

CREATE TABLE "WebhookEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "provider" TEXT NOT NULL,
  "transactionId" TEXT NOT NULL,
  "eventKind" TEXT NOT NULL,
  "payload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "WebhookEvent_provider_transactionId_eventKind_key"
  ON "WebhookEvent"("provider", "transactionId", "eventKind");

CREATE INDEX "WebhookEvent_createdAt_idx" ON "WebhookEvent"("createdAt");