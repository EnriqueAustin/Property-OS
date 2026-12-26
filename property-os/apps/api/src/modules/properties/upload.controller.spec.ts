import { NotFoundException, BadRequestException } from '@nestjs/common';
import { UploadController } from './upload.controller';

describe('UploadController photo delete (N1)', () => {
  const repo = (row: any) => ({
    findOneBy: jest.fn().mockResolvedValue(row),
    findOneByOrFail: jest.fn().mockResolvedValue(row),
    save: jest.fn(async (r: any) => r),
  });
  let storage: { delete: jest.Mock };

  beforeEach(() => {
    storage = { delete: jest.fn() };
  });

  const make = (property: any, roomType: any, room: any) =>
    new UploadController(repo(property) as any, repo(roomType) as any, repo(room) as any, storage as any);

  it('deletes a property photo that belongs to the property', async () => {
    const c = make({ photos: ['a.jpg', 'b.jpg'] }, {}, {});
    await expect(c.deletePropertyPhoto('p', 'a.jpg')).resolves.toEqual({ photos: ['b.jpg'] });
    expect(storage.delete).toHaveBeenCalledWith('a.jpg');
  });

  it('404s and keeps storage when the filename is not in this property', async () => {
    const c = make({ photos: ['a.jpg'] }, { photos: ['c.jpg'] }, { photos: null });
    await expect(c.deletePropertyPhoto('p', 'other-tenant.jpg')).rejects.toThrow(NotFoundException);
    await expect(c.deleteRoomTypePhoto('p', 'rt', 'other-tenant.jpg')).rejects.toThrow(NotFoundException);
    await expect(c.deleteRoomPhoto('p', 'r', 'other-tenant.jpg')).rejects.toThrow(NotFoundException);
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('deletes room-type and room photos they own', async () => {
    const c = make({}, { photos: ['c.jpg'] }, { photos: ['d.jpg'] });
    await expect(c.deleteRoomTypePhoto('p', 'rt', 'c.jpg')).resolves.toEqual({ photos: [] });
    await expect(c.deleteRoomPhoto('p', 'r', 'd.jpg')).resolves.toEqual({ photos: [] });
    expect(storage.delete).toHaveBeenCalledTimes(2);
  });

  it('rejects path traversal', async () => {
    const c = make({ photos: ['..'] }, {}, {});
    await expect(c.deletePropertyPhoto('p', '..')).rejects.toThrow(BadRequestException);
  });
});
