ALTER TABLE "sales_followups"
  ADD COLUMN "voiceNoteFileId" TEXT,
  ADD COLUMN "voiceNoteDurationSec" INTEGER;

CREATE UNIQUE INDEX "sales_followups_voiceNoteFileId_key"
  ON "sales_followups"("voiceNoteFileId");

ALTER TABLE "sales_followups"
  ADD CONSTRAINT "sales_followups_voiceNoteFileId_fkey"
  FOREIGN KEY ("voiceNoteFileId") REFERENCES "sales_crm_files"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "sales_followups"
  ADD CONSTRAINT "sales_followups_voiceNoteDurationSec_check"
  CHECK ("voiceNoteDurationSec" IS NULL OR ("voiceNoteDurationSec" >= 1 AND "voiceNoteDurationSec" <= 300));
