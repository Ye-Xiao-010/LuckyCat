/**
 * 待确认中心的空态 / 加载态 / 查询错误态（从 ReviewScreen 抽出，保持原样）
 */
import React from 'react';
import { ActivityIndicator, Image, Text, TouchableOpacity, View } from 'react-native';
import { AlertCircle, Bell, RefreshCw } from 'lucide-react-native';
import { ThemeColors } from '../../../theme/colors';
import { useTheme } from '../../../providers';
import { useStyles } from '../../../hooks';
import { HogwartsStarDivider } from '../../../components/ui';
import { HOGWARTS_FONTS, HOGWARTS_IMAGES } from '../../../constants/hogwartsAssets';
import { spacing } from '../../../theme/spacing';
import { createStyles } from '../ReviewScreen.styles';

/** 查询失败提示带重试入口。 */
export function QueryErrorState({
  title,
  onRetry,
  colors,
}: {
  title: string;
  onRetry: () => Promise<unknown>;
  colors: ThemeColors;
}) {
  const styles = useStyles(createStyles);
  return (
    <View style={styles.emptyCard}>
      <AlertCircle size={32} color={colors.error} />
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyText}>请刷新后重试，当前没有可用的查询结果。</Text>
      <TouchableOpacity
        style={styles.errorButton}
        onPress={() => void onRetry()}
        activeOpacity={0.85}
      >
        <RefreshCw size={16} color={colors.textPrimary} />
        <Text style={styles.errorButtonText}>重试</Text>
      </TouchableOpacity>
    </View>
  );
}

export function EmptyState({ colors }: { colors: ThemeColors }) {
  const styles = useStyles(createStyles);
  const { isHogwarts } = useTheme();
  return (
    <View style={styles.emptyCard}>
      {isHogwarts ? (
        <>
          <Image
            source={HOGWARTS_IMAGES.emptyOwl}
            style={{
              width: 136,
              height: 136,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: colors.cardBorder,
              marginBottom: spacing.xs,
            }}
            resizeMode="contain"
          />
          <HogwartsStarDivider color={colors.accent} width={160} />
        </>
      ) : (
        <Bell size={32} color={colors.textTertiary} />
      )}
      <Text
        style={[
          styles.emptyTitle,
          isHogwarts && { fontFamily: HOGWARTS_FONTS.display, fontWeight: undefined },
        ]}
      >
        {isHogwarts ? '猫头鹰信箱已清空' : '暂无待确认交易'}
      </Text>
      <Text
        style={[
          styles.emptyText,
          isHogwarts && { fontFamily: HOGWARTS_FONTS.body },
        ]}
      >
        {isHogwarts
          ? '猫头鹰今天尚未送来新的待确认账单，确认入账后的记录会自动归档至本地账卷。'
          : 'AI 视觉识别或支付通知产生待确认交易时，会在此处显示。确认入账后会写入本地账本并更新账户余额。'}
      </Text>
    </View>
  );
}

/** 初次查询期间单独展示加载态，避免把尚未返回的数据误报为空。 */
export function LoadingState({ colors }: { colors: ThemeColors }) {
  const styles = useStyles(createStyles);
  return (
    <View style={styles.emptyCard}>
      <ActivityIndicator size="small" color={colors.primary} />
      <Text style={styles.emptyTitle}>正在读取待确认交易</Text>
      <Text style={styles.emptyText}>请稍候…</Text>
    </View>
  );
}
