/**
 * 待确认中心共享常量与格式化工具（从 ReviewScreen 抽出，保持原样）
 */
import { QUERY_KEYS } from '../../lib/queryClient';
import type { PendingTransaction } from '../../native';

export const EVIDENCE_QUERY_KEY = QUERY_KEYS.recognition.evidence;
/** 与 `PendingEditPanel` 共用同一份缓存，避免每张卡片各发一次桥接调用。 */
export const ACCOUNTS_QUERY_KEY = ['accounts', 'list'] as const;

/**
 * "重试识别"按钮是否可用（单一出处，UI 渲染与点击回调共用）。
 *
 * 判据：只有"结算页 AI 识别失败"的占位候选才可能重试 —— 其 `conflictReason`
 * 固定为 `AI_RECOGNITION_FAILED` 且金额为 0（见 `CheckoutPaymentMatcher`
 * 的 AI 失败占位分支）。其余候选（孤儿待确认、正常证据待确认）要么没有候选，
 * 要么重试也没有可用的结算页上下文。
 *
 * 精简模式停用结算页截图识别链路后，`retryAiRecognition` 的 `USER_RETRY` 通道
 * 拿不到手动补截上下文，必然失败 ⇒ 按钮隐藏而非置灰。
 */
export function isRetryRecognitionAvailable(pending: PendingTransaction): boolean {
  return (
    pending.conflictReason === 'AI_RECOGNITION_FAILED' &&
    pending.amountMinor === 0 &&
    Boolean(pending.candidateId)
  );
}

/** 冲突原因代码到中文说明的映射；未知代码原样展示供排查。 */
const CONFLICT_LABELS: Record<string, string> = {
  PAYMENT_AMOUNT_MISSING: '支付通知缺少金额，无法核对',
  AI_AMOUNT_MISSING: 'AI 识别缺少金额，无法核对',
  AI_AMOUNT_LOWER_THAN_PAYMENT: '实际支付金额高于 AI 识别金额',
  // D-19（2026-09-16）新增方向：AI 金额高于支付金额且超出容差带 max(¥1.00, 5%)。
  AI_AMOUNT_HIGHER_THAN_PAYMENT: 'AI 识别金额高于实际支付金额，请核对是否识别有误',
  ORDER_ID_MISMATCH: 'AI 订单号与支付订单号不一致',
  TIME_WINDOW_MISMATCH: '支付时间与结算页时间差距过大',
  TIME_MISSING: '缺少时间信息，无法自动核对',
  PAYMENT_PACKAGE_UNSUPPORTED: '支付平台暂不支持',
  PAYMENT_EVIDENCE_AMBIGUOUS: '匹配到多条支付证据，需要人工选择',
  PAYMENT_EVIDENCE_MISSING: '缺少支付成功证据',
  ACCOUNT_UNAVAILABLE: '支付账户不存在或已停用，请手动选择账户',
  NO_ACTIVE_SESSION: '未关联结算页，请核对后确认',
  // 批 V-4：改造 A-3 接线后，协调器归属出口也会落孤儿待确认。这三条与上面的
  // 服务层码可能按逗号合并展示（见 translateConflictReason）。
  PAYMENT_RESULT_NO_MATCHING_SESSION: '未找到对应的结算页会话，请核对后确认',
  PAYMENT_PROCESS_SNAPSHOT_MISSING: '未找到结算页快照，无法自动记账，请核对后确认',
  AI_RECOGNITION_FAILED: 'AI 识别失败，金额未知，请重试识别',
  // 阶段五 T2/T3/T4/T6 新增冲突码
  ACCOUNT_UNRESOLVED: '账户无法自动判定，请手动选择账户与目标账户',
  RULE_FORCED_REVIEW: '命中转待确认规则，需人工确认',
  // B3 银行短信渠道：短信命中用户自建 set_account 规则 ⇒ 账户由规则指定、强制人工核对
  //（口径对齐 docs/CURRENT_SYSTEM.md 冲突码表；仅 mms 渠道产生）
  RULE_ACCOUNT_NEEDS_REVIEW: '短信命中账户规则，账户由规则指定，请核对后确认',
  SUSPECTED_DUPLICATE: '疑似重复交易（同金额/时间/账户/商户相近），请核对后再确认',
  DEDUP_CHECK_FAILED: '去重检查异常，请人工核对是否重复',
  FEE_AMOUNT_UNPARSED: '手续费金额解析失败，请补填金额',
  AI_UNVERIFIED_PAYMENT: '支付结果由截图识别推断，未获得支付凭证，请确认是否已实际支付',
  USER_ASSERTED: '手动截图识别，请核对金额与商户后确认',
  USER_ASSERTED_AMOUNT_MISSING: '手动截图未识别到金额，请补填后确认',
  // 自动记账 B3：规则抽到金额但账户推断链（用户 set_account 规则 → 银行名/包名映射
  // → 现金兜底）全程未命中，无法确定账户归属，交用户指定。
  NO_DEFAULT_ACCOUNT: '未能确定扣款账户，请手动选择账户后确认',
  // 证据落库与冲突判定链路的既有码（此前未映射，待确认中心直接显示英文原码）。
  EVIDENCE_AMOUNT_CONFLICT: '支付证据金额与已入账账单不一致，请核对',
  EVIDENCE_PERSIST_FAILED: '支付证据落库失败，请核对后重试',
  ORIGINAL_AMBIGUOUS: '退款匹配到多笔原交易，请选择要冲减的原账单',
  IMPORT_SEMANTIC_UNSAFE: '导入记录语义无法自动判定，请核对后确认',
  // 候选被用户在待确认中心主动忽略（终态标记，正常不应出现在待处理列表）。
  USER_IGNORED: '已被用户忽略',
  // N-1：通知来源的证据已解析成功，但这一版不替用户自动入账（自动入账等 N-2 放开）。
  AUTO_COMMIT_DEFERRED: '支付通知已识别，请核对后确认入账',
};

