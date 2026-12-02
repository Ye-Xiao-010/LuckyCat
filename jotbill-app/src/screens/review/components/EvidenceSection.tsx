/**
 * 支付证据摘要区块（从 ReviewScreen 抽出，保持原样）
 */
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Bell, RefreshCw } from 'lucide-react-native';
import type { PaymentEvidence } from '../../../native';
import { ThemeColors } from '../../../theme/colors';
import { useStyles } from '../../../hooks';
import { createStyles } from '../ReviewScreen.styles';
import {
  EVIDENCE_SOURCE_LABELS,
  formatAmount,
  shortenOrderId,
} from '../reviewUtils';

export function NoSessionEvidenceState() {
  const styles = useStyles(createStyles);
  return (
    <View style={styles.evidenceSection}>
      <Text style={styles.evidenceTitle}>支付证据</Text>
      <Text style={styles.evidenceEmpty}>无关联结算会话，未查询支付证据。</Text>
    </View>
  );
}

/**
 * 支付证据摘要区块（阶段四 T7）。
 * 只展示结构化摘要（来源、金额、订单号、状态），不展示通知原文。
 */
export function EvidenceSection({
  evidences,
  loading,
  error,
  onRetry,
  colors,
}: {
  evidences: PaymentEvidence[];
  loading: boolean;
  error: boolean;
  onRetry: () => Promise<unknown>;
  colors: ThemeColors;
}) {
  const styles = useStyles(createStyles);
  if (loading) {
    return (
      <View style={styles.evidenceSection}>
        <Text style={styles.evidenceTitle}>支付证据</Text>
        <Text style={styles.evidenceEmpty}>正在读取…</Text>
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.evidenceSection}>
        <Text style={styles.evidenceTitle}>支付证据</Text>
        <Text style={styles.evidenceEmpty}>支付证据读取失败。</Text>
        <TouchableOpacity
          style={styles.evidenceRetryButton}
          onPress={() => void onRetry()}
          activeOpacity={0.85}
        >
          <RefreshCw size={14} color={colors.textPrimary} />
          <Text style={styles.retryButtonText}>重试</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (evidences.length === 0) {
    return (
      <View style={styles.evidenceSection}>
        <Text style={styles.evidenceTitle}>支付证据</Text>
        <Text style={styles.evidenceEmpty}>
          暂无支付成功证据，等待支付通知或支付结果页确认。
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.evidenceSection}>
      <View style={styles.evidenceHeader}>
        <Bell size={13} color={colors.primary} />
        <Text style={styles.evidenceTitle}>
          支付证据（{evidences.length} 条）
        </Text>
      </View>
      {evidences.map((evidence) => (
        <View key={evidence.evidenceId} style={styles.evidenceRow}>
          <View style={styles.evidenceBadge}>
            <Text style={styles.evidenceBadgeText}>
              {EVIDENCE_SOURCE_LABELS[evidence.sourceType] ??
                String(evidence.sourceType)}
            </Text>
          </View>
          <Text style={styles.evidenceAmount} numberOfLines={1}>
            {formatAmount(evidence.amountMinor ?? 0, 'expense')}
          </Text>
          {evidence.orderId ? (
            <Text style={styles.evidenceOrder} numberOfLines={1}>
              {shortenOrderId(evidence.orderId)}
            </Text>
          ) : (
            <Text style={styles.evidenceOrder}>无订单号</Text>
          )}
        </View>
      ))}
    </View>
  );
}
