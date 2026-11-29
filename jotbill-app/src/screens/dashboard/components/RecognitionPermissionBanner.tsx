/**
 * 识别权限引导横幅（从 DashboardScreen 拆出）。
 * 查询、轮询、关闭与跳转设置的行为保持 100% 等价。
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { TriangleAlert, X } from 'lucide-react-native';
import { useStyles } from '../../../hooks';
import { useAlert, useTheme } from '../../../providers';
import { nativeRuntime } from '../../../native';
import type { RecognitionPermission } from '../../../native/runtime';
import { QUERY_KEYS } from '../../../lib/queryClient';
import { createStyles } from '../DashboardScreen.styles';

const PERMISSION_ITEMS = [
  { id: 'accessibility', label: '无障碍权限', impact: '支付结果页和页面规则可能无法识别' },
  { id: 'notificationAccess', label: '通知读取权限', impact: '无法读取支付通知和银行短信' },
  { id: 'overlay', label: '悬浮窗权限', impact: '账单仍可入账，但无法显示编辑弹窗' },
  { id: 'appNotifications', label: '系统通知权限', impact: '收不到自动记账、待确认或预算提醒' },
] as const satisfies readonly { id: RecognitionPermission; label: string; impact: string }[];

export function RecognitionPermissionBanner() {
  const focused = useIsFocused();
  const styles = useStyles(createStyles);
  const { colors } = useTheme();
  const { alert } = useAlert();
  const enabled = Platform.OS === 'android';
  const [dismissed, setDismissed] = useState<Partial<Record<RecognitionPermission, true>>>({});
  const { data, refetch } = useQuery({
    queryKey: QUERY_KEYS.recognition.permissions,
    queryFn: nativeRuntime.getRecognitionPermissions,
    enabled: enabled && focused,
    staleTime: 0,
    retry: false,
  });

  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    const refresh = () => { void refetch({ cancelRefetch: false }); };
    refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') refresh();
    }, 10_000);
    return () => {
      subscription.remove();
      clearInterval(timer);
    };
  }, [enabled, refetch]));

  useEffect(() => {
    if (!data) return;
    setDismissed(previous => {
      const next = { ...previous };
      for (const { id } of PERMISSION_ITEMS) {
        if (data[id] === 'ready' || data[id] === 'not_required') delete next[id];
      }
      return Object.keys(next).length === Object.keys(previous).length ? previous : next;
    });
  }, [data]);

  if (!enabled || !data) return null;
  const issues = PERMISSION_ITEMS.filter(({ id }) =>
    !dismissed[id] && (data[id] === 'missing' || data[id] === 'disconnected'),
  );
  if (issues.length === 0) return null;

  const dismiss = () => {
    setDismissed(previous => {
      const next = { ...previous };
      for (const { id } of issues) next[id] = true;
      return next;
    });
  };

  const openSettings = async (id: RecognitionPermission) => {
    try {
      await nativeRuntime.openRecognitionPermissionSettings(id);
    } catch (error) {
      alert('打开设置失败', error instanceof Error ? error.message : '请手动前往系统设置');
    }
  };

  return (
    <View style={styles.permissionBanner}>
      <View style={styles.permissionHeading}>
        <TriangleAlert size={18} color={colors.warning} />
        <Text style={styles.permissionTitle} accessibilityLiveRegion="polite">权限需要处理</Text>
        <TouchableOpacity
          style={styles.permissionDismiss}
          accessibilityLabel="关闭本次权限提醒"
          accessibilityRole="button"
          onPress={dismiss}
        >
          <X size={19} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>
      {issues.map(({ id, label, impact }) => (
        <View key={id} style={styles.permissionRow}>
          <View style={styles.permissionText}>
            <Text style={styles.permissionLabel}>
              {label}{data[id] === 'disconnected' ? '已开启，服务未连接' : '未授权'}
            </Text>
            <Text style={styles.permissionImpact}>{impact}</Text>
          </View>
          <TouchableOpacity
            style={styles.permissionAction}
            onPress={() => { void openSettings(id); }}
            accessibilityRole="button"
            accessibilityLabel={`前往${label}设置`}
          >
            <Text style={styles.permissionActionText}>去设置 →</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );
}
