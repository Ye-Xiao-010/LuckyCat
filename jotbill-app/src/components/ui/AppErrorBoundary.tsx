import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import {
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Sentry from '@sentry/react-native';

export interface AppErrorBoundaryProps {
  children: ReactNode;
  /** 崩溃时的额外回调，用于补充日志或埋点。 */
  onError?: (error: Error, errorInfo: ErrorInfo) => void;
  /** 点击「重新加载」重置边界后的回调。 */
  onReset?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * 全局错误边界兜底。
 *
 * 降级界面刻意零依赖 ThemeProvider / useTheme / 原生桥接，只使用内置
 * RN 组件与固定高对比度配色：即便 ThemeProvider 自身崩溃，兜底界面也能渲染。
 */
export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    try {
      Sentry.captureException(error, {
        contexts: { react: { componentStack: errorInfo.componentStack } },
      });
    } catch {
      // Sentry 未初始化或测试环境下不可用时不能二次抛错。
    }

    try {
      this.props.onError?.(error, errorInfo);
    } catch {
      // 调用方回调异常同样不能破坏兜底界面。
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, error: null });
    try {
      this.props.onReset?.();
    } catch {
      // 忽略回调异常，重置状态已经生效。
    }
  };

  render(): ReactNode {
    const { hasError, error } = this.state;
    if (!hasError) {
      return this.props.children;
    }

    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.container}>
          <View style={styles.panel}>
            <Text style={styles.title}>页面出现了一点意外</Text>
            <Text style={styles.message}>
              数据已保存在本地，不会丢失。请尝试重新加载页面。
            </Text>
            {__DEV__ && error?.message ? (
              <View style={styles.devBox}>
                <Text style={styles.devLabel}>开发环境错误信息</Text>
                <Text style={styles.devMessage}>{error.message}</Text>
              </View>
            ) : null}
            <TouchableOpacity
              testID="app-error-boundary-reload"
              accessibilityRole="button"
              accessibilityLabel="重新加载页面"
              style={styles.button}
              onPress={this.handleReset}
            >
              <Text style={styles.buttonText}>重新加载</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F3F4F6',
  },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  panel: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 24,
    paddingVertical: 28,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111827',
    textAlign: 'center',
  },
  message: {
    marginTop: 12,
    fontSize: 15,
    lineHeight: 22,
    color: '#374151',
    textAlign: 'center',
  },
  devBox: {
    marginTop: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    padding: 12,
  },
  devLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#991B1B',
  },
  devMessage: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    color: '#7F1D1D',
  },
  button: {
    marginTop: 24,
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: '#1D4ED8',
    paddingVertical: 14,
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});

export default AppErrorBoundary;
