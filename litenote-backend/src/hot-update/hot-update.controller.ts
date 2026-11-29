import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseIntPipe,
  HttpException,
  HttpStatus,
  UseGuards,
  UseInterceptors,
  UseFilters,
  UploadedFile,
  Req,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiConsumes,
  ApiBody,
  ApiQuery,
} from '@nestjs/swagger';
import { HotUpdateService } from './hot-update.service';
import { UploadHotUpdateDto } from './dto/hot-update.dto';
import { join } from 'path';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  renameSync,
  statSync,
  unlinkSync,
} from 'fs';
import { createHash, randomUUID } from 'crypto';
import { Request } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { ReleaseAdminGuard } from '../auth/guards/release-admin.guard';
import { UploadCleanupExceptionFilter } from '../common/filters/upload-cleanup-exception.filter';

// Bundle 存储目录
const BUNDLE_DIR = join(process.cwd(), 'public', 'downloads', 'bundles');

// 允许的 bundle 类型（同时用于拼接文件名，必须严格白名单）
const ALLOWED_BUNDLE_TYPES: readonly string[] = ['business', 'full', 'patch'];

// Prisma Int 字段（bundleVersion）的上界，超出会导致写入失败
const MAX_INT32 = 2147483647;

// 确保目录存在
if (!existsSync(BUNDLE_DIR)) {
  mkdirSync(BUNDLE_DIR, { recursive: true });
}

function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function removeFileQuietly(filePath?: string): void {
  if (!filePath) {
    return;
  }
  try {
    if (existsSync(filePath)) {
      unlinkSync(filePath);
    }
  } catch {
    // 清理失败不应掩盖原始异常
  }
}

function restoreBackupQuietly(
  backupPath: string | undefined,
  targetPath: string,
): void {
  if (!backupPath || !existsSync(backupPath)) {
    return;
  }
  try {
    renameSync(backupPath, targetPath);
  } catch {
    // 还原失败不应掩盖原始异常
  }
}

@ApiTags('hot-update')
@Controller('hot-update')
export class HotUpdateController {
  constructor(private readonly hotUpdateService: HotUpdateService) {}

  /**
   * 检查热更新
   */
  @ApiOperation({ summary: '检查热更新' })
  @ApiQuery({ name: 'nativeVersion', description: '原生版本号', example: '0.0.29' })
  @ApiQuery({ name: 'bundleVersion', description: '当前 bundle 版本', example: '0' })
  @ApiQuery({ name: 'platform', description: '平台', required: false })
  @ApiResponse({ status: 200, description: '检查成功' })
  @Public()
  @Get('check')
  async checkUpdate(
    @Query('nativeVersion') nativeVersion: string,
    @Query('bundleVersion') bundleVersion: string,
    @Query('platform') platform?: string,
  ) {
    try {
      const result = await this.hotUpdateService.checkUpdate(
        nativeVersion,
        parseInt(bundleVersion, 10) || 0,
        platform || 'android',
      );
      return { success: true, data: result };
    } catch (error) {
      return { success: true, data: { hasUpdate: false } };
    }
  }

