import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrivateFileStorage } from '../../../shared/storage/private-file.storage';

/**
 * The shared private store, in its own Cloudinary folder, for signatures and
 * signed copies of asset forms. Never base64 in the database, never a public URL.
 */
@Injectable()
export class AssetFormFileStorage extends PrivateFileStorage {
  constructor(config: ConfigService) {
    super(config, {
      folder: 'apex/assets/forms',
      unconfiguredMessage: 'File storage is not configured, so the signature or signed copy was not saved. Sign with the tick box or by typing your name instead.',
    });
  }
}
