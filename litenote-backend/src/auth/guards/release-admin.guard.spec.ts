import 'reflect-metadata';
import {
  ExecutionContext,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ReleaseAdminGuard } from './release-admin.guard';

describe('ReleaseAdminGuard', () => {
  const ENV_KEY = 'RELEASE_API_KEY';
  const VALID_KEY = 'super-secret-release-key';
  let originalEnvValue: string | undefined;

  const createContext = (headers: Record<string, unknown>): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ headers }),
      }),
    }) as unknown as ExecutionContext;

  let guard: ReleaseAdminGuard;

  beforeEach(() => {
    originalEnvValue = process.env[ENV_KEY];
    delete process.env[ENV_KEY];
    guard = new ReleaseAdminGuard();
  });

  afterEach(() => {
    if (originalEnvValue === undefined) {
      delete process.env[ENV_KEY];
    } else {
      process.env[ENV_KEY] = originalEnvValue;
    }
  });

  const expectStatus = (fn: () => unknown, status: number, messagePart: string) => {
    expect.assertions(3);
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(
        status === 503 ? ServiceUnavailableException : UnauthorizedException,
      );
      expect(error.getStatus()).toBe(status);
      expect(error.message).toContain(messagePart);
    }
  };

  it('未配置 RELEASE_API_KEY 时 fail-closed，返回 503', () => {
    expectStatus(
      () => guard.canActivate(createContext({})),
      503,
      'RELEASE_API_KEY 未配置',
    );
  });

  it('RELEASE_API_KEY 为空白字符串时同样返回 503', () => {
    process.env[ENV_KEY] = '   ';
    expectStatus(
      () => guard.canActivate(createContext({ 'x-release-api-key': 'anything' })),
      503,
      'RELEASE_API_KEY 未配置',
    );
  });

  it('已配置密钥但请求未携带凭证时返回 401', () => {
    process.env[ENV_KEY] = VALID_KEY;
    expectStatus(
      () => guard.canActivate(createContext({})),
      401,
      '无效的发布管理密钥',
    );
  });

  it('携带错误密钥时返回 401', () => {
    process.env[ENV_KEY] = VALID_KEY;
    expectStatus(
      () => guard.canActivate(createContext({ 'x-release-api-key': 'wrong-key' })),
      401,
      '无效的发布管理密钥',
    );
  });

  it('x-release-api-key 正确时放行', () => {
    process.env[ENV_KEY] = VALID_KEY;
    expect(
      guard.canActivate(createContext({ 'x-release-api-key': VALID_KEY })),
    ).toBe(true);
  });

  it('x-release-api-key 为数组时取首项比对', () => {
    process.env[ENV_KEY] = VALID_KEY;
    expect(
      guard.canActivate(
        createContext({ 'x-release-api-key': [VALID_KEY, 'other-key'] }),
      ),
    ).toBe(true);
  });

  it('Authorization: Bearer 正确时放行', () => {
    process.env[ENV_KEY] = VALID_KEY;
    expect(
      guard.canActivate(
        createContext({ authorization: `Bearer ${VALID_KEY}` }),
      ),
    ).toBe(true);
  });

  it('Authorization: Bearer 错误时返回 401', () => {
    process.env[ENV_KEY] = VALID_KEY;
    expectStatus(
      () =>
        guard.canActivate(
          createContext({ authorization: 'Bearer wrong-key' }),
        ),
      401,
      '无效的发布管理密钥',
    );
  });

  it('环境变量密钥两端空白会被 trim 后比对', () => {
    process.env[ENV_KEY] = `  ${VALID_KEY}  `;
    expect(
      guard.canActivate(createContext({ 'x-release-api-key': VALID_KEY })),
    ).toBe(true);
  });
});
