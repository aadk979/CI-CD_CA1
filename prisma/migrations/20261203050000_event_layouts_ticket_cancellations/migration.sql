BEGIN;

ALTER TABLE "Section" ADD COLUMN "eventId" TEXT;
CREATE INDEX "Section_eventId_idx" ON "Section" ("eventId");
ALTER TABLE "Section" ADD CONSTRAINT "Section_eventId_fkey"
  FOREIGN KEY ("eventId") REFERENCES "Event" ("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Ticket"
  ADD COLUMN "cancellationRequestedAt" TIMESTAMP(3),
  ADD COLUMN "cancelledAt" TIMESTAMP(3),
  ADD COLUMN "refundCheckedAt" TIMESTAMP(3),
  ADD COLUMN "refundFailedAt" TIMESTAMP(3),
  ADD COLUMN "refundRef" TEXT;

CREATE UNIQUE INDEX "Ticket_refundRef_key" ON "Ticket" ("refundRef");
CREATE INDEX "Ticket_pending_refund_idx" ON "Ticket" ("refundCheckedAt", "cancellationRequestedAt")
  WHERE ("cancellationRequestedAt" IS NOT NULL AND "cancelledAt" IS NULL AND "refundFailedAt" IS NULL);
CREATE UNIQUE INDEX "Ticket_active_eventId_seatId_key" ON "Ticket" ("eventId", "seatId")
  WHERE ("cancelledAt" IS NULL);
DROP INDEX "Ticket_eventId_seatId_key";

COMMIT;
