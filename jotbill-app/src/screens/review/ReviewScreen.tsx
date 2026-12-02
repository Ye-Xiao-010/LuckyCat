/**
 * 待确认中心 - Neo-Brutalism 风格
 * 展示 AI 识别产出的待确认交易，支持确认入账、忽略和重试识别
 */
import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ListChecks } from 'lucide-react-native';
import {
  nativeData,
  nativeRecognition,
  type PendingConfirmationInput,
  type PendingTransaction,
} from '../../native';
import { invalidateCache } from '../../lib/queryClient';
import { formatCurrency } from '../../utils/format';
import { useAlert, useTheme } from '../../providers';
import {
  useStyles,
  useRefreshControlProps,
  usePendingTransactions,
  useRecognitionStatus,
} from '../../hooks';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createStyles } from './ReviewScreen.styles';
import { PendingBatchSelection } from './components/PendingBatchSelection';
import { RecognitionStatusCard } from './components/RecognitionStatusCard';
import { PendingCard } from './components/PendingCard';
import {
  EmptyState,
  LoadingState,
  QueryErrorState,
} from './components/ReviewEmptyState';
import {
  describeConfirmError,
  EVIDENCE_QUERY_KEY,
  isRetryRecognitionAvailable,
} from './reviewUtils';

/** 待确认中心屏幕组件，对应阶段三任务9前端桥接。 */
export default function ReviewScreen() {
  const navigation = useNavigation();
  const queryClient = useQueryClient();
  const styles = useStyles(createStyles);
  const refreshControlProps = useRefreshControlProps();
  const { alert, confirm } = useAlert();
  const { playMagicSound } = useTheme();
  const [selecting, setSelecting] = useState(false);
  const closeSelection = useCallback(() => setSelecting(false), []);
  const [retrySubmittedVersions, setRetrySubmittedVersions] = useState<
    Record<string, number>
  >({});

  const pendingQuery = usePendingTransactions(!selecting);
  const statusQuery = useRecognitionStatus(!selecting);

  const invalidateAll = useCallback(() => {
    invalidateCache.recognition();
    invalidateCache.bills();
  }, []);

  const confirmMutation = useMutation({
    mutationFn: ({
      pending,
      input,
    }: {
      pending: PendingTransaction;
      input: PendingConfirmationInput;
    }) => nativeData.confirmPendingTransaction(pending.pendingId, input, pending.version),
    onSuccess: (bill) => {
      invalidateAll();
      playMagicSound('coin_clink');
      // P1-5（2026-10-24 场景审查）：合并路径（同来源同订单号已有账单）会丢弃
      // 用户本次的修改，原生在响应里带 mergedIntoExistingBill 标志 —— 必须如实
      // 提示，不能让用户以为"按我改的记上了"。
      const merged = (bill as { mergedIntoExistingBill?: boolean }).mergedIntoExistingBill;
      if (merged) {
        alert(
          '已并入既有账单',
          `该笔支付此前已记过账（${formatCurrency((bill.amountMinor ?? 0) / 100)}），本次修改未生效。如需调整，请到账单列表修改那条账单。`,
        );
      }
    },
    onError: (error, variables) => {
      // M4：疑似重复卡首次确认被原生拦下（DUPLICATE_CONFIRM_REQUIRED）——
      // 这里弹二次确认，用户明确后带 confirmedDuplicate=true 重试放行；
      // 不做硬阻断（用户知道自己在做什么时必须能过）。
      const rawMessage = error instanceof Error ? error.message : String(error);
      if (rawMessage.includes('DUPLICATE_CONFIRM_REQUIRED')) {
        confirm(
          '疑似重复',
          '该笔交易与既有账单（同金额/时间/账户/商户）相近，确定仍要入账吗？',
          () => {
            confirmMutation.mutate({
              pending: variables.pending,
              input: { ...variables.input, confirmedDuplicate: true },
            });
          },
        );
        return;
      }
      // 不再回显裸 pendingId：那是内部 UUID，对用户零信息量，
      // 反而把真正的原因挤到后面。改为可照做的中文指引。
      alert('确认失败', describeConfirmError(error));
      // 版本冲突等情况下列表中的 version 已过期:重新拉取,避免用户在旧版本上反复提交
      invalidateAll();
    },
  });

  const ignoreMutation = useMutation({
    mutationFn: ({ pending }: { pending: PendingTransaction }) =>
      nativeData.ignorePendingTransaction(pending.pendingId, pending.version),
    onSuccess: () => {
      invalidateAll();
    },
    onError: (error) => {
      alert('忽略失败', describeConfirmError(error));
    },
  });

  const retryMutation = useMutation({
    mutationFn: ({ candidateId }: { candidateId: string }) =>
      nativeRecognition.retryAiRecognition(candidateId),
    onSuccess: () => {
      invalidateAll();
      setRetrySubmittedVersions({});
      alert('重试已触发', 'AI 识别已重新触发，结果会更新到待确认列表。');
    },
    onError: (error, { candidateId }) => {
      setRetrySubmittedVersions((current) => {
        if (!(candidateId in current)) return current;
        const next = { ...current };
        delete next[candidateId];
        return next;
      });
      const message =
        error instanceof Error ? error.message : '重试识别失败，请稍后重试';
      alert('重试失败', message);
    },
  });

  const refresh = useCallback(async () => {
    await Promise.all([
      pendingQuery.refetch(),
      statusQuery.refetch(),
      queryClient.refetchQueries({
        queryKey: EVIDENCE_QUERY_KEY,
        type: 'active',
      }),
    ]);
  }, [pendingQuery, queryClient, statusQuery]);

  // 焦点期间自动刷新，方便从无障碍服务返回时立即看到最新候选。
  useFocusEffect(
    useCallback(() => {
      invalidateAll();
    }, [invalidateAll]),
  );

  const status = statusQuery.data;
  const pendingItems = pendingQuery.pendingTransactions;
  const pendingTotal = pendingQuery.total;

  const handleConfirm = useCallback(
    (pending: PendingTransaction) => {
      // 转账卡缺源/目标账户时快捷确认必然失败（LedgerRepository.validateBillAccounts），
      // 与其让用户点了再看报错，不如直接引导到编辑面板（2026-10-24 场景审查）。
      if (pending.type === 'transfer') {
        alert('转账需选择账户', '请点「编辑」选择付款账户与转入账户后再确认。');
        return;
      }
      confirmMutation.mutate({ pending, input: {} });
    },
    [alert, confirmMutation],
  );

  /** 编辑后确认：类型/金额/账户/目标账户/原交易经 input 通道提交，不改方法签名。 */
  const handleConfirmWithInput = useCallback(
    (pending: PendingTransaction, input: PendingConfirmationInput) => {
      confirmMutation.mutate({ pending, input });
    },
    [confirmMutation],
  );

  const handleIgnore = useCallback(
    (pending: PendingTransaction) => {
      ignoreMutation.mutate({ pending });
    },
    [ignoreMutation],
  );

  const handleRetry = useCallback(
    (pending: PendingTransaction) => {
      if (!pending.candidateId) {
        alert('无法重试', '该待确认交易没有关联的候选，不能重试识别。');
        return;
      }
      // 精简模式：结算页截图识别链路停用后，重试通道必然失败（见 PendingCard 的
      // canRetryRecognition 注释）。按钮已隐藏，这里是纵深防御 —— 避免将来有别处
      // 复用本回调时又暴露出一个点不动的入口。
      if (!isRetryRecognitionAvailable(pending)) {
        alert(
          '无法重试',
          '结算页截图识别已停用，无法重新识别。请直接修改金额或分类后确认入账。',
        );
        return;
      }
      if (retrySubmittedVersions[pending.candidateId] === pending.version) {
        return;
      }
      setRetrySubmittedVersions((current) => ({
        ...current,
        [pending.candidateId as string]: pending.version,
      }));
      retryMutation.mutate({ candidateId: pending.candidateId });
    },
    [alert, retryMutation, retrySubmittedVersions],
  );

  if (selecting) {
    return <PendingBatchSelection onClose={closeSelection} onIgnored={invalidateAll} />;
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.iconButton}
        >
          <ChevronLeft size={24} color={styles._colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>待确认中心</Text>
        <TouchableOpacity
          style={[styles.selectionEntry, !pendingItems.length && styles.actionButtonDisabled]}
          onPress={() => setSelecting(true)}
          accessibilityRole="button"
          accessibilityLabel="多选待确认交易"
          disabled={!pendingItems.length || pendingQuery.isError || ignoreMutation.isPending || confirmMutation.isPending}
        >
          <ListChecks size={16} color={styles._colors.primary} />
          <Text style={styles.selectionEntryText}>多选</Text>
        </TouchableOpacity>
      </View>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            {...refreshControlProps}
            refreshing={pendingQuery.isFetching || statusQuery.isFetching}
            onRefresh={refresh}
          />
        }
      >
        {statusQuery.isError ? (
          <QueryErrorState
            title="识别状态读取失败"
            onRetry={() => statusQuery.refetch()}
            colors={styles._colors}
          />
        ) : (
          <RecognitionStatusCard status={status} colors={styles._colors} />
        )}
        {pendingQuery.isError ? (
          <QueryErrorState
            title="待确认交易读取失败"
            onRetry={() => pendingQuery.refetch()}
            colors={styles._colors}
          />
        ) : pendingQuery.isLoading ? (
          <LoadingState colors={styles._colors} />
        ) : pendingItems.length === 0 ? (
          <EmptyState colors={styles._colors} />
        ) : (
          <View style={styles.list}>
            {pendingItems.map((pending) => (
              <PendingCard
                key={pending.pendingId}
                pending={pending}
                onConfirm={handleConfirm}
                onConfirmWithInput={handleConfirmWithInput}
                onIgnore={handleIgnore}
                onRetry={handleRetry}
                isConfirming={
                  confirmMutation.isPending &&
                  confirmMutation.variables?.pending.pendingId === pending.pendingId
                }
                isIgnoring={
                  ignoreMutation.isPending &&
                  ignoreMutation.variables?.pending.pendingId === pending.pendingId
                }
                isRetrying={
                  retryMutation.isPending &&
                  retryMutation.variables?.candidateId === pending.candidateId
                }
                retryBlocked={
                  Boolean(
                    pending.candidateId &&
                      retrySubmittedVersions[pending.candidateId] === pending.version,
                  )
                }
                colors={styles._colors}
              />
            ))}
            {/* 分页截断提示:接口一次最多取 50 条,超出部分此前被静默丢弃 */}
            {pendingTotal > pendingItems.length && (
              <Text style={styles.truncatedHint}>
                仅显示前 {pendingItems.length} 条，共 {pendingTotal} 条待确认；
                处理当前条目后其余会陆续显示。
              </Text>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
