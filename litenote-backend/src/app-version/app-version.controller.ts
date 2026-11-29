import {
  BadRequestException,
  Controller,
  Get,
  Post,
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
} from '@nestjs/swagger';
import { AppVersionService } from './app-version.service';
import { CreateAppVersionDto } from './dto/app-version.dto';
import { join } from 'path';
import { existsSync, mkdirSync, renameSync, unlinkSync } from 'fs';
import { randomUUID } from 'crypto';
import { Request } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { ReleaseAdminGuard } from '../auth/guards/release-admin.guard';
import { UploadCleanupExceptionFilter } from '../common/filters/upload-cleanup-exception.filter';

// APK 存储目录
const UPLOAD_DIR = join(process.cwd(), 'public', 'downloads');

// 与 CreateAppVersionDto 一致的严格 x.y.z：用于拼接文件名，防止路径穿越
const STRICT_SEMVER_REGEX = /^\d+\.\d+\.\d+$/;

// version 字段 DB 类型为 VarChar(20)
const MAX_VERSION_LENGTH = 20;

// 确保目录存在
if (!existsSync(UPLOAD_DIR)) {
  mkdirSync(UPLOAD_DIR, { recursive: true });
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

@ApiTags('app-version')
@Controller('app-version')
export class AppVersionController {
  constructor(private readonly appVersionService: AppVersionService) {}

  /**
   * 检查更新
   * GET /app-version/check?currentVersion=1.0.0&platform=android
   */
  @ApiOperation({ summary: '检查更新', description: '检查是否有新版本可用' })
  @ApiResponse({ status: 200, description: '检查成功' })
  @Public()
  @Get('check')
  async checkUpdate(
    @Query('currentVersion') currentVersion: string,
    @Query('platform') platform?: string,
  ) {
    try {
      const result = await this.appVersionService.checkUpdate(
        currentVersion,
        platform || 'android',
      );
      return { success: true, data: result };
    } catch (error) {
      return { success: true, data: { hasUpdate: false } };
    }
  }

  /**
   * 获取最新版本
   * GET /app-version/latest
   */
  @ApiOperation({ summary: '获取最新版本' })
  @ApiResponse({ status: 200, description: '获取成功' })
  @Public()
  @Get('latest')
  async getLatest(@Query('platform') platform?: string) {
    try {
      const result = await this.appVersionService.getLatest(platform);
      return { success: true, data: result };
    } catch (error) {
      throw new HttpException(
        { success: false, message: error.message },
        HttpStatus.NOT_FOUND,
      );
    }
  }

  /**
   * 上传 APK 并创建版本
   * POST /app-version/upload
   */
  @ApiOperation({ summary: '上传 APK 并创建版本' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: { type: 'string', format: 'binary' },
        version: { type: 'string', example: '1.2.3' },
        updateLog: { type: 'string', example: '修复 bug' },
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
        destination: UPLOAD_DIR,
        filename: (req, file, cb) => {
          // 先用随机临时文件名，确认成功后再重命名，避免并发碰撞
          cb(null, `app-temp-${randomUUID()}.apk`);
        },
      }),
      fileFilter: (req, file, cb) => {
        if (!file.originalname.endsWith('.apk')) {
          cb(new BadRequestException('只允许上传 APK 文件'), false);
        } else {
          cb(null, true);
        }
      },
      limits: { fileSize: 200 * 1024 * 1024 }, // 200MB
    }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: CreateAppVersionDto,
    @Req() req: Request,
  ) {
    try {
      if (!file) {
        throw new BadRequestException('请上传 APK 文件');
      }

      if (
        typeof dto.version !== 'string' ||
        dto.version.length > MAX_VERSION_LENGTH ||
        !STRICT_SEMVER_REGEX.test(dto.version)
      ) {
        throw new BadRequestException(
          `版本号格式必须为 x.y.z 且长度不超过 ${MAX_VERSION_LENGTH}`,
        );
      }

      // 重命名文件为正确的版本号
      const newFilename = `app-v${dto.version}.apk`;
      const newPath = join(UPLOAD_DIR, newFilename);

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
        // 从请求中获取实际的 host
        const protocol = req.protocol;
        const host = req.get('host');
        const baseUrl = process.env.API_BASE_URL || `${protocol}://${host}`;
        const downloadUrl = `${baseUrl}/downloads/${newFilename}`;

        // 记录创建成功后才视为发布成功
        const result = await this.appVersionService.create(dto, downloadUrl);

        // 成功：旧制品已无用，清理备份
        removeFileQuietly(backupPath);

        return {
          success: true,
          message: '版本创建成功',
          data: result,
          downloadUrl,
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
   * 获取所有版本
   * GET /app-version
   */
  @ApiOperation({ summary: '获取所有版本' })
  @Public()
  @UseGuards(ReleaseAdminGuard)
  @Get()
  async findAll(@Query('platform') platform?: string) {
    const result = await this.appVersionService.findAll(platform);
    return { success: true, data: result };
  }

  /**
   * 删除版本
   * DELETE /app-version/:id
   */
  @ApiOperation({ summary: '删除版本' })
  @Public()
  @UseGuards(ReleaseAdminGuard)
  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    try {
      await this.appVersionService.remove(id);
      return { success: true, message: '删除成功' };
    } catch (error) {
      throw new HttpException(
        { success: false, message: error.message },
        HttpStatus.BAD_REQUEST,
      );
    }
  }
}
