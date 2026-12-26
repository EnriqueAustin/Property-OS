import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UploadedFile,
  UseFilters,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { memoryStorage } from 'multer';
import { RequirePermission } from '../../common/decorators/require-permission.decorator';
import { PropertyGuard } from '../../common/guards/property.guard';
import { Permission } from '../../common/permissions/permissions.enum';
import { BookingImportService } from './booking-import.service';
import { ImportBookingsDto } from './dto/import-bookings.dto';
import { ImportRejectedFilter } from './import-rejected';

const CsvUpload = () =>
  UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 1024 * 1024, files: 1, fields: 5 },
    }),
  );

function contentOf(file: Express.Multer.File | undefined): Buffer {
  if (!file) throw new BadRequestException('Choose a CSV file to upload.');
  return file.buffer;
}

@Controller('properties/:propertyId/bookings/import')
@UseGuards(PropertyGuard)
@RequirePermission(Permission.BOOKINGS_MANAGE, Permission.PAYMENTS_MANAGE)
export class BookingImportController {
  constructor(private readonly imports: BookingImportService) {}

  @Get('template.csv')
  async template(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @Res() res: Response,
  ) {
    const csv = await this.imports.template(propertyId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="bookings-to-import.csv"',
    );
    res.send(csv);
  }

  @Post('preview')
  @HttpCode(200)
  @CsvUpload()
  preview(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.imports.preview(propertyId, contentOf(file));
  }

  @Post()
  @CsvUpload()
  @UseFilters(ImportRejectedFilter)
  import(
    @Param('propertyId', ParseUUIDPipe) propertyId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() dto: ImportBookingsDto,
    @Req() req: Request & { user?: { userId?: string; sub?: string } },
  ) {
    return this.imports.import(propertyId, contentOf(file), {
      skipErrors: dto.skipErrors === 'true',
      userId: req.user?.userId ?? req.user?.sub,
    });
  }
}
