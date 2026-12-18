-- A flipped copy of an older punch photo, made in Cloudinary (owner, 18 Dec 2026). The original file stays
-- the evidence record (objectKey, sha256); clearing these columns makes the app use it again.
ALTER TABLE "attendance_punch_photos" ADD COLUMN "displayObjectKey" TEXT;
ALTER TABLE "attendance_punch_photos" ADD COLUMN "displaySha256" TEXT;
ALTER TABLE "attendance_punch_photos" ADD COLUMN "displayFlippedAt" TIMESTAMP(3);
