-- Inventory "To check" list: notes and doubts from an imported asset sheet, closed by HR. New table only.
CREATE TABLE "asset_check_items" (
    "id" TEXT NOT NULL,
    "key" VARCHAR(64) NOT NULL,
    "source" VARCHAR(10) NOT NULL,
    "sheet" VARCHAR(120) NOT NULL,
    "row" VARCHAR(20),
    "assetCode" VARCHAR(40),
    "person" VARCHAR(160),
    "text" VARCHAR(1000) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    "batchId" TEXT,
    "closedById" TEXT,
    "closedByName" VARCHAR(160),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "asset_check_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "asset_check_items_key_key" ON "asset_check_items"("key");
CREATE INDEX "asset_check_items_status_createdAt_idx" ON "asset_check_items"("status", "createdAt");
CREATE INDEX "asset_check_items_assetCode_idx" ON "asset_check_items"("assetCode");
