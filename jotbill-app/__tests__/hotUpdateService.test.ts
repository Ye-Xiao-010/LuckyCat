import { NativeModules, Platform } from 'react-native';
import RNFS from 'react-native-fs';
import packageJson from '../package.json';
import {
  checkForUpdate,
  downloadAndApplyUpdate,
  getNativeVersion,
  isBundleCompatibleWithNativeVersion,
  markBundleLoaded,
  versionToNativeCode,
} from '../src/services/hotUpdate';
import type { HotUpdateBundleInfo } from '../src/services/update/hotUpdate';
import { downloadUpdateFile, getUpdateJson } from '../src/services/update/client';

jest.mock('../src/services/update/client', () => ({
  getUpdateJson: jest.fn(),
  getSafeUpdateUrl: jest.fn((url: string) => url),
  downloadUpdateFile: jest.fn(),
}));

const nativeModules = NativeModules as unknown as Record<string, unknown>;
const platform = Platform as unknown as { OS: string };
const getUpdateJsonMock = getUpdateJson as unknown as jest.Mock;
const downloadUpdateFileMock = downloadUpdateFile as unknown as jest.Mock;
const existsMock = RNFS.exists as unknown as jest.Mock;
const hashMock = RNFS.hash as unknown as jest.Mock;
const statMock = RNFS.stat as unknown as jest.Mock;

let originalOS: string;

beforeEach(() => {
  jest.clearAllMocks();
  originalOS = platform.OS;
  platform.OS = 'android';
  delete nativeModules.HotUpdate;
  // 只把解压后的 bundle 视为存在，其余目录/临时文件一律不存在。
  existsMock.mockImplementation(async (path: string) =>
    path.endsWith('index.android.bundle'),
  );
  hashMock.mockResolvedValue('bundle-hash');
  statMock.mockResolvedValue({ size: 2048 });
  downloadUpdateFileMock.mockResolvedValue(undefined);
});

afterEach(() => {
  platform.OS = originalOS;
  delete nativeModules.HotUpdate;
  jest.restoreAllMocks();
});

function createBundle(overrides: Partial<HotUpdateBundleInfo> = {}): HotUpdateBundleInfo {
  return {
    bundleVersion: 2,
    bundleType: 'full',
    downloadUrl: 'https://updates.example.com/bundle.zip',
    fileHash: 'bundle-hash',
    fileSize: 2048,
    patchAvailable: false,
    updateLog: '修复若干问题',
    forceUpdate: false,
    ...overrides,
  };
}

function installNativeHotUpdate(module: Record<string, unknown>): void {
  nativeModules.HotUpdate = module;
}

describe('getNativeVersion', () => {
  test('优先返回编译进 APK 的原生版本号并去除空白', () => {
    installNativeHotUpdate({ nativeVersionName: ' 3.2.1 ' });
    expect(getNativeVersion()).toBe('3.2.1');
  });

  test('原生常量缺失或为空时回退 package.json', () => {
    expect(getNativeVersion()).toBe(packageJson.version);
    installNativeHotUpdate({ nativeVersionName: '   ' });
    expect(getNativeVersion()).toBe(packageJson.version);
  });
});

describe('versionToNativeCode', () => {
  test('合法三段版本按 major * 10000 + minor * 100 + patch 编码', () => {
    expect(versionToNativeCode('2.1.4')).toBe(20104);
    expect(versionToNativeCode('10.0.3')).toBe(100003);
    expect(versionToNativeCode('1.2.3-rc1')).toBe(10203);
  });

  test('非法版本字符串返回 null', () => {
    expect(versionToNativeCode('')).toBeNull();
    expect(versionToNativeCode('2.1')).toBeNull();
    expect(versionToNativeCode('2.1.4.5')).toBeNull();
    expect(versionToNativeCode('abc')).toBeNull();
  });
});

describe('isBundleCompatibleWithNativeVersion', () => {
  test('未提供任何边界时兼容旧服务端', () => {
    expect(isBundleCompatibleWithNativeVersion({}, '2.1.4')).toBe(true);
    expect(
      isBundleCompatibleWithNativeVersion(
        { minNativeCode: undefined, maxNativeCode: null },
        '2.1.4',
      ),
    ).toBe(true);
  });

  test('落在区间内（含边界）兼容', () => {
    expect(
      isBundleCompatibleWithNativeVersion(
        { minNativeCode: 20000, maxNativeCode: 20199 },
        '2.1.4',
      ),
    ).toBe(true);
    expect(
      isBundleCompatibleWithNativeVersion(
        { minNativeCode: 20104, maxNativeCode: 20104 },
        '2.1.4',
      ),
    ).toBe(true);
  });

  test('低于 minNativeCode 或高于 maxNativeCode 时拒绝', () => {
    expect(
      isBundleCompatibleWithNativeVersion({ minNativeCode: 20200 }, '2.1.4'),
    ).toBe(false);
    expect(
      isBundleCompatibleWithNativeVersion({ maxNativeCode: 20103 }, '2.1.4'),
    ).toBe(false);
  });

  test('存在边界但原生版本无法解析时拒绝', () => {
    expect(
      isBundleCompatibleWithNativeVersion({ minNativeCode: 20000 }, 'dev-build'),
    ).toBe(false);
  });
});

describe('checkForUpdate', () => {
  test('服务端返回 minNativeCode 高于当前 APK 的 bundle 时拒绝更新', async () => {
    installNativeHotUpdate({ nativeVersionName: '2.1.4' });
    getUpdateJsonMock.mockResolvedValue({
      hasUpdate: true,
      bundle: createBundle({ minNativeCode: 20200 }),
    });
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(checkForUpdate()).resolves.toEqual({ hasUpdate: false });
    expect(warnSpy).toHaveBeenCalled();
  });

  test('兼容的 bundle 正常返回更新', async () => {
    installNativeHotUpdate({ nativeVersionName: '2.1.4' });
    const bundle = createBundle({ minNativeCode: 20000, maxNativeCode: 20999 });
    getUpdateJsonMock.mockResolvedValue({ hasUpdate: true, bundle });

    await expect(checkForUpdate()).resolves.toEqual({ hasUpdate: true, bundle });
  });
});

describe('downloadAndApplyUpdate', () => {
  test('拒绝不兼容 bundle 且不触发下载', async () => {
    const applyPreparedBundle = jest.fn(async () => true);
    installNativeHotUpdate({
      nativeVersionName: '2.1.4',
      applyPreparedBundle,
    });
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const result = await downloadAndApplyUpdate(
      createBundle({ minNativeCode: 99999 }),
    );

    expect(result).toBe(false);
    expect(downloadUpdateFileMock).not.toHaveBeenCalled();
    expect(applyPreparedBundle).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
  });

  test('合法更新成功后不调用 markBundleApplied，仅由 markBundleLoaded 复位', async () => {
    const applyPreparedBundle = jest.fn(async () => true);
    const markBundleApplied = jest.fn();
    installNativeHotUpdate({
      nativeVersionName: '2.1.4',
      applyPreparedBundle,
      markBundleApplied,
    });

    const result = await downloadAndApplyUpdate(createBundle());

    expect(result).toBe(true);
    expect(downloadUpdateFileMock).toHaveBeenCalledTimes(1);
    expect(applyPreparedBundle).toHaveBeenCalledTimes(1);
    // 下载成功后不能提前复位崩溃计数，避免削弱原生 crash_count >= 2 的回滚保护。
    expect(markBundleApplied).not.toHaveBeenCalled();

    markBundleLoaded();
    expect(markBundleApplied).toHaveBeenCalledTimes(1);
  });
});
