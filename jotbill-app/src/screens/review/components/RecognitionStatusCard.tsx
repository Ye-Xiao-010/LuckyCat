/**
 * 识别链路状态卡片（从 ReviewScreen 抽出，保持原样）
 */
import React from 'react';
import { Text, View } from 'react-native';
import { Clock3, Loader2, Sparkles } from 'lucide-react-native';
import type { RecognitionStatus } from '../../../native';
import { ThemeColors } from '../../../theme/colors';
import { useTheme } from '../../../providers';
import { useStyles } from '../../../hooks';
import { createStyles } from '../ReviewScreen.styles';

/** 识别链路状态卡片，展示活跃会话、待确认数和 AI 是否在识别中。 */
export function RecognitionStatusCard({
  status,
  colors,
}: {
  status?: RecognitionStatus;
  colors: ThemeColors;
}) {
  const styles = useStyles(createStyles);
  const { isSoft } = useTheme();
  const aiActive = status?.aiRequesting === true;
  const activeSessions = status?.activeSessions ?? 0;
  const pendingCount = status?.pendingCount ?? 0;

  if (isSoft) {
    return (
      <View style={styles.softMetricsRow}>
        <View style={styles.softMetricCard}>
          <Text style={styles.softMetricLabel}>待确认</Text>
          <Text style={styles.softMetricValue}>{pendingCount}</Text>
        </View>
        <View style={styles.softMetricCard}>
          <Text style={styles.softMetricLabel}>活跃会话</Text>
          <Text style={styles.softMetricValue}>{activeSessions}</Text>
        </View>
        <View style={styles.softMetricCard}>
          <Text style={styles.softMetricLabel}>AI 状态</Text>
          <View style={styles.softIdleRow}>
            <View
              style={[
                styles.softStatusDot,
                { backgroundColor: aiActive ? colors.primary : colors.income },
              ]}
            />
            <Text
              style={[
                styles.softMetricStatusText,
                aiActive && { color: colors.primary },
              ]}
            >
              {aiActive ? '识别中' : '空闲'}
            </Text>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.statusCard}>
      <View style={styles.statusHeader}>
        <Sparkles size={18} color={colors.primary} />
        <Text style={styles.statusTitle}>识别链路状态</Text>
      </View>
      <View style={styles.statusMetrics}>
        <View style={styles.metricItem}>
          <Text style={styles.metricValue}>{activeSessions}</Text>
          <Text style={styles.metricLabel}>活跃会话</Text>
        </View>
        <View style={styles.metricDivider} />
        <View style={styles.metricItem}>
          <Text style={styles.metricValue}>{pendingCount}</Text>
          <Text style={styles.metricLabel}>待确认</Text>
        </View>
        <View style={styles.metricDivider} />
        <View style={styles.metricItem}>
          <View style={styles.metricIconRow}>
            {aiActive ? (
              <Loader2 size={16} color={colors.primary} />
            ) : (
              <Clock3 size={16} color={colors.textTertiary} />
            )}
            <Text
              style={[
                styles.metricValueSmall,
                { color: aiActive ? colors.primary : colors.textPrimary },
              ]}
            >
              {aiActive ? '识别中' : '空闲'}
            </Text>
          </View>
          <Text style={styles.metricLabel}>AI 状态</Text>
        </View>
      </View>
    </View>
  );
}
