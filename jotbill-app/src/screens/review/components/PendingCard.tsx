/**
 * 单条待确认交易卡片（从 ReviewScreen 抽出，保持原样）
 */
import React, { useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  Bell,
  Check,
  Copy,
  Pencil,
  RefreshCw,
  X,
} from 'lucide-react-native';
import {
  nativeData,
  nativeRecognition,
  type Account,
  type PendingConfirmationInput,
  type PendingTransaction,
} from '../../../native';
import { formatPlatform } from '../../../utils/paymentPlatform';
import AccountIcon from '../../../components/business/AccountIcon';
import { useTheme } from '../../../providers';
import { useStyles } from '../../../hooks';
import { ThemeColors } from '../../../theme/colors';
import { createStyles } from '../ReviewScreen.styles';
import { EvidenceSection, NoSessionEvidenceState } from './EvidenceSection';
import { PendingEditPanel } from './PendingEditPanel';
import {
  ACCOUNTS_QUERY_KEY,
  EVIDENCE_QUERY_KEY,
  formatAmount,
  formatTime,
  isRetryRecognitionAvailable,
  SOURCE_LABELS,
  translateConflictReason,
  TYPE_LABELS,
} from '../reviewUtils';

/** 单行元数据展示，避免内联样式重复。 */
function MetaRow({
  label,
  value,
  colors,
  highlight = false,
  icon,
}: {
  label: string;
  value: string;
  colors: ThemeColors;
  highlight?: boolean;
  /** 可选的图标节点（如账户图标），渲染在值文本之前 */
  icon?: React.ReactNode;
}) {
  const styles = useStyles(createStyles);
  return (
    <View style={styles.metaRow}>
      <Text style={styles.metaLabel}>{label}</Text>
      <View style={styles.metaValueRow}>
        {icon}
        <Text
          style={[
            styles.metaValue,
            highlight && { color: colors.error },
          ]}
          numberOfLines={2}
        >
          {value}
        </Text>
      </View>
    </View>
  );
}

/** 单条待确认交易卡片，展示候选字段并触发确认/忽略/重试/编辑。 */
export interface PendingCardProps {
  pending: PendingTransaction;
  onConfirm: (pending: PendingTransaction) => void;
  onConfirmWithInput: (
    pending: PendingTransaction,
    input: PendingConfirmationInput,
  ) => void;
  onIgnore: (pending: PendingTransaction) => void;
  onRetry: (pending: PendingTransaction) => void;
  isConfirming: boolean;
  isIgnoring: boolean;
  isRetrying: boolean;
  retryBlocked: boolean;
  colors: ThemeColors;
}

