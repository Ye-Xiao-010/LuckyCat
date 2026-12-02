/**
 * 待确认批量选择栏（从 ReviewScreen 抽出，保持原样）
 */
import React, { useCallback, useState } from 'react';
import { BackHandler, FlatList, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, ChevronLeft } from 'lucide-react-native';
import { nativeData, type PendingTransaction } from '../../../native';
import { formatPlatform } from '../../../utils/paymentPlatform';
import { useAlert, useTheme } from '../../../providers';
import { useStyles } from '../../../hooks';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createStyles } from '../ReviewScreen.styles';
import { EmptyState, LoadingState, QueryErrorState } from './ReviewEmptyState';
import {
  describeConfirmError,
  formatAmount,
  formatTime,
  SOURCE_LABELS,
  TYPE_LABELS,
} from '../reviewUtils';

export function PendingBatchSelection({ onClose, onIgnored }: { onClose: () => void; onIgnored: () => void }) {
  const styles = useStyles(createStyles);
  const { isSoft } = useTheme();
  const { alert, confirm } = useAlert();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const selectionQuery = useQuery({
    // Keep the selection snapshot separate from the list invalidated by every new transaction.
    queryKey: ['review', 'pending-selection'],
    queryFn: () => nativeData.getPendingTransactions({ all: true }),
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: false,
  });
  const items = selectionQuery.data?.items ?? [];
  const selectedItems = items.filter(item => selected.has(item.pendingId));
  const allSelected = items.length > 0 && selectedItems.length === items.length;
  const { mutate: ignoreItems, isPending } = useMutation({
    retry: false,
    mutationFn: (records: PendingTransaction[]) =>
      nativeData.ignorePendingTransactions(records.map(({ pendingId, version }) => ({ pendingId, version }))),
    onSuccess: ({ ignoredCount }, records) => {
      onIgnored();
      onClose();
      const notIgnored = records.length - ignoredCount;
      if (notIgnored > 0) {
        alert('批量忽略结果', `已忽略 ${ignoredCount} 笔，${notIgnored} 笔已变更或已处理。请查看最新列表。`);
      }
    },
    onError: error => alert('批量忽略失败', describeConfirmError(error)),
  });

  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isPending) onClose();
      return true;
    });
    return () => subscription.remove();
  }, [isPending, onClose]));

  const ready = !selectionQuery.isFetching && !selectionQuery.isError;
  const canSelect = ready && items.length > 0 && !isPending;
  const canIgnore = canSelect && selectedItems.length > 0;

  const confirmIgnore = () => {
    if (!canIgnore) return;
    confirm(
      '忽略选中的交易？',
      `将忽略已选的 ${selectedItems.length} 笔待确认交易。这些交易不会入账。`,
      () => ignoreItems(selectedItems),
      undefined,
      { confirmText: '确认忽略', destructive: true },
    );
  };

  if (isSoft) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.selectionEntry}
            onPress={onClose}
            disabled={isPending}
            accessibilityLabel="取消多选"
            accessibilityRole="button"
          >
            <Text style={styles.softCancelText}>取消</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>选择要忽略的交易</Text>
          <TouchableOpacity
            style={[styles.selectionEntry, !canSelect && styles.actionButtonDisabled]}
            disabled={!canSelect}
            accessibilityRole="button"
            onPress={() => setSelected(allSelected ? new Set() : new Set(items.map(item => item.pendingId)))}
          >
            <Text style={styles.selectionEntryText}>{allSelected ? '取消全选' : '全选'}</Text>
          </TouchableOpacity>
        </View>
        {selectionQuery.isFetching ? (
          <LoadingState colors={styles._colors} />
        ) : selectionQuery.isError ? (
          <QueryErrorState title="待确认交易读取失败" onRetry={() => selectionQuery.refetch()} colors={styles._colors} />
        ) : (
          <FlatList
            style={styles.scrollView}
            contentContainerStyle={[styles.content, { paddingBottom: 104 }]}
            keyExtractor={item => item.pendingId}
            data={items}
            ListEmptyComponent={<EmptyState colors={styles._colors} />}
            renderItem={({ item }) => {
              const checked = selected.has(item.pendingId);
              const title = item.merchant || item.productDescription || formatPlatform(item.platform) || SOURCE_LABELS[item.sourceType] || '待确认交易';
              const amount = item.amountMinor > 0 ? formatAmount(item.amountMinor, item.type) : '金额未知';
              const details = `${SOURCE_LABELS[item.sourceType] ?? item.sourceType} · ${formatTime(item.occurredAt)}`;
              return (
                <TouchableOpacity
                  style={[styles.selectionRow, checked && styles.selectionRowChecked]}
                  accessibilityRole="checkbox"
                  accessibilityLabel={`${title}，${amount}，${details}`}
                  accessibilityState={{ checked, disabled: isPending }}
                  disabled={isPending}
                  activeOpacity={0.8}
                  onPress={() => setSelected(previous => {
                    const next = new Set(previous);
                    if (next.has(item.pendingId)) next.delete(item.pendingId);
                    else next.add(item.pendingId);
                    return next;
                  })}
                >
                  <View style={[styles.selectionCheck, checked && styles.selectionCheckChecked]}>
                    {checked && <Check size={14} color={styles._colors.onPrimary} strokeWidth={2.8} />}
                  </View>
                  <View style={styles.selectionInfo}>
                    <Text style={styles.selectionRowTitle} numberOfLines={2}>{title}</Text>
                    <Text style={styles.pendingTime}>{details}</Text>
                  </View>
                  <Text style={styles.selectionAmount}>{amount}</Text>
                </TouchableOpacity>
              );
            }}
          />
        )}
        <View style={styles.softSelectBar}>
          <Text style={styles.softSelectCount} accessibilityLiveRegion="polite">
            已选 <Text style={styles.softSelectCountBold}>{selectedItems.length}</Text> / {items.length}
          </Text>
          <TouchableOpacity
            style={[styles.softDangerBtn, !canIgnore && styles.actionButtonDisabled]}
            disabled={!canIgnore}
            accessibilityRole="button"
            onPress={confirmIgnore}
            activeOpacity={0.82}
          >
            <Text style={styles.softDangerBtnText}>{isPending ? '忽略中…' : '忽略选中'}</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.iconButton} onPress={onClose} disabled={isPending} accessibilityLabel="取消多选" accessibilityRole="button">
          <ChevronLeft size={24} color={styles._colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>选择要忽略的交易</Text>
        <TouchableOpacity style={styles.selectionEntry} onPress={onClose} disabled={isPending} accessibilityRole="button">
          <Text style={styles.selectionEntryText}>取消</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.selectionToolbar}>
        <TouchableOpacity
          style={[styles.selectionEntry, !canSelect && styles.actionButtonDisabled]}
          disabled={!canSelect}
          accessibilityRole="button"
          onPress={() => setSelected(allSelected ? new Set() : new Set(items.map(item => item.pendingId)))}
        >
          <Text style={styles.selectionEntryText}>{allSelected ? '取消全选' : '全选'}</Text>
        </TouchableOpacity>
        <Text style={styles.pendingTime} accessibilityLiveRegion="polite">已选 {selectedItems.length} / {items.length}</Text>
        <TouchableOpacity
          style={[styles.ignoreButton, !canIgnore && styles.actionButtonDisabled]}
          disabled={!canIgnore}
          accessibilityRole="button"
          onPress={confirmIgnore}
        >
          <Text style={styles.ignoreButtonText}>{isPending ? '忽略中…' : '忽略选中'}</Text>
        </TouchableOpacity>
      </View>
      {selectionQuery.isFetching ? (
        <LoadingState colors={styles._colors} />
      ) : selectionQuery.isError ? (
        <QueryErrorState title="待确认交易读取失败" onRetry={() => selectionQuery.refetch()} colors={styles._colors} />
      ) : (
        <FlatList
          style={styles.scrollView}
          contentContainerStyle={styles.content}
          keyExtractor={item => item.pendingId}
          data={items}
          ListEmptyComponent={<EmptyState colors={styles._colors} />}
          renderItem={({ item }) => {
            const checked = selected.has(item.pendingId);
            const title = item.merchant || item.productDescription || formatPlatform(item.platform) || SOURCE_LABELS[item.sourceType] || '待确认交易';
            const amount = item.amountMinor > 0 ? formatAmount(item.amountMinor, item.type) : '金额未知';
            const details = `${TYPE_LABELS[item.type] ?? item.type} · ${formatTime(item.occurredAt)}`;
            return (
              <TouchableOpacity
                style={[styles.selectionRow, checked && styles.selectionRowChecked]}
                accessibilityRole="checkbox"
                accessibilityLabel={`${title}，${amount}，${details}`}
                accessibilityState={{ checked, disabled: isPending }}
                disabled={isPending}
                onPress={() => setSelected(previous => {
                  const next = new Set(previous);
                  if (next.has(item.pendingId)) next.delete(item.pendingId);
                  else next.add(item.pendingId);
                  return next;
                })}
              >
                <View style={[styles.selectionCheck, checked && styles.selectionCheckChecked]}>
                  {checked && <Check size={15} color={styles._colors.onPrimary} />}
                </View>
                <View style={styles.selectionInfo}>
                  <Text style={styles.selectionRowTitle} numberOfLines={2}>{title}</Text>
                  <Text style={styles.pendingTime}>{details}</Text>
                </View>
                <Text style={styles.selectionAmount}>{amount}</Text>
              </TouchableOpacity>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}