/** 冲突原因可能为逗号拼接的多个代码，逐个翻译后合并展示。 */
export function translateConflictReason(reason?: string): string {
  if (!reason) return '';
  return reason
    .split(',')
    .map((code) => code.trim().startsWith('AMBIGUOUS_SESSION_IDS')
      ? '同时命中多个结算会话，请选择要入账的记录'
      : CONFLICT_LABELS[code.trim()] ?? code.trim())
    .filter(Boolean)
    .join('；');
}

/** 订单号只展示尾部 6 位，避免整串占满卡片。 */
export function shortenOrderId(orderId: string): string {
  if (orderId.length <= 6) return orderId;
  return `…${orderId.slice(-6)}`;
}

export const EVIDENCE_SOURCE_LABELS: Record<string, string> = {
  notification: '通知',
  accessibility: '结果页',
  sms: '银行短信',
  manual: '手动',
};

export const TYPE_LABELS: Record<string, string> = {
  income: '收入',
  expense: '支出',
  transfer: '转账',
  refund: '退款',
  repayment: '还款',
  fee: '手续费',
  adjustment: '不计收支',
};

export const SOURCE_LABELS: Record<string, string> = {
  ai_vision: 'AI 视觉识别',
  notification: '支付通知',
  accessibility: '无障碍节点',
  sms: '银行短信',
  import: '账单导入',
  manual: '手动记账',
  ai_chat: 'AI 对话',
};

export function formatAmount(amountMinor: number, type: string): string {
  const amount = Math.abs(amountMinor / 100).toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (type === 'income') return `+¥${amount}`;
  if (type === 'refund') return `+¥${amount}`;
  return `-¥${amount}`;
}

export function formatTime(value: string): string {
  if (!value) return '--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('zh-CN', { hour12: false });
}

/**
 * 把原生的校验错误翻成用户能照做的中文。
 *
 * ⚠️ 此前 `alert('确认失败', \`${pending.pendingId}：${message}\`)` 直接把
 * 原生英文异常和**裸 pendingId（UUID）**甩给用户，实际长这样：
 *
 *     确认失败
 *     3f8a1c92-7d4e-4b6a-9e21-0c5f8a2b7d13：Transaction requires an account
 *
 * 用户既看不懂英文，也完全不知道那个 UUID 是什么，更不知道下一步该做什么。
 * 而这条路径是**主功能**（弹窗点"稍后"后的兜底入口）。
 *
 * 覆盖的都是 `PendingConfirmService` / `LedgerRepository` / `BridgeDtoMapper`
 * 里真实会抛出的串。匹配不到就原样返回（不吞信息），但至少去掉 UUID 前缀。
 */
export function describeConfirmError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const rules: Array<[RegExp, string]> = [
    [
      /Transaction requires an account/i,
      '这条待确认没有账户，无法入账。点卡片上的「编辑」选一个账户，或先到「通用配置 → 账户管理」启用账户。',
    ],
    [/Account .* does not exist/i, '这条待确认记录的账户已不存在，请点「编辑」重新选择账户。'],
    [/Account .* is inactive/i, '这条待确认记录的账户已停用，请点「编辑」改选一个启用中的账户。'],
    [
      /Duplicate bill has changed during merge/i,
      '这条账单刚刚被其他入口处理过，请下拉刷新查看最新列表。',
    ],
    [
      /amountMinor must be a positive safe integer minor unit/i,
      '金额无效，请点「编辑」重新填写一个大于 0 的金额。',
    ],
    [/Bill version/i, '这条待确认已被更新，请下拉刷新后重试。'],
    [/INVALID_TYPE|invalid bill type/i, '账单类型无效，请点「编辑」重新选择。'],
    [/INVALID_SOURCE_TYPE/i, '来源类型无效，请下拉刷新后重试。'],
    // NOT_FOUND 原文含内部 UUID（"Pending transaction <uuid> was not found"），
    // 直出零信息量：通常是这条卡已被其他入口（弹窗/另一台设备）处理掉。
    [/was not found/i, '这条待确认已被处理或已不存在，请下拉刷新。'],
    // 服务端对悬空分类的拦截（PendingConfirmService）。编辑面板没有分类选择器，
    // 提示必须指向真实可行的出路，不能让用户去找不存在的控件。
    [
      /分类已被删除/i,
      '这条待确认的分类已被删除：付款确认弹窗中可直接重选分类；在待确认中心可忽略此卡，或到「规则」页为对应平台设置默认分类。',
    ],
  ];
  for (const [pattern, message] of rules) {
    if (pattern.test(raw)) return message;
  }
  // 兜底：非空就透传（可能含具体 ID 信息），空则给通用文案
  const cleaned = raw.trim();
  return cleaned ? cleaned : '操作失败，请稍后重试';
}
