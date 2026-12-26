import {
  Controller,
  Post,
  Delete,
  Param,
  UseInterceptors,
  UploadedFiles,
  BadRequestException,
  NotFoundException,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Property } from './entities/property.entity';
import { RoomType } from '../inventory/entities/room-type.entity';
import { Room } from '../inventory/entities/room.entity';
import { PropertyGuard } from '../../common/guards/property.guard';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { Permission } from '../../common/permissions/permissions.enum';
import { validateUploadedImages } from './upload-image.util';
import { StorageService } from '../storage/storage.service';

const MAX_FILE_SIZE = 5 * 1024 * 1024;

// Files are buffered in memory so their real type can be verified from magic
// bytes before anything is persisted (audit S8). The client MIME type is not
// trusted; the stored key/extension are derived server-side, and the file is
// written through StorageService (local disk or S3/R2).
const storage = memoryStorage();

@Controller('properties/:propertyId')
@UseGuards(PropertyGuard)
export class UploadController {
  constructor(
    @InjectRepository(Property)
    private propertiesRepo: Repository<Property>,
    @InjectRepository(RoomType)
    private roomTypesRepo: Repository<RoomType>,
    @InjectRepository(Room)
    private roomsRepo: Repository<Room>,
    private readonly storageService: StorageService,
  ) {}

  /**
   * Validates the filename and returns `photos` without it. Throws 404 when the
   * file is not one of this record's photos, so a caller can never delete a
   * storage object belonging to another property/tenant (audit N1).
   */
  private removePhoto(photos: string[] | null | undefined, filename: string): string[] {
    if (filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
      throw new BadRequestException('Invalid filename');
    }
    const current = photos || [];
    if (!current.includes(filename)) throw new NotFoundException('Photo not found');
    return current.filter((p) => p !== filename);
  }

  private async findRoomType(id: string, propertyId: string): Promise<RoomType> {
    const roomType = await this.roomTypesRepo.findOneBy({ id, property_id: propertyId });
    if (!roomType) throw new NotFoundException('Room type not found');
    return roomType;
  }

  private async findRoom(id: string, propertyId: string): Promise<Room> {
    const room = await this.roomsRepo.findOneBy({ id, property_id: propertyId });
    if (!room) throw new NotFoundException('Room not found');
    return room;
  }

  private async storeImages(files: Express.Multer.File[]): Promise<string[]> {
    const validated = validateUploadedImages(files);
    const stored = await this.storageService.saveMany(validated);
    return stored.map((s) => s.key);
  }

  @Post('photos')
  @RequirePermission(Permission.SETTINGS_MANAGE)
  @UseInterceptors(FilesInterceptor('files', 10, { storage, limits: { fileSize: MAX_FILE_SIZE } }))
  async uploadPropertyPhotos(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    if (!files?.length) throw new BadRequestException('No files uploaded');

    const property = await this.propertiesRepo.findOneByOrFail({ id: propertyId });
    const keys = await this.storeImages(files);
    property.photos = [...(property.photos || []), ...keys];
    await this.propertiesRepo.save(property);

    return { photos: property.photos };
  }

  @Delete('photos/:filename')
  @RequirePermission(Permission.SETTINGS_MANAGE)
  async deletePropertyPhoto(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('filename') filename: string,
  ) {
    const property = await this.propertiesRepo.findOneByOrFail({ id: propertyId });
    property.photos = this.removePhoto(property.photos, filename);
    await this.propertiesRepo.save(property);

    await this.storageService.delete(filename);

    return { photos: property.photos };
  }

  @Post('room-types/:rtId/photos')
  @RequirePermission(Permission.INVENTORY_MANAGE)
  @UseInterceptors(FilesInterceptor('files', 10, { storage, limits: { fileSize: MAX_FILE_SIZE } }))
  async uploadRoomTypePhotos(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('rtId', ParseUUIDPipe) rtId: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    if (!files?.length) throw new BadRequestException('No files uploaded');

    const roomType = await this.findRoomType(rtId, propertyId);
    const keys = await this.storeImages(files);
    roomType.photos = [...(roomType.photos || []), ...keys];
    await this.roomTypesRepo.save(roomType);

    return { photos: roomType.photos };
  }

  @Delete('room-types/:rtId/photos/:filename')
  @RequirePermission(Permission.INVENTORY_MANAGE)
  async deleteRoomTypePhoto(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('rtId', ParseUUIDPipe) rtId: string,
    @Param('filename') filename: string,
  ) {
    const roomType = await this.findRoomType(rtId, propertyId);
    roomType.photos = this.removePhoto(roomType.photos, filename);
    await this.roomTypesRepo.save(roomType);

    await this.storageService.delete(filename);

    return { photos: roomType.photos };
  }

  @Post('rooms/:roomId/photos')
  @RequirePermission(Permission.INVENTORY_MANAGE)
  @UseInterceptors(FilesInterceptor('files', 10, { storage, limits: { fileSize: MAX_FILE_SIZE } }))
  async uploadRoomPhotos(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('roomId', ParseUUIDPipe) roomId: string,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    if (!files?.length) throw new BadRequestException('No files uploaded');

    const room = await this.findRoom(roomId, propertyId);
    const keys = await this.storeImages(files);
    room.photos = [...(room.photos || []), ...keys];
    await this.roomsRepo.save(room);

    return { photos: room.photos };
  }

  @Delete('rooms/:roomId/photos/:filename')
  @RequirePermission(Permission.INVENTORY_MANAGE)
  async deleteRoomPhoto(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Param('roomId', ParseUUIDPipe) roomId: string,
    @Param('filename') filename: string,
  ) {
    const room = await this.findRoom(roomId, propertyId);
    room.photos = this.removePhoto(room.photos, filename);
    await this.roomsRepo.save(room);

    await this.storageService.delete(filename);

    return { photos: room.photos };
  }
}
