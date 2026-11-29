import React, { useEffect } from 'react';
import { NativeModules, NativeEventEmitter, StatusBar } from 'react-native';
import { Provider as PaperProvider, MD3DarkTheme, MD3LightTheme } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient, invalidateCache } from './src/lib/queryClient';
import {
  addPendingChangedListener,
  addPendingCreatedListener,
  nativePendingReminder,
} from './src/native/pendingReminder';
import { addBudgetAlertListener } from './src/native/budgetReminder';
import { markBundleLoaded } from './src/services/hotUpdate';
import { useAppStateManager } from './src/hooks';
import { ThemeProvider, useTheme, AlertProvider, ToastProvider, DisplayPreferencesProvider } from './src/providers';
import { AppErrorBoundary } from './src/components/ui';
import AppNavigator from './src/navigation/AppNavigator';

/** 账单变更后需要同步失效缓存的 Data 模块事件（含原生通知栏「撤销自动记账」删除事件） */
export const BILL_CACHE_INVALIDATION_EVENTS = [
  'onBillCreated',
  'onBillUpdated',
  'onBillDeleted',
] as const;

type BillEventSubscription = { remove: () => void };
type BillEventEmitter = {
  addListener: (event: string, listener: () => void) => BillEventSubscription;
};

/** 订阅账单增删改事件并失效账单缓存；抽成纯订阅函数便于单测。 */
export function subscribeToBillCacheInvalidation(
  emitter: BillEventEmitter,
): BillEventSubscription[] {
  return BILL_CACHE_INVALIDATION_EVENTS.map(event =>
    emitter.addListener(event, () => invalidateCache.bills()),
  );
}

function AppContent() {
  // 管理应用状态，处理后台缓存清理
  useAppStateManager();

  // 获取主题
  const { isDark, isSoft, isHogwarts, colors } = useTheme();

  // 热更新崩溃计数复位：JS bundle 能执行到这里即证明热包健康，必须立即复位
  // 原生侧 crash_count（原生每次启动 +1，达到 2 会静默删除热包回退内置 bundle）。
  // 此前唯一复位点挂在无人使用的 useHotUpdate 里，热包最多存活 2 次启动即被回滚。
  useEffect(() => {
    markBundleLoaded();
  }, []);

  // 自动补全可以同时更换账单账户并迁移余额，详情和账户缓存都要失效。
  // 删除事件必须一并订阅：原生通知栏「撤销自动记账」是删除账单的唯一入口，
  // 漏订阅会让首页/报表在撤销后仍展示已删除的记录。
  useEffect(() => {
    const rawDataModule = NativeModules.Data;
    if (!rawDataModule) {
      console.warn('[App] Data module 不可用，账单变更事件无法订阅');
      return;
    }
    const emitter = new NativeEventEmitter(rawDataModule);
    const subscriptions = subscribeToBillCacheInvalidation(emitter);
    return () => subscriptions.forEach(subscription => subscription.remove());
  }, []);

  // 待确认创建/更新事件:失效识别链路缓存,保证待确认中心及时刷新
  // (数据落库在原生侧完成,本监听只负责 UI 同步;事件负载不含敏感字段)
  useEffect(() => {
    const subscription = addPendingCreatedListener(() => {
      invalidateCache.recognition();
    });
    nativePendingReminder.requestNotificationPermissionIfNeeded().catch(() => undefined);
    return () => subscription.remove();
  }, []);

  // 待确认确认/忽略后的终态事件：确认会写账单+删待确认+更新余额，忽略会删待确认，
  // 两侧缓存都要失效（此前只刷 recognition，确认入账后账单页仍是旧数据）。
  useEffect(() => {
    const subscription = addPendingChangedListener(() => {
      invalidateCache.recognition();
      invalidateCache.bills();
    });
    return () => subscription.remove();
  }, []);

  // 预算超支告警事件:刷新预算进度缓存(系统通知之外的 JS 侧 UI 同步通道)
  useEffect(() => {
    const subscription = addBudgetAlertListener(() => {
      invalidateCache.budgets();
    });
    return () => subscription.remove();
  }, []);

  // 配置 Paper 主题
  const paperTheme = isDark
    ? { ...MD3DarkTheme, colors: { ...MD3DarkTheme.colors, primary: colors.primary } }
    : { ...MD3LightTheme, colors: { ...MD3LightTheme.colors, primary: colors.primary } };

  return (
    <PaperProvider theme={paperTheme}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={isSoft || isHogwarts ? colors.background : colors.surface}
      />
      {/* 内层边界：页面渲染崩溃时无需重建 Provider，点击重新加载即可原地恢复 */}
      <AppErrorBoundary>
        <AppNavigator />
      </AppErrorBoundary>
    </PaperProvider>
  );
}

export default function App() {
  return (
    // 外层边界：即使 ThemeProvider 等 Provider 自身崩溃，也能渲染零依赖的兜底界面
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <SafeAreaProvider>
          <ThemeProvider>
            <DisplayPreferencesProvider>
              <AlertProvider>
                {/* ToastProvider 必须包在 AppContent 之外：它持有全局唯一的 Toast 状态
                    并渲染那唯一的一个 <Toast />。此前没有 Provider，多个页面的
                    showError 写进了各自独立的、未被渲染的 state，用户看不到任何提示。 */}
                <ToastProvider>
                  <AppContent />
                </ToastProvider>
              </AlertProvider>
            </DisplayPreferencesProvider>
          </ThemeProvider>
        </SafeAreaProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
