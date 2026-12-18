# Punch photos: back up, then make flipped copies

Punch photos taken before 18 Dec 2026 were stored as the unmirrored camera frame, so they look reversed
compared with the mirrored preview the employee saw. Since 18 Dec 2026:

- new captures are saved as the preview showed them (`capturedAsShown = true`);
- older Cloudinary photos are delivered flipped (`a_hflip` in the signed URL), and older local development
  photos are flipped on screen;
- `npm run photos:flip-copies` makes a flipped **copy** of each older Cloudinary photo, so Cloudinary itself
  holds the right-way-round image, and the app shows that copy.

The original file is never changed. It stays the evidence record (`objectKey`, `sha256`), and the R2 archive
and photo reconciliation keep using it.

## Order

Run from `backend/`, on a machine that has the environment's `DATABASE_URL` and `CLOUDINARY_*` (and, for
steps 1 and 2, the R2 variables). Never commit them.

1. Archive to R2: `npm run backup:archive-photos -- --limit=5000`
2. Check the archive: `npm run backup:reconcile-photos`. Every photo should be backed up before you go on.
3. Copy every photo to this computer (read only, resumable):
   `npm run backup:download-photos -- --out="D:\apex-photo-backup"`
   - The folder must be outside the repository.
   - Files go to `<yyyy>/<mm>/<photoId>.<format>`, and `manifest.csv` lists each photo's hash and status.
   - Re-run it until nothing is `FAILED`. `HASH_MISMATCH` means the stored file differs from the hash
     recorded at capture; the file is kept anyway.
4. Dry run of the flip (counts only, writes nothing): `npm run photos:flip-copies`
5. Ten photos: `npm run photos:flip-copies -- --apply --limit=10`. Open those punches in the app (Home calendar
   camera icon, or Attendance → day → View photo) and check that they look as they did in the camera.
6. The rest: `npm run photos:flip-copies -- --apply --all` (batches of 50; `--batch-size=N` to change).
   It can be stopped and re-run: photos that have a copy are not picked again, and a copy left by an
   interrupted run is reused.

On a server with `APP_ENV=production` the flip also needs `--i-understand-production`.

## What the flip writes

- Cloudinary: a new authenticated asset under `apex/attendance/punch-flipped/<same path as the original>`.
- Database: `attendance_punch_photos.displayObjectKey`, `displaySha256` and `displayFlippedAt` for that photo.
  Nothing else changes. Punch evidence rows cannot be changed, and the script does not try to.

## Undo

1. `UPDATE attendance_punch_photos SET "displayObjectKey" = NULL, "displaySha256" = NULL, "displayFlippedAt" = NULL;`
   The app goes back to the original, delivered flipped by Cloudinary.
2. Optional: delete the `apex/attendance/punch-flipped` folder in Cloudinary.
