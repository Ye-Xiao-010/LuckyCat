/**
 * 上传接口异常清理过滤器
 *
 * Multer 在管道 / 拦截器阶段抛出的异常（fileFilter 拒绝、limits 超限、
 * ValidationPipe 校验失败等）不会进入 controller 方法体，controller 内的
 * catch 无法清理已落盘的临时文件，导致 public/downloads 下残留孤儿文件。
 *
 * 该过滤器在异常出口统一删除 `req.file.path`，随后把**原始异常实例**
 * 交回 Nest 内置的 BaseExceptionFilter 处理：不吞异常、不改状态码，
 * 响应格式与 Nest 默认异常流程完全一致。
 */

import { ArgumentsHost, Catch } from '@nestjs/common';
import { BaseExceptionFilter, HttpAdapterHost } from '@nestjs/core';
import { Request } from 'express';
import { existsSync, unlinkSync } from 'fs';

type RequestWithUpload = Request & { file?: Express.Multer.File };

@Catch()
export class UploadCleanupExceptionFilter extends BaseExceptionFilter {
  constructor(httpAdapterHost: HttpAdapterHost) {
    super(httpAdapterHost?.httpAdapter);
  }

  catch(exception: unknown, host: ArgumentsHost): void {
    const request = host.switchToHttp().getRequest<RequestWithUpload>();
    removeUploadQuietly(request?.file?.path);

    // 交给 Nest 默认异常处理：保留原异常实例、原始状态码与响应体
    super.catch(exception, host);
  }
}

function removeUploadQuietly(filePath?: string): void {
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
