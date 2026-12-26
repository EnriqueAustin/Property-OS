import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

/**
 * Object storage abstraction (audit S8 follow-up).
 *
 * Two drivers, chosen with STORAGE_DRIVER:
 *   - `local` (default): writes to ./uploads and serves via the API's
 *     /uploads static route, preserving the previous behaviour.
 *   - `s3`: uploads to S3/R2 and returns URLs on a separate user-content
 *     domain (S3_PUBLIC_BASE_URL), so user content is never served from the
 *     API origin and survives multi-instance deploys.
 *
 * Callers pass an already-validated buffer plus the extension/mime derived
 * from magic bytes (see upload-image.util). This service never trusts a
 * client-supplied filename or content type.
 */

export interface StoredObject {
  /** Storage key / filename persisted on the entity. */
  key: string;
  /** Publicly reachable URL for the stored object. */
  url: string;
}

export interface StorableFile {
  buffer: Buffer;
  ext: string;
  mime: string;
}

@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly driver: string;
  private readonly uploadsDir: string;

  // local
  private readonly localPublicBase: string;
  // s3
  private s3Client: S3Client | null = null;
  private readonly s3Bucket?: string;
  private readonly s3PublicBase?: string;

  constructor(private readonly config: ConfigService) {
    this.driver = (this.config.get<string>('STORAGE_DRIVER') || 'local').toLowerCase();
    this.uploadsDir = join(process.cwd(), 'uploads');

    // For local, user-content may optionally be fronted by a separate host.
    this.localPublicBase = (this.config.get<string>('STORAGE_PUBLIC_BASE_URL') || '').replace(/\/+$/, '');

    if (this.driver === 's3') {
      this.s3Bucket = this.config.get<string>('S3_BUCKET');
      this.s3PublicBase = (this.config.get<string>('S3_PUBLIC_BASE_URL') || '').replace(/\/+$/, '');
      const region = this.config.get<string>('S3_REGION');
      const endpoint = this.config.get<string>('S3_ENDPOINT');
      const accessKeyId = this.config.get<string>('S3_ACCESS_KEY_ID');
      const secretAccessKey = this.config.get<string>('S3_SECRET_ACCESS_KEY');

      if (!this.s3Bucket || !this.s3PublicBase) {
        this.logger.warn(
          'STORAGE_DRIVER=s3 but S3_BUCKET / S3_PUBLIC_BASE_URL are not fully configured',
        );
      }

      this.s3Client = new S3Client({
        region: region || 'us-east-1',
        endpoint: endpoint || undefined,
        // Path-style is required by most S3-compatible providers (R2, MinIO).
        forcePathStyle: !!endpoint,
        credentials:
          accessKeyId && secretAccessKey
            ? { accessKeyId, secretAccessKey }
            : undefined,
      });
    } else {
      if (!existsSync(this.uploadsDir)) {
        mkdirSync(this.uploadsDir, { recursive: true });
      }
    }
  }

  /** Persist a single validated file and return its key + public URL. */
  async save(file: StorableFile): Promise<StoredObject> {
    const key = `${randomUUID()}.${file.ext}`;

    if (this.driver === 's3') {
      if (!this.s3Client || !this.s3Bucket) {
        throw new Error('S3 storage is not configured');
      }
      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.s3Bucket,
          Key: key,
          Body: file.buffer,
          ContentType: file.mime,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      );
    } else {
      writeFileSync(join(this.uploadsDir, key), file.buffer);
    }

    return { key, url: this.publicUrl(key) };
  }

  /** Persist many validated files in order. */
  async saveMany(files: StorableFile[]): Promise<StoredObject[]> {
    const out: StoredObject[] = [];
    for (const file of files) {
      out.push(await this.save(file));
    }
    return out;
  }

  /** Public URL for a stored key. */
  publicUrl(key: string): string {
    if (this.driver === 's3') {
      return `${this.s3PublicBase || ''}/${key}`;
    }
    return `${this.localPublicBase}/uploads/${key}`;
  }

  /** Best-effort delete. Never throws for a missing object. */
  async delete(key: string): Promise<void> {
    if (!key) return;

    if (this.driver === 's3') {
      if (!this.s3Client || !this.s3Bucket) return;
      try {
        await this.s3Client.send(
          new DeleteObjectCommand({ Bucket: this.s3Bucket, Key: key }),
        );
      } catch (err: any) {
        this.logger.warn(`S3 delete failed for ${key}: ${err?.message ?? err}`);
      }
      return;
    }

    // local: guard against path traversal before touching the filesystem.
    if (key.includes('/') || key.includes('\\') || key.includes('..')) return;
    const filePath = join(this.uploadsDir, key);
    if (!resolve(filePath).startsWith(resolve(this.uploadsDir))) return;
    if (existsSync(filePath)) {
      try {
        unlinkSync(filePath);
      } catch (err: any) {
        this.logger.warn(`Local delete failed for ${key}: ${err?.message ?? err}`);
      }
    }
  }
}
