import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { HotUpdateController } from './hot-update.controller';
import { HotUpdateService } from './hot-update.service';
import { ReleaseAdminGuard } from '../auth/guards/release-admin.guard';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';

const BUNDLE_DIR = path.join(process.cwd(), 'public', 'downloads', 'bundles');

type AdminHandlerName = 'upload' | 'findAll' | 'deactivate' | 'remove';
const ADMIN_HANDLERS: AdminHandlerName[] = [
  'upload',
  'findAll',
  'deactivate',
  'remove',
];

function getGuards(target: object): unknown[] {
  return Reflect.getMetadata(GUARDS_METADATA, target) ?? [];
}

function isPublic(target: object): boolean {
  return Reflect.getMetadata(IS_PUBLIC_KEY, target) === true;
}

describe('HotUpdateController', () => {
  describe('路由安全元数据', () => {
    it('类级别不应标记 @Public()', () => {
      expect(isPublic(HotUpdateController)).toBe(false);
      expect(Reflect.getMetadata(IS_PUBLIC_KEY, HotUpdateController)).toBeUndefined();
    });

    it('check 为公开接口且不挂 ReleaseAdminGuard', () => {
      const handler = HotUpdateController.prototype.checkUpdate;
      expect(isPublic(handler)).toBe(true);
      expect(getGuards(handler)).not.toContain(ReleaseAdminGuard);
    });

    it.each(ADMIN_HANDLERS)(
      '管理接口 %s 标记 @Public() 并挂 ReleaseAdminGuard',
      (name) => {
        const handler = HotUpdateController.prototype[name];
        expect(isPublic(handler)).toBe(true);
        expect(getGuards(handler)).toContain(ReleaseAdminGuard);
      },
    );
  });

  describe('upload 加固', () => {
    let controller: HotUpdateController;
    let service: { create: jest.Mock };
    let tmpDir: string;
    let createdBundleFiles: string[];
    const req = {
      protocol: 'http',
      get: () => 'localhost:3006',
    } as any;

    let versionSeed = 900000;
    const nextVersion = () => versionSeed++;

    const makeTempFile = (content: string): Express.Multer.File => {
      const filePath = path.join(
        tmpDir,
        `upload-${Date.now()}-${Math.random().toString(16).slice(2)}.zip`,
      );
      fs.writeFileSync(filePath, content);
      return {
        path: filePath,
        originalname: 'bundle.zip',
      } as Express.Multer.File;
    };

    const baseDto = () => ({
      bundleVersion: nextVersion(),
      targetVersion: '0.0.29',
      minNativeCode: 29,
      bundleType: 'business',
      fileHash: '',
      updateLog: 'test update',
    });

    beforeEach(() => {
      service = { create: jest.fn().mockResolvedValue({ id: 1 }) };
      controller = new HotUpdateController(
        service as unknown as HotUpdateService,
      );
      tmpDir = fs.mkdtempSync(path.join(BUNDLE_DIR, 'jest-bundle-'));
      createdBundleFiles = [];
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      for (const file of createdBundleFiles) {
        fs.rmSync(file, { force: true });
      }
    });

    it('缺少文件时拒绝上传', async () => {
      await expect(
        controller.upload(undefined, baseDto() as any, req),
      ).rejects.toThrow(BadRequestException);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('拒绝非法 bundleType（路径穿越）并清理临时文件', async () => {
      const file = makeTempFile('malicious bundle');
      const dto = { ...baseDto(), bundleType: '../evil' };

      await expect(controller.upload(file, dto as any, req)).rejects.toThrow(
        BadRequestException,
      );

      expect(fs.existsSync(file.path)).toBe(false);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('拒绝非正整数 bundleVersion 并清理临时文件', async () => {
      const file = makeTempFile('bundle');
      const dto = { ...baseDto(), bundleVersion: 0 };

      await expect(controller.upload(file, dto as any, req)).rejects.toThrow(
        /bundleVersion 必须为正整数/,
      );

      expect(fs.existsSync(file.path)).toBe(false);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('拒绝超过 Int32 上界的 bundleVersion 并清理临时文件', async () => {
      const file = makeTempFile('bundle');
      const dto = { ...baseDto(), bundleVersion: 2147483648 };

      await expect(controller.upload(file, dto as any, req)).rejects.toThrow(
        /bundleVersion 必须为正整数且不超过 2147483647/,
      );

      expect(fs.existsSync(file.path)).toBe(false);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('拒绝 SHA-256 不匹配的包并清理临时文件', async () => {
      const file = makeTempFile('tampered bundle');
      const dto = { ...baseDto(), fileHash: 'a'.repeat(64) };

      await expect(controller.upload(file, dto as any, req)).rejects.toThrow(
        /SHA-256 校验失败/,
      );

      expect(fs.existsSync(file.path)).toBe(false);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('合法上传时以服务端实测 SHA-256 写入记录', async () => {
      const content = 'legit bundle bytes';
      const file = makeTempFile(content);
      const expectedHash = createHash('sha256')
        .update(content)
        .digest('hex');
      const dto = {
        ...baseDto(),
        // 客户端传入大写且带空白，应归一化后通过校验
        fileHash: `  ${expectedHash.toUpperCase()}  `,
      };

      const result = await controller.upload(file, dto as any, req);

      expect(result.success).toBe(true);
      expect(service.create).toHaveBeenCalledTimes(1);

      const [passedDto, downloadUrl, fileSize] = service.create.mock.calls[0];
      expect(passedDto.fileHash).toBe(expectedHash);
      expect(passedDto.bundleType).toBe('business');
      expect(downloadUrl).toContain(
        `/downloads/bundles/business-v${dto.bundleVersion}.zip`,
      );
      expect(fileSize).toBe(Buffer.byteLength(content));

      const targetPath = path.join(
        BUNDLE_DIR,
        `business-v${dto.bundleVersion}.zip`,
      );
      createdBundleFiles.push(targetPath);
      expect(fs.existsSync(targetPath)).toBe(true);
      expect(fs.existsSync(file.path)).toBe(false);
    });

    it('service.create 失败时删除新包并还原旧制品', async () => {
      service.create.mockRejectedValueOnce(new Error('数据库写入失败'));
      const dto = baseDto();
      const content = 'new bundle bytes';
      const file = makeTempFile(content);
      dto.fileHash = createHash('sha256').update(content).digest('hex');

      const targetPath = path.join(
        BUNDLE_DIR,
        `business-v${dto.bundleVersion}.zip`,
      );
      createdBundleFiles.push(targetPath);
      fs.writeFileSync(targetPath, 'old bundle bytes');

      await expect(controller.upload(file, dto as any, req)).rejects.toThrow(
        '数据库写入失败',
      );

      expect(service.create).toHaveBeenCalledTimes(1);
      // 新制品已被删除，旧制品被还原
      expect(fs.readFileSync(targetPath, 'utf8')).toBe('old bundle bytes');
      expect(fs.existsSync(file.path)).toBe(false);
      // 不残留 .bak- 备份文件
      const backups = fs
        .readdirSync(BUNDLE_DIR)
        .filter((name) => name.includes(`${dto.bundleVersion}.zip.bak-`));
      expect(backups).toHaveLength(0);
    });

    it('覆盖旧制品成功后清理备份文件', async () => {
      const dto = baseDto();
      const content = 'replacement bundle';
      const file = makeTempFile(content);
      dto.fileHash = createHash('sha256').update(content).digest('hex');

      const targetPath = path.join(
        BUNDLE_DIR,
        `business-v${dto.bundleVersion}.zip`,
      );
      createdBundleFiles.push(targetPath);
      fs.writeFileSync(targetPath, 'stale bundle');

      await controller.upload(file, dto as any, req);

      expect(fs.readFileSync(targetPath, 'utf8')).toBe(content);
      const backups = fs
        .readdirSync(BUNDLE_DIR)
        .filter((name) => name.includes(`${dto.bundleVersion}.zip.bak-`));
      expect(backups).toHaveLength(0);
    });

    it('bundleType 缺省时按 business 处理', async () => {
      const file = makeTempFile('default type');
      const dto = baseDto() as any;
      delete dto.bundleType;
      const content = 'default type';
      dto.fileHash = createHash('sha256').update(content).digest('hex');

      await controller.upload(file, dto, req);

      expect(service.create.mock.calls[0][0].bundleType).toBe('business');
      createdBundleFiles.push(
        path.join(BUNDLE_DIR, `business-v${dto.bundleVersion}.zip`),
      );
    });
  });
});
