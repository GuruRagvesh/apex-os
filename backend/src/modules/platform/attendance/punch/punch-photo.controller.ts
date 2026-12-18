import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Res,
  ServiceUnavailableException,
  StreamableFile,
  UploadedFile,
  UnauthorizedException,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../../shared/guards/jwt-auth.guard';
import { CurrentUser } from '../../../../shared/decorators/current-user.decorator';
import { OptionalJwtAuthGuard } from '../../../../shared/guards/optional-jwt-auth.guard';
import { PunchHandoffService } from './punch-handoff.service';
import { MAX_PHOTO_BYTES, PunchPhotoService } from './punch-photo.service';
import { PunchFeatureDisabledError, PunchPhotoValidationError } from './punch-evidence.types';
import { PunchPhotoStorage } from './punch-photo.storage';

/**
 * Attendance photo capture (PE-3).
 *
 * Its own controller because it sits at /attendance/punch-photo rather than
 * under the evidence route, and because staging a capture is a different
 * operation from recording a punch.
 *
 * There is no GET, no list and no delete: a capture is written once, consumed
 * once, and read only through the owning punch's evidence.
 */
@ApiTags('Attendance Punch Photo')
@Controller('attendance/punch-photo')
@ApiBearerAuth()
export class PunchPhotoController {
  constructor(
    private readonly punchPhoto: PunchPhotoService,
    private readonly handoff: PunchHandoffService,
    private readonly storage: PunchPhotoStorage,
  ) {}

  /**
   * Development-only delivery for private local captures. The opaque URL is
   * short-lived and signed; the filename and private directory are never
   * accepted from the request.
   */
  @Get('local/:token')
  async localPhoto(
    @Param('token') token: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    try {
      const photo = await this.storage.readLocalSignedPhoto(token);
      response.setHeader('Cache-Control', 'private, max-age=60');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      // Helmet's default (same-origin) stops the app on another local port
      // (localhost:3000) from showing this image from localhost:3001. Same-site
      // still refuses every other site; the link itself stays signed and short-lived.
      response.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      return new StreamableFile(photo.content, { type: photo.mimeType, length: photo.content.length });
    } catch {
      throw new NotFoundException('Photo link is invalid or has expired');
    }
  }

  /**
   * Uploads one live camera capture and returns an opaque asset id.
   *
   * Accepts BYTES, never a URL. The server derives the owner from the JWT, the
   * storage location and the SHA-256; none of those may be supplied by the
   * caller.
   *
   * This endpoint deliberately does NOT create punch evidence -- the capture is
   * staged here, then consumed by POST /attendance/punch-evidence.
   */
  /**
   * OptionalJwtAuthGuard: the phone finishing a handoff has no session, and
   * must stage its photo before it can submit the punch.
   *
   * Without a handoff the session is REQUIRED -- the refusal below is what
   * keeps that path closed.
   */
  @Post()
  @UseGuards(OptionalJwtAuthGuard)
  @UseInterceptors(
    FileInterceptor('photo', {
      limits: { fileSize: MAX_PHOTO_BYTES },
      fileFilter: (_req, file, cb) => {
        // First gate only. The authoritative check is the magic-byte comparison
        // in the service, because a client can label anything image/jpeg.
        const ALLOWED = ['image/jpeg', 'image/png', 'image/webp'];
        if (ALLOWED.includes(file.mimetype)) cb(null, true);
        else cb(new BadRequestException(`Photo type "${file.mimetype}" is not allowed`), false);
      },
    }),
  )
  async upload(
    @CurrentUser() user: any,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { clientCapturedAt?: string; capturedAsShown?: string; handoffId?: string; handoffToken?: string },
  ) {
    const sessionUserId = user?.id ?? user?.sub ?? null;

    // The photo is attributed to the employee named on the HANDOFF ROW, never
    // to anything the phone sent. resolveOwner runs the same token, expiry and
    // session-mismatch checks as the punch itself but consumes nothing --
    // claiming here would burn the single use before the punch could submit.
    let userId: string;
    if (body?.handoffId && body?.handoffToken) {
      userId = await this.handoff.resolveOwner(
        body.handoffId,
        body.handoffToken,
        sessionUserId,
      );
    } else {
      if (!sessionUserId) throw new UnauthorizedException('Not authenticated');
      userId = sessionUserId;
    }

    try {
      const asset = await this.punchPhoto.upload(userId, file as any, body?.clientCapturedAt, body?.capturedAsShown === 'true');
      // Only the opaque id and its expiry leave the server. Never the object
      // key, never a URL, never the hash.
      return { photoAssetId: asset.id, expiresAt: asset.expiresAt };
    } catch (err) {
      if (err instanceof PunchFeatureDisabledError) {
        throw new ServiceUnavailableException(err.message);
      }
      if (err instanceof PunchPhotoValidationError) {
        throw new BadRequestException(err.message);
      }
      throw err;
    }
  }
}
