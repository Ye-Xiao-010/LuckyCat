import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import * as fs from 'fs';
import * as path from 'path';
import { AppVersionController } from './app-version.controller';
import { AppVersionService } from './app-version.service';
import { ReleaseAdminGuard } from '../auth/guards/release-admin.guard';
import { IS_PUBLIC_KEY } from '../auth/decorators/public.decorator';

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'downloads');

type AdminHandlerName = 'upload' | 'findAll' | 'remove';
const ADMIN_HANDLERS: AdminHandlerName[] = ['upload', 'findAll', 'remove'];

type PublicHandlerName = 'checkUpdate' | 'getLatest';
const PUBLIC_HANDLERS: PublicHandlerName[] = ['checkUpdate', 'getLatest'];

function getGuards(target: object): unknown[] {
  return Reflect.getMetadata(GUARDS_METADATA, target) ?? [];
}

function isPublic(target: object): boolean {
  return Reflect.getMetadata(IS_PUBLIC_KEY, target) === true;
}

describe('AppVersionController', () => {
  describe('路由安全元数据', () => {
    it('类级别不应标记 @Public()', () => {
      expect(isPublic(AppVersionController)).toBe(false);
      expect(
        Reflect.getMetadata(IS_PUBLIC_KEY, AppVersionController),
      ).toBeUndefined();
    });

    it.each(PUBLIC_HANDLERS)(
      '客户端只读接口 %s 公开且不挂 ReleaseAdminGuard',
      (name) => {
        const handler = AppVersionController.prototype[name];
        expect(isPublic(handler)).toBe(true);
        expect(getGuards(handler)).not.toContain(ReleaseAdminGuard);
      },
    );

    it.each(ADMIN_HANDLERS)(
      '管理接口 %s 标记 @Public() 并挂 ReleaseAdminGuard',
      (name) => {
        const handler = AppVersionController.prototype[name];
        expect(isPublic(handler)).toBe(true);
        expect(getGuards(handler)).toContain(ReleaseAdminGuard);
      },
    );
  });

  describe('upload 加固', () => {
    let controller: AppVersionController;
    let service: { create: jest.Mock };
    let tmpDir: string;
    let createdApkFiles: string[];
    const req = {
      protocol: 'http',
      get: () => 'localhost:3006',
    } as any;

    const makeTempFile = (content: string): Express.Multer.File => {
      const filePath = path.join(
        tmpDir,
        `upload-${Date.now()}-${Math.random().toString(16).slice(2)}.apk`,
      );
      fs.writeFileSync(filePath, content);
      return {
        path: filePath,
        originalname: 'app.apk',
      } as Express.Multer.File;
    };

    beforeEach(() => {
      service = { create: jest.fn().mockResolvedValue({ id: 1 }) };
      controller = new AppVersionController(
        service as unknown as AppVersionService,
      );
      tmpDir = fs.mkdtempSync(path.join(UPLOAD_DIR, 'jest-apk-'));
      createdApkFiles = [];
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      for (const file of createdApkFiles) {
        fs.rmSync(file, { force: true });
      }
    });

    it('缺少文件时拒绝上传', async () => {
      await expect(
        controller.upload(
          undefined,
          { version: '1.2.3', updateLog: 'test' } as any,
          req,
        ),
      ).rejects.toThrow(BadRequestException);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('拒绝路径穿越的版本号并清理临时文件', async () => {
      const file = makeTempFile('malicious apk');
      const dto = { version: '1.0.0/../../pwn', updateLog: 'evil' };

      await expect(controller.upload(file, dto as any, req)).rejects.toThrow(
        BadRequestException,
      );

      expect(fs.existsSync(file.path)).toBe(false);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('拒绝非 SemVer 版本号并清理临时文件', async () => {
      const file = makeTempFile('apk');
      const dto = { version: 'v1.2', updateLog: 'test' };

      await expect(controller.upload(file, dto as any, req)).rejects.toThrow(
        /版本号格式必须为 x\.y\.z/,
      );

      expect(fs.existsSync(file.path)).toBe(false);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('拒绝预发布版本号（与 DTO 保持一致）并清理临时文件', async () => {
      const file = makeTempFile('apk');
      const dto = { version: '1.2.3-rc.1', updateLog: 'test' };

      await expect(controller.upload(file, dto as any, req)).rejects.toThrow(
        /版本号格式必须为 x\.y\.z/,
      );

      expect(fs.existsSync(file.path)).toBe(false);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('拒绝超过 20 个字符的版本号并清理临时文件', async () => {
      const file = makeTempFile('apk');
      const dto = {
        version: '1111111111.1111111111.1',
        updateLog: 'test',
      };

      await expect(controller.upload(file, dto as any, req)).rejects.toThrow(
        /长度不超过 20/,
      );

      expect(fs.existsSync(file.path)).toBe(false);
      expect(service.create).not.toHaveBeenCalled();
    });

    it('合法 x.y.z 版本号可正常上传', async () => {
      const file = makeTempFile('valid apk');
      const version = `90.${Math.floor(Math.random() * 1000)}.${
        Math.floor(Math.random() * 1000)
      }`;
      const dto = { version, updateLog: 'test' };

      const result = await controller.upload(file, dto as any, req);

      expect(result.success).toBe(true);
      expect(service.create).toHaveBeenCalledTimes(1);
      expect(result.downloadUrl).toContain(`/downloads/app-v${version}.apk`);

      const targetPath = path.join(UPLOAD_DIR, `app-v${version}.apk`);
      createdApkFiles.push(targetPath);
      expect(fs.existsSync(targetPath)).toBe(true);
    });

    it('service.create 失败时删除新包并还原旧制品', async () => {
      service.create.mockRejectedValueOnce(new Error('数据库写入失败'));
      const version = `91.${Math.floor(Math.random() * 1000)}.${Math.floor(
        Math.random() * 1000,
      )}`;
      const file = makeTempFile('new apk bytes');

      const targetPath = path.join(UPLOAD_DIR, `app-v${version}.apk`);
      createdApkFiles.push(targetPath);
      fs.writeFileSync(targetPath, 'old apk bytes');

      await expect(
        controller.upload(file, { version, updateLog: 'test' } as any, req),
      ).rejects.toThrow('数据库写入失败');

      expect(service.create).toHaveBeenCalledTimes(1);
      expect(fs.readFileSync(targetPath, 'utf8')).toBe('old apk bytes');
      expect(fs.existsSync(file.path)).toBe(false);
      const backups = fs
        .readdirSync(UPLOAD_DIR)
        .filter((name) => name.includes('app-v') && name.includes('.apk.bak-'));
      expect(backups).toHaveLength(0);
    });
  });
});
