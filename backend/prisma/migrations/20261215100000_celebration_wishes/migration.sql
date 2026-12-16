-- Personal birthday / work anniversary cards from colleagues. New table only.
CREATE TABLE "celebration_wishes" (
    "id" TEXT NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "businessDate" DATE NOT NULL,
    "celebrantId" TEXT NOT NULL,
    "senderId" TEXT NOT NULL,
    "cardStyle" VARCHAR(20) NOT NULL,
    "message" VARCHAR(200) NOT NULL,
    "seenAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "celebration_wishes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "celebration_wishes_kind_businessDate_celebrantId_senderId_key" ON "celebration_wishes"("kind", "businessDate", "celebrantId", "senderId");
CREATE INDEX "celebration_wishes_celebrantId_businessDate_idx" ON "celebration_wishes"("celebrantId", "businessDate");
