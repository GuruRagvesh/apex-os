-- Punch photos saved as their mirrored preview showed them (owner, 18 Dec 2026). Earlier rows stay false
-- and are shown flipped on screen; stored image bytes are never changed.
ALTER TABLE "attendance_punch_photos" ADD COLUMN "capturedAsShown" BOOLEAN NOT NULL DEFAULT false;
