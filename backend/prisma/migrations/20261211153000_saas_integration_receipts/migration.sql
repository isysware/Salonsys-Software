CREATE TABLE "IntegrationEventReceipt" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "aggregateId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "contractVersion" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "responseJson" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IntegrationEventReceipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IntegrationEventReceipt_eventId_key" ON "IntegrationEventReceipt"("eventId");
CREATE UNIQUE INDEX "IntegrationEventReceipt_idempotencyKey_key" ON "IntegrationEventReceipt"("idempotencyKey");
CREATE INDEX "IntegrationEventReceipt_aggregateId_occurredAt_idx" ON "IntegrationEventReceipt"("aggregateId", "occurredAt");