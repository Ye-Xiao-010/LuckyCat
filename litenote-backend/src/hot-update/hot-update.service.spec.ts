import { HotUpdateService } from './hot-update.service';
import { PrismaService } from '../prisma/prisma.service';

type HotUpdateRecord = {
  id: number;
  bundleVersion: number;
  targetVersion: string;
  minNativeCode: number;
  maxNativeCode: number | null;
  bundleType: string;
  downloadUrl: string;
  fileHash: string;
  fileSize: number;
  patchFromVersion: number | null;
  patchUrl: string | null;
  patchHash: string | null;
  patchSize: number | null;
  updateLog: string;
  forceUpdate: boolean;
  isActive: boolean;
  platform: string;
  createdAt: Date;
};

function record(overrides: Partial<HotUpdateRecord> = {}): HotUpdateRecord {
  return {
    id: 1,
    bundleVersion: 10,
    targetVersion: '2.1.4',
    minNativeCode: 20100,
    maxNativeCode: 20200,
    bundleType: 'business',
    downloadUrl: 'https://cdn.example.com/business-v10.zip',
    fileHash: 'a'.repeat(64),
    fileSize: 2048,
    patchFromVersion: null,
    patchUrl: null,
    patchHash: null,
    patchSize: null,
    updateLog: 'fix',
    forceUpdate: false,
    isActive: true,
    platform: 'android',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('HotUpdateService', () => {
  let service: HotUpdateService;
  let findFirst: jest.Mock;

  beforeEach(() => {
    findFirst = jest.fn();
    const prisma = {
      hotUpdate: { findFirst },
    } as unknown as PrismaService;
    service = new HotUpdateService(prisma);
  });

  describe('versionToCode', () => {
    it.each([
      ['0.0.29', 29],
      ['1.2.3', 10203],
      ['2.1.4', 20104],
    ])('%s -> %i', (version, code) => {
      expect(service.versionToCode(version)).toBe(code);
    });
  });

  describe('checkUpdate', () => {
    it('无兼容版本时返回 hasUpdate=false', async () => {
      findFirst.mockResolvedValue(null);

      await expect(service.checkUpdate('2.1.4', 8)).resolves.toEqual({
        hasUpdate: false,
      });
    });

    it('按原生版本上下界过滤，并下发 minNativeCode/maxNativeCode', async () => {
      findFirst.mockResolvedValue(record());

      const result = await service.checkUpdate('2.1.4', 8);

      expect(findFirst).toHaveBeenCalledWith({
        where: {
          platform: 'android',
          isActive: true,
          bundleVersion: { gt: 8 },
          minNativeCode: { lte: 20104 },
          OR: [
            { maxNativeCode: null },
            { maxNativeCode: { gte: 20104 } },
          ],
        },
        orderBy: { bundleVersion: 'desc' },
      });
      expect(result.hasUpdate).toBe(true);
      expect(result.bundle).toMatchObject({
        bundleVersion: 10,
        minNativeCode: 20100,
        maxNativeCode: 20200,
      });
    });

    it('maxNativeCode 为 null 时下发 undefined，表示没有上限', async () => {
      findFirst.mockResolvedValue(
        record({ bundleVersion: 11, minNativeCode: 1, maxNativeCode: null }),
      );

      const result = await service.checkUpdate('2.1.4', 8);

      expect(result.bundle?.minNativeCode).toBe(1);
      expect(result.bundle?.maxNativeCode).toBeUndefined();
      expect(result.bundle && 'maxNativeCode' in result.bundle).toBe(true);
    });

    it('低版本原生包查询时 minNativeCode 上界同步收紧', async () => {
      findFirst.mockResolvedValue(null);

      await service.checkUpdate('1.0.0', 8);

      const args = findFirst.mock.calls[0][0];
      expect(args.where.minNativeCode).toEqual({ lte: 10000 });
      expect(args.where.OR).toEqual([
        { maxNativeCode: null },
        { maxNativeCode: { gte: 10000 } },
      ]);
    });

    it('platform 参数透传到查询条件', async () => {
      findFirst.mockResolvedValue(null);

      await service.checkUpdate('2.1.4', 8, 'ios');

      expect(findFirst.mock.calls[0][0].where.platform).toBe('ios');
    });

    it('存在与当前 bundleVersion 匹配的 diff 补丁时下发补丁字段', async () => {
      findFirst.mockResolvedValue(
        record({
          bundleVersion: 10,
          patchFromVersion: 8,
          patchUrl: 'https://cdn.example.com/patch-8-10.zip',
          patchHash: 'b'.repeat(64),
          patchSize: 1024,
        }),
      );

      const result = await service.checkUpdate('2.1.4', 8);

      expect(result.bundle).toMatchObject({
        patchAvailable: true,
        patchUrl: 'https://cdn.example.com/patch-8-10.zip',
        patchHash: 'b'.repeat(64),
        patchSize: 1024,
      });
    });

    it('补丁基线不匹配时不标记 patchAvailable，也不下发补丁字段', async () => {
      findFirst.mockResolvedValue(
        record({
          bundleVersion: 10,
          patchFromVersion: 7,
          patchUrl: 'https://cdn.example.com/patch-7-10.zip',
          patchHash: 'b'.repeat(64),
          patchSize: 1024,
        }),
      );

      const result = await service.checkUpdate('2.1.4', 8);

      expect(result.bundle?.patchAvailable).toBe(false);
      expect(result.bundle?.patchUrl).toBeUndefined();
      expect(result.bundle?.patchHash).toBeUndefined();
      expect(result.bundle?.patchSize).toBeUndefined();
    });
  });
});
