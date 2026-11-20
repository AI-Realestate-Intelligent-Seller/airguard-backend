const request = require('supertest');
const app = require('../../src/app');
const setupTestDB = require('../setup/setupTestDB');
const { actingAs } = require('../fixtures/user.fixture');
const { MediaFile } = require('../../src/models');
const storageService = require('../../src/services/storage.service');

setupTestDB();

const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
);

describe('Media uploads', () => {
  test('object keys and public URLs are built from the media id', () => {
    expect(storageService.objectKey('abc-123', 'image/png')).toBe('media/abc-123.png');
    expect(storageService.objectKey('abc-123', 'image/jpeg')).toBe('media/abc-123.jpg');
    // an unknown type still gets a key rather than throwing
    expect(storageService.objectKey('abc-123', 'application/x-weird')).toBe('media/abc-123.bin');
    expect(storageService.publicUrl('media/abc-123.png')).toBe(
      'http://localhost/storage/v1/object/public/test/media/abc-123.png'
    );
  });

  test('with the db driver the bytes stay in Postgres and are served from the API', async () => {
    const user = await actingAs('marketing');
    const media = await user.post('/api/v1/media').attach('file', PNG, 'cover.png').expect(201);
    expect(media.body.url).toBe(`/api/v1/media/${media.body.id}`);

    const row = await MediaFile.unscoped().findByPk(media.body.id);
    expect(row.storageKey).toBeNull();
    expect(row.data).toBeInstanceOf(Buffer);

    const served = await request(app).get(`/api/v1/media/${media.body.id}`).expect(200);
    expect(served.headers['content-type']).toBe('image/png');
  });

  test('with the bucket driver the bytes go to storage and the API redirects to the object', async () => {
    const user = await actingAs('marketing');
    jest.spyOn(storageService, 'isEnabled').mockReturnValue(true);
    const put = jest.spyOn(storageService, 'putObject').mockResolvedValue(undefined);

    const media = await user.post('/api/v1/media').attach('file', PNG, 'cover.png').expect(201);
    const key = `media/${media.body.id}.png`;
    expect(put).toHaveBeenCalledWith(key, expect.any(Buffer), 'image/png');

    // the row points at the object and carries no bytes
    const row = await MediaFile.unscoped().findByPk(media.body.id);
    expect(row.storageKey).toBe(key);
    expect(row.data).toBeNull();
    // the id is still the public URL, so links already saved in article content keep working
    expect(media.body.url).toBe(`/api/v1/media/${media.body.id}`);

    const res = await request(app).get(`/api/v1/media/${media.body.id}`).expect(302);
    expect(res.headers.location).toBe(storageService.publicUrl(key));
    expect(res.headers['cache-control']).toMatch(/immutable/);
  });

  test('a failed upload stores nothing', async () => {
    const user = await actingAs('marketing');
    jest.spyOn(storageService, 'isEnabled').mockReturnValue(true);
    jest.spyOn(storageService, 'putObject').mockRejectedValue(new Error('bucket unreachable'));

    const res = await user.post('/api/v1/media').attach('file', PNG, 'cover.png').expect(502);
    expect(res.body.message).toMatch(/could not be stored/);
    expect(await MediaFile.count()).toBe(0);
  });

  test('deleting a bucket-backed image removes its object too', async () => {
    const user = await actingAs('marketing');
    jest.spyOn(storageService, 'isEnabled').mockReturnValue(true);
    jest.spyOn(storageService, 'putObject').mockResolvedValue(undefined);
    const del = jest.spyOn(storageService, 'deleteObject').mockResolvedValue(undefined);

    const media = await user.post('/api/v1/media').attach('file', PNG, 'cover.png').expect(201);
    const { mediaService } = require('../../src/services');
    await mediaService.deleteMedia(media.body.id);

    expect(del).toHaveBeenCalledWith(`media/${media.body.id}.png`);
    expect(await MediaFile.count()).toBe(0);
  });
});