export function PendingCard({
  pending,
  onConfirm,
  onConfirmWithInput,
  onIgnore,
  onRetry,
  isConfirming,
  isIgnoring,
  isRetrying,
  retryBlocked,
  colors,
}: PendingCardProps) {
  const [editing, setEditing] = useState(false);
  const styles = useStyles(createStyles);
  const { isSoft } = useTheme();

  /**
   * 账户名解析：把 `pending.accountId` 翻成人看得懂的名字。
   *
   * 与 `PendingEditPanel` 用同一个 query key（`['accounts','list']`），
   * 50 张卡片共享一份缓存 —— 不会因为卡片多而发出 N 次桥接调用。
   * `PendingEditPanel` 内部已经存在同名 key，这里只是复用它的缓存。
   */
  const accountsQuery = useQuery({
    queryKey: ACCOUNTS_QUERY_KEY,
    queryFn: () => nativeData.getAccounts(),
  });
  const accountHit = useMemo(() => {
    if (!pending.accountId) return null;
    const accounts = (accountsQuery.data ?? []) as Account[];
    // 查不到 = 账户被删或停用；与"从未指定"是两种情况，UI 要分开说
    return accounts.find((account: Account) => account.id === pending.accountId) ?? null;
  }, [accountsQuery.data, pending.accountId]);
  // 阶段四 T7：按会话查询支付证据摘要；无会话的纯手动记录不查询
  const evidenceQuery = useQuery({
    queryKey: [...EVIDENCE_QUERY_KEY, pending.sessionId ?? 'none'],
    queryFn: () => nativeRecognition.getPaymentEvidence(pending.sessionId!),
    enabled: Boolean(pending.sessionId),
    staleTime: 30_000,
  });
  const evidences = useMemo(
    () =>
      (evidenceQuery.data ?? []).filter(
        (item) => item.paymentStatus === 'SUCCESS' || item.paymentStatus == null,
      ),
    [evidenceQuery.data],
  );
  const amountLabel = useMemo(
    () => formatAmount(pending.amountMinor, pending.type),
    [pending.amountMinor, pending.type],
  );
  const sourceLabel = useMemo(
    () => SOURCE_LABELS[pending.sourceType] ?? pending.sourceType,
    [pending.sourceType],
  );
  const timeLabel = useMemo(() => formatTime(pending.occurredAt), [pending.occurredAt]);
  const conflictLabel = useMemo(
    () => translateConflictReason(pending.conflictReason),
    [pending.conflictReason],
  );
  const hasConflict = Boolean(pending.conflictReason);
  /**
   * 归并计数（M-补③，2026-11-06 隐私窄化）：native 已从 appliedRules 算好
   * （mergedSourceEventKeys 长度 + overflow 计数）直接下发，原始 JSON
   * （含 sourceEventKey 明细）不再过桥。只展示计数不给字段堆叠 —— 让用户
   * 知道"这是同一个事实被多处看到"，不改变任何确认语义；0 时不渲染。
   */
  const mergedSignalCount = pending.mergedSignalCount;
  // 审查修复配套：AI 失败占位条目金额未知（0），禁止确认入账，只能忽略或重试识别
  const isAiFailedPlaceholder =
    pending.conflictReason === 'AI_RECOGNITION_FAILED' && pending.amountMinor === 0;

  /**
   * "重试识别"是否可用。
   *
   * 该按钮走 `retryAiRecognition` → 无障碍 `USER_RETRY` 通道，而那条通道要求
   * 先在**购物 App 的结算页**建立手动补截上下文（`userRetryCaptureContext`）。
   * 精简模式已停用结算页截图识别链路，上下文不再建立 ⇒ 按钮点了必然失败
   * （`NO_CHECKOUT_CONTEXT` / `SERVICE_NOT_CONNECTED`），是一个功能性死按钮。
   *
   * 判据只用既有 `conflictReason` 字段，不新增桥接方法：
   * 能重试的只可能是"结算页 AI 识别失败"的占位候选，其 conflictReason 前缀固定为
   * `AI_RECOGNITION_FAILED`（见 `CheckoutPaymentMatcher` 的 AI 失败占位分支）；
   * 孤儿待确认（`NO_ACTIVE_SESSION` / `PAYMENT_RESULT_NO_MATCHING_SESSION` 等）
   * 压根没有候选，按钮本就不渲染。
   *
   * 隐藏而非置灰：置灰仍要解释"为什么不能点"，对用户是噪音；精简版下这个按钮
   * 不存在比"存在但点不动"更干净。
   */
  const canRetryRecognition = isRetryRecognitionAvailable(pending);

  if (isSoft) {
    const cardTitle =
      pending.merchant ||
      pending.productDescription ||
      formatPlatform(pending.platform) ||
      sourceLabel;
    const isDuplicateConflict = Boolean(
      pending.conflictReason && /DUP|重复/i.test(pending.conflictReason),
    );
    const isIncomeType = pending.type === 'income' || pending.type === 'refund';

    return (
      <View style={styles.pendingCard}>
        {/* 顶部来源胶囊 + 时间 */}
        <View style={styles.softCardTop}>
          <View style={styles.softSourceChip}>
            <Bell size={12} color={colors.textTertiary} strokeWidth={2.2} />
            <Text style={styles.softSourceChipText} numberOfLines={1}>
              {sourceLabel}
              {pending.platform ? ` · ${formatPlatform(pending.platform)}` : ''}
            </Text>
          </View>
          <Text style={styles.pendingTime}>{timeLabel}</Text>
        </View>

        {/* 主体行：商户/标题 + 类型 + 大号金额 */}
        <View style={styles.softCardMain}>
          <View style={styles.softCardMainLeft}>
            <Text style={styles.softCardTitle} numberOfLines={1}>
              {cardTitle}
            </Text>
            <Text style={styles.softCardSub} numberOfLines={1}>
              {TYPE_LABELS[pending.type] ?? pending.type}
              {pending.productDescription && pending.productDescription !== cardTitle
                ? ` · ${pending.productDescription}`
                : ''}
            </Text>
          </View>
          <Text
            style={[
              styles.softCardAmount,
              isIncomeType ? { color: colors.income } : { color: colors.expense },
            ]}
          >
            {isAiFailedPlaceholder ? '金额未知' : amountLabel}
          </Text>
        </View>

        {/* 冲突 / 缺账户原因提示卡 */}
        {hasConflict ? (
          <View
            style={[
              styles.softReasonBox,
              isDuplicateConflict ? styles.softReasonInfo : styles.softReasonWarn,
            ]}
          >
            {isDuplicateConflict ? (
              <Copy size={14} color={colors.primary} strokeWidth={2.2} style={{ marginTop: 2 }} />
            ) : (
              <AlertCircle size={14} color={colors.warning} strokeWidth={2.2} style={{ marginTop: 2 }} />
            )}
            <Text style={styles.softReasonText}>{conflictLabel}</Text>
          </View>
        ) : null}

        {/* 账户与关键元信息 */}
        <View style={styles.softMetaGrid}>
          <View style={styles.softMetaCell}>
            <Text style={styles.softMetaLabel}>付款账户</Text>
            {accountHit ? (
              <View style={styles.softAccountRow}>
                <AccountIcon
                  icon={accountHit.icon}
                  name={accountHit.name}
                  subtype={accountHit.subtype}
                  size={16}
                />
                <Text style={styles.softMetaVal} numberOfLines={1}>
                  {accountHit.name}
                </Text>
              </View>
            ) : (
              <View style={styles.softAccountRow}>
                <AlertCircle size={13} color={colors.warning} strokeWidth={2.3} />
                <Text style={styles.softMetaValWarn} numberOfLines={1}>
                  {pending.accountId ? '已停用或已删除' : '未选择 · 请先编辑'}
                </Text>
              </View>
            )}
          </View>
          <View style={styles.softMetaCell}>
            <Text style={styles.softMetaLabel}>类型</Text>
            <Text style={styles.softMetaVal} numberOfLines={1}>
              {TYPE_LABELS[pending.type] ?? pending.type}
              {mergedSignalCount > 0 ? ` · 归并${mergedSignalCount}条` : ''}
            </Text>
          </View>
        </View>

        {pending.orderId ? (
          <Text style={styles.softOrderText} numberOfLines={1}>
            订单号：{pending.orderId}
          </Text>
        ) : null}

        {pending.sessionId ? (
          <EvidenceSection
            evidences={evidences}
            loading={evidenceQuery.isLoading}
            error={evidenceQuery.isError}
            onRetry={() => evidenceQuery.refetch()}
            colors={colors}
          />
        ) : null}

        {editing ? (
          <PendingEditPanel
            pending={pending}
            submitting={isConfirming}
            onCancel={() => setEditing(false)}
            onSubmit={(input) => onConfirmWithInput(pending, input)}
          />
        ) : null}

        {/* 柔光底部操作栏：左 忽略，右 编辑 + 确认入账 */}
        <View style={styles.softActionRow}>
          <TouchableOpacity
            style={[styles.softGhostBtn, isIgnoring && styles.actionButtonDisabled]}
            onPress={() => onIgnore(pending)}
            disabled={isIgnoring || isConfirming}
            activeOpacity={0.75}
          >
            <Text style={styles.softGhostBtnText}>
              {isIgnoring ? '忽略中…' : '忽略'}
            </Text>
          </TouchableOpacity>
          <View style={{ flex: 1 }} />
          {pending.candidateId && canRetryRecognition ? (
            <TouchableOpacity
              style={[
                styles.softTintBtn,
                (isRetrying || retryBlocked) && styles.actionButtonDisabled,
              ]}
              onPress={() => onRetry(pending)}
              disabled={isRetrying || isConfirming || isIgnoring || retryBlocked}
              activeOpacity={0.78}
            >
              <RefreshCw size={14} color={colors.primaryDark} strokeWidth={2.2} />
              <Text style={styles.softTintBtnText}>
                {isRetrying ? '重试中…' : retryBlocked ? '已提交' : '重试'}
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[styles.softTintBtn, editing && styles.actionButtonDisabled]}
            onPress={() => setEditing(current => !current)}
            disabled={isConfirming || isIgnoring}
            activeOpacity={0.78}
          >
            <Pencil size={14} color={colors.primaryDark} strokeWidth={2.2} />
            <Text style={styles.softTintBtnText}>{editing ? '收起' : '编辑'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.softPrimaryBtn,
              (isConfirming || isAiFailedPlaceholder) && styles.actionButtonDisabled,
            ]}
            onPress={() => onConfirm(pending)}
            disabled={isConfirming || isIgnoring || isAiFailedPlaceholder}
            activeOpacity={0.82}
          >
            <Check size={15} color={colors.onPrimary} strokeWidth={2.5} />
            <Text style={styles.softPrimaryBtnText}>
              {isAiFailedPlaceholder ? '识别失败' : isConfirming ? '确认中…' : '确认入账'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.pendingCard}>
      <View style={styles.pendingHeader}>
        <View style={styles.pendingAmountRow}>
          <Text style={styles.pendingAmount}>
            {isAiFailedPlaceholder ? '金额未知' : amountLabel}
          </Text>
          <View
            style={[
              styles.typeBadge,
              {
                backgroundColor:
                  pending.type === 'income' ? colors.primaryLight : colors.warning,
              },
            ]}
          >
            <Text style={styles.typeBadgeText}>
              {TYPE_LABELS[pending.type] ?? pending.type}
            </Text>
          </View>
        </View>
        <Text style={styles.pendingTime}>{timeLabel}</Text>
      </View>

      <View style={styles.pendingMeta}>
        <MetaRow label="来源" value={sourceLabel} colors={colors} />
        {/* ⚠️ 必须显示会记到哪个账户。
            确认入账会立刻扣/加该账户余额，而此前卡片**只字不提账户**，
            用户点"确认入账"时并不知道钱从哪出、余额会变多少。
            `pending.accountId` 为空时更要点明：这条现在直接确认会失败
            （LedgerRepository.validateBillAccounts 硬性要求 accountId），
            必须先点「编辑」选账户 —— 让用户在点之前就知道，而不是点完吃一个
            "Transaction requires an account"。 */}
        {accountHit ? (
          <MetaRow
            label="账户"
            value={accountHit.name}
            colors={colors}
            icon={
              <AccountIcon
                icon={accountHit.icon}
                name={accountHit.name}
                subtype={accountHit.subtype}
                size={16}
              />
            }
          />
        ) : pending.accountId ? (
          <MetaRow label="账户" value="已停用或已删除" colors={colors} highlight />
        ) : (
          <MetaRow
            label="账户"
            value="未指定 · 需点「编辑」选择后才能入账"
            colors={colors}
            highlight
          />
        )}
        {pending.platform ? (
          <MetaRow
            label="平台"
            value={formatPlatform(pending.platform)}
            colors={colors}
          />
        ) : null}
        {pending.merchant ? (
          <MetaRow label="商户" value={pending.merchant} colors={colors} />
        ) : null}
        {pending.productDescription ? (
          <MetaRow
            label="商品"
            value={pending.productDescription}
            colors={colors}
          />
        ) : null}
        {pending.orderId ? (
          <MetaRow label="订单号" value={pending.orderId} colors={colors} />
        ) : null}
        {hasConflict ? (
          <MetaRow
            label="冲突"
            value={conflictLabel}
            colors={colors}
            highlight
          />
        ) : null}
        {mergedSignalCount > 0 ? (
          <MetaRow
            label="归并"
            value={`已归并 ${mergedSignalCount} 条信号（同一事实的多处观测）`}
            colors={colors}
          />
        ) : null}
      </View>

      {pending.sessionId ? (
        <EvidenceSection
          evidences={evidences}
          loading={evidenceQuery.isLoading}
          error={evidenceQuery.isError}
          onRetry={() => evidenceQuery.refetch()}
          colors={colors}
        />
      ) : (
        <NoSessionEvidenceState />
      )}

      {editing ? (
        <PendingEditPanel
          pending={pending}
          submitting={isConfirming}
          onCancel={() => setEditing(false)}
          onSubmit={(input) => onConfirmWithInput(pending, input)}
        />
      ) : null}

      <View style={styles.actionRow}>
        <TouchableOpacity
          style={[styles.retryButton, editing && styles.actionButtonDisabled]}
          onPress={() => setEditing(current => !current)}
          disabled={isConfirming || isIgnoring}
          activeOpacity={0.85}
        >
          <Pencil size={16} color={colors.textPrimary} />
          <Text style={styles.retryButtonText}>
            {editing ? '收起编辑' : '编辑'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.confirmButton,
            (isConfirming || isAiFailedPlaceholder) && styles.actionButtonDisabled,
          ]}
          onPress={() => onConfirm(pending)}
          disabled={isConfirming || isIgnoring || isAiFailedPlaceholder}
          activeOpacity={0.85}
        >
          <Check size={16} color={colors.onPrimary} />
          <Text style={styles.confirmButtonText}>
            {isAiFailedPlaceholder
              ? '识别失败，请重试'
              : isConfirming
                ? '确认中…'
                : '确认入账'}
          </Text>
        </TouchableOpacity>
        {pending.candidateId && canRetryRecognition ? (
          <TouchableOpacity
            style={[
              styles.retryButton,
              (isRetrying || retryBlocked) && styles.actionButtonDisabled,
            ]}
            onPress={() => onRetry(pending)}
            disabled={isRetrying || isConfirming || isIgnoring || retryBlocked}
            activeOpacity={0.85}
          >
            <RefreshCw size={16} color={colors.textPrimary} />
            <Text style={styles.retryButtonText}>
              {isRetrying ? '重试中…' : retryBlocked ? '重试已提交' : '重试识别'}
            </Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={[
            styles.ignoreButton,
            isIgnoring && styles.actionButtonDisabled,
          ]}
          onPress={() => onIgnore(pending)}
          disabled={isIgnoring || isConfirming}
          activeOpacity={0.85}
        >
          <X size={16} color={colors.textSecondary} />
          <Text style={styles.ignoreButtonText}>
            {isIgnoring ? '忽略中…' : '忽略'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
