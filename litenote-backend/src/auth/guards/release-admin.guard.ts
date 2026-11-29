import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { Request } from 'express';

const RELEASE_KEY_HEADER = 'x-release-api-key';

@Injectable()
export class ReleaseAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const expectedKey = process.env.RELEASE_API_KEY?.trim();
    if (!expectedKey) {
      throw new ServiceUnavailableException(
        'RELEASE_API_KEY 未配置，发布管理接口已关闭',
      );
    }

    const request = context.switchToHttp().getRequest<Request>();
    const providedKey = this.extractKey(request);

    if (!providedKey || !this.safeEqual(providedKey, expectedKey)) {
      throw new UnauthorizedException('无效的发布管理密钥');
    }

    return true;
  }

  private extractKey(request: Request): string | undefined {
    const headerKey = this.readHeader(request, RELEASE_KEY_HEADER);
    if (headerKey) {
      return headerKey;
    }

    const authorization = this.readHeader(request, 'authorization');
    if (authorization) {
      const match = /^Bearer\s+(.+)$/i.exec(authorization);
      if (match && match[1].trim()) {
        return match[1].trim();
      }
    }

    return undefined;
  }

  private readHeader(request: Request, name: string): string | undefined {
    const value = request.headers?.[name];
    const raw = Array.isArray(value) ? value[0] : value;
    if (typeof raw !== 'string') {
      return undefined;
    }
    const trimmed = raw.trim();
    return trimmed || undefined;
  }

  // 先哈希再比较，避免长度差异泄露并保证 timingSafeEqual 输入等长
  private safeEqual(provided: string, expected: string): boolean {
    const providedDigest = createHash('sha256').update(provided).digest();
    const expectedDigest = createHash('sha256').update(expected).digest();
    return timingSafeEqual(providedDigest, expectedDigest);
  }
}
