/**
 * 单机无网络（飞行模式）运行保障回归测试
 *
 * 验证在 onlineManager.setOnline(false) 且全局 fetch 不可用的极端离线环境下：
 * 1. createQueryClient() 使用 networkMode: 'always'，本地 SQLite Room 查询与变更永不 paused；
 * 2. 领域查询 Hooks 在离线状态下正常执行并返回本地数据；
 * 3. AppErrorBoundary 在离线/Sentry 抛异常时仍能展示降级 UI 并支持原地恢复；
 * 4. 热更新启动复位 markBundleLoaded 与版本号读取 getNativeVersion 纯本地执行、零网络调用。
 */
import React from 'react';
import { Text, NativeModules, Platform } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import {
  QueryClientProvider,
  onlineManager,
  useMutation,
} from '@tanstack/react-query';

const mockCaptureException = jest.fn();
jest.mock('@sentry/react-native', () => ({
  captureException: (...args: unknown[]) => mockCaptureException(...args),
}));

import { createQueryClient } from '../src/lib/queryClient';
import { AppErrorBoundary } from '../src/components/ui/AppErrorBoundary';
import { getNativeVersion, markBundleLoaded } from '../src/services/hotUpdate';

const mockGetAccounts = jest.fn();
const mockGetRules = jest.fn();

jest.mock('../src/native', () => ({
  nativeData: {
    getAccounts: (...args: unknown[]) => mockGetAccounts(...args),
    getNetWorth: jest.fn(),
    getBalanceReconcileWarnings: jest.fn(),
    getBudgets: jest.fn(),
    getBudgetProgress: jest.fn(),
    getFinancialGoals: jest.fn(),
    getRules: (...args: unknown[]) => mockGetRules(...args),
    getPendingTransactions: jest.fn(),
  },
  nativeRecognition: {
    getRecognitionStatus: jest.fn(),
  },
}));

import { useAccounts, useRules } from '../src/hooks';

describe('单机无网络离线运行保障', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    // 强制模拟飞行模式：onlineManager 离线 + 任何意外 fetch 调用立即抛错
    onlineManager.setOnline(false);
    globalThis.fetch = jest.fn(() =>
      Promise.reject(new Error('Network request failed (offline mode)')),
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    onlineManager.setOnline(true);
    globalThis.fetch = originalFetch;
  });

  it('QueryClient 默认配置为离线永不暂停且不因重连触发无谓重查', () => {
    const client = createQueryClient();
    const defaults = client.getDefaultOptions();
    expect(defaults.queries?.networkMode).toBe('always');
    expect(defaults.queries?.refetchOnReconnect).toBe(false);
    expect(defaults.mutations?.networkMode).toBe('always');
    client.clear();
  });

  it('飞行模式下领域查询 Hooks 与本地 mutation 仍立即执行不挂起', async () => {
    mockGetAccounts.mockResolvedValue([
      { id: 'acc-1', name: '现金', isActive: true },
    ]);
    mockGetRules.mockResolvedValue([
      { id: 'rule-1', name: '餐饮自动归类', isActive: true },
    ]);

    const client = createQueryClient();
    let capturedAccountsCount = -1;
    let capturedRulesCount = -1;
    let triggerMutation: (() => Promise<string>) | null = null;

    function OfflineProbe() {
      const { accounts, isLoading } = useAccounts();
      const { rules } = useRules();
      const localSave = useMutation({
        mutationFn: async () => 'saved-locally',
      });
      capturedAccountsCount = accounts.length;
      capturedRulesCount = rules.length;
      triggerMutation = () => localSave.mutateAsync();
      return <Text>{isLoading ? 'loading' : `${accounts.length}:${rules.length}`}</Text>;
    }

    let renderer: ReactTestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      renderer = ReactTestRenderer.create(
        <QueryClientProvider client={client}>
          <OfflineProbe />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(capturedAccountsCount).toBe(1);
    expect(capturedRulesCount).toBe(1);

    let mutationResult = '';
    await act(async () => {
      mutationResult = await triggerMutation!();
    });
    expect(mutationResult).toBe('saved-locally');
    expect(globalThis.fetch).not.toHaveBeenCalled();

    await act(async () => {
      renderer?.unmount();
    });
    client.clear();
  });

  it('离线且 Sentry 上报抛错时 AppErrorBoundary 仍正常渲染降级界面并可恢复', async () => {
    const consoleErrorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mockCaptureException.mockImplementation(() => {
      throw new Error('Sentry offline failure');
    });

    let shouldThrow = true;
    function FlakyChild() {
      if (shouldThrow) {
        throw new Error('offline render crash');
      }
      return <Text testID="recovered">恢复成功</Text>;
    }

    let renderer: ReactTestRenderer.ReactTestRenderer | null = null;
    await act(async () => {
      renderer = ReactTestRenderer.create(
        <AppErrorBoundary>
          <FlakyChild />
        </AppErrorBoundary>,
      );
    });

    expect(mockCaptureException).toHaveBeenCalled();
    const reloadButton = renderer!.root.findByProps({
      testID: 'app-error-boundary-reload',
    });

    shouldThrow = false;
    await act(async () => {
      reloadButton.props.onPress();
    });

    const recovered = renderer!.root.findByProps({ testID: 'recovered' });
    expect(recovered.props.children).toBe('恢复成功');
    expect(globalThis.fetch).not.toHaveBeenCalled();

    await act(async () => {
      renderer?.unmount();
    });
    consoleErrorSpy.mockRestore();
  });

  it('启动期 markBundleLoaded 与 getNativeVersion 零网络依赖', () => {
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    try {
      const markBundleApplied = jest.fn();
      (NativeModules as Record<string, unknown>).HotUpdate = {
        nativeVersionName: '2.1.4',
        markBundleApplied,
      };

      expect(getNativeVersion()).toBe('2.1.4');
      markBundleLoaded();

      expect(markBundleApplied).toHaveBeenCalledTimes(1);
      expect(globalThis.fetch).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(Platform, 'OS', { value: originalOs, configurable: true });
    }
  });
});