  /**
   * 上传 bundle zip
   */
  @ApiOperation({ summary: '上传热更新 bundle' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        bundleVersion: { type: 'number', example: 1 },
        targetVersion: { type: 'string', example: '0.0.29' },
        minNativeCode: { type: 'number', example: 29 },
        maxNativeCode: { type: 'number' },
        bundleType: { type: 'string', default: 'business' },
        fileHash: { type: 'string' },
        updateLog: { type: 'string' },
        forceUpdate: { type: 'boolean' },
        platform: { type: 'string', default: 'android' },
      },
    },
  })
  @ApiResponse({ status: 201, description: '上传成功' })
  @Public()
  @UseGuards(ReleaseAdminGuard)
  @UseFilters(UploadCleanupExceptionFilter)
  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: BUNDLE_DIR,
        filename: (req, file, cb) => {
          // 随机文件名，避免同毫秒并发上传互相覆盖
          cb(null, `bundle-temp-${randomUUID()}.zip`);
        },
      }),
      fileFilter: (req, file, cb) => {
        if (!file.originalname.endsWith('.zip')) {
          cb(new BadRequestException('只允许上传 ZIP 文件'), false);
        } else {
          cb(null, true);
        }
      },
      limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
    }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: UploadHotUpdateDto,
    @Req() req: Request,
  ) {
    try {
      if (!file) {
        throw new BadRequestException('请上传 bundle ZIP 文件');
      }

      const bundleType = (dto.bundleType || 'business').trim();
      if (!ALLOWED_BUNDLE_TYPES.includes(bundleType)) {
        throw new BadRequestException(
          `bundleType 必须为以下值之一: ${ALLOWED_BUNDLE_TYPES.join(', ')}`,
        );
      }

      const bundleVersion = Number(dto.bundleVersion);
      if (
        !Number.isInteger(bundleVersion) ||
        bundleVersion <= 0 ||
        bundleVersion > MAX_INT32
      ) {
        throw new BadRequestException(
          `bundleVersion 必须为正整数且不超过 ${MAX_INT32}`,
        );
      }

      // 以服务端实际文件内容为准计算 SHA-256，防止客户端伪造哈希
      const computedHash = await computeFileSha256(file.path);
      const providedHash =
        typeof dto.fileHash === 'string'
          ? dto.fileHash.trim().toLowerCase()
          : '';
      if (providedHash && providedHash !== computedHash) {
        throw new BadRequestException('文件 SHA-256 校验失败，请重新上传');
      }

      dto.bundleType = bundleType;
      dto.fileHash = computedHash;

      const newFilename = `${bundleType}-v${bundleVersion}.zip`;
      const newPath = join(BUNDLE_DIR, newFilename);

      // 目标制品已存在时先备份，create 失败可还原，避免旧包被覆盖后无法恢复
      let backupPath: string | undefined;
      if (existsSync(newPath)) {
        backupPath = `${newPath}.bak-${randomUUID()}`;
        renameSync(newPath, backupPath);
      }

      try {
        renameSync(file.path, newPath);
      } catch (error) {
        restoreBackupQuietly(backupPath, newPath);
        throw error;
      }

      try {
        const fileSize = statSync(newPath).size;

        // 构建下载 URL
        const protocol = req.protocol;
        const host = req.get('host');
        const baseUrl = process.env.API_BASE_URL || `${protocol}://${host}`;
        const downloadUrl = `${baseUrl}/downloads/bundles/${newFilename}`;

        // 记录创建成功后才视为发布成功
        const record = await this.hotUpdateService.create(
          dto,
          downloadUrl,
          fileSize,
        );

        // 成功：旧制品已无用，清理备份
        removeFileQuietly(backupPath);

        return {
          success: true,
          message: '热更新版本创建成功',
          data: record,
        };
      } catch (error) {
        // 失败：删除已移入的新制品，并还原备份的旧制品
        removeFileQuietly(newPath);
        restoreBackupQuietly(backupPath, newPath);
        removeFileQuietly(file?.path);
        throw error;
      }
    } catch (error) {
      removeFileQuietly(file?.path);
      if (error instanceof HttpException) {
        throw error;
      }
      throw new HttpException(
        { success: false, message: error.message },
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * 获取所有热更新版本
   */
  @ApiOperation({ summary: '获取所有热更新版本' })
  @Public()
  @UseGuards(ReleaseAdminGuard)
  @Get('list')
  async findAll(@Query('platform') platform?: string) {
    const result = await this.hotUpdateService.findAll(platform);
    return { success: true, data: result };
  }

  /**
   * 停用版本（回滚）
   */
  @ApiOperation({ summary: '停用热更新版本' })
  @Public()
  @UseGuards(ReleaseAdminGuard)
  @Patch(':id/deactivate')
  async deactivate(@Param('id', ParseIntPipe) id: number) {
    try {
      const result = await this.hotUpdateService.deactivate(id);
      return { success: true, message: '已停用', data: result };
    } catch (error) {
      throw new HttpException(
        { success: false, message: error.message },
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  /**
   * 删除版本
   */
  @ApiOperation({ summary: '删除热更新版本' })
  @Public()
  @UseGuards(ReleaseAdminGuard)
  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    try {
      await this.hotUpdateService.remove(id);
      return { success: true, message: '删除成功' };
    } catch (error) {
      throw new HttpException(
        { success: false, message: error.message },
        HttpStatus.BAD_REQUEST,
      );
    }
  }
}
