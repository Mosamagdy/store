-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "paymobOrderId" TEXT,
ADD COLUMN     "paymobTransactionId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Payment_paymobTransactionId_key" ON "Payment"("paymobTransactionId");

-- CreateIndex
CREATE INDEX "Payment_paymobOrderId_idx" ON "Payment"("paymobOrderId");
