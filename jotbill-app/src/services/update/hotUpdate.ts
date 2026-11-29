/**
 * 热更新 API 服务
 */
import { getUpdateJson } from './client';

export interface HotUpdateBundleInfo {
  bundleVersion: number;
  bundleType: 'full' | 'business';
  downloadUrl: string;
  fileHash: string;
  fileSize: number;
  patchAvailable: boolean;
  patchUrl?: string;
  patchHash?: string;
  patchSize?: number;
  updateLog: string;
  forceUpdate: boolean;
  /** 可安装该 bundle 的最低 APK 版本编码（major * 10000 + minor * 100 + patch）。 */
  minNativeCode?: number;
  /** 可安装该 bundle 的最高 APK 版本编码；null 表示不设上限（兼容旧服务端）。 */
  maxNativeCode?: number | null;
}

export interface CheckHotUpdateResponse {
  hasUpdate: boolean;
  bundle?: HotUpdateBundleInfo;
}

export const hotUpdateApi = {
  /**
   * 检查热更新
   */
  async checkUpdate(
    nativeVersion: string,
    bundleVersion: number,
    platform = 'android',
  ): Promise<CheckHotUpdateResponse> {
    console.log('[HotUpdate] 检查热更新, nativeVersion:', nativeVersion, 'bundleVersion:', bundleVersion);
    const result = await getUpdateJson<CheckHotUpdateResponse>('/hot-update/check', {
      nativeVersion,
      bundleVersion,
      platform,
    });
    console.log('[HotUpdate] 检查完成:', result.hasUpdate, result.bundle?.bundleVersion ?? null);
    return result;
  },
};
