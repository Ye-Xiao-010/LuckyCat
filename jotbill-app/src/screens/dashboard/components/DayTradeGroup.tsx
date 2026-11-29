/**
 * 首页「近期交易」单个日组（从 DashboardScreen 拆出）。
 * 含日期标头、当日小计、交易行与账户微标，渲染与测试断言保持 100% 等价。
 */
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Zap } from 'lucide-react-native';
import type { ThemeColors } from '../../../theme/colors';
import AccountBadge from '../../../components/business/AccountBadge';
import CategoryIcon from '../../../components/business/CategoryIcon';
import {
  formatAccountBadgeParts,
  shouldHideRedundantPlatform,
} from '../../../constants/accountStyles';
import { getCategoryIcon, getCategoryColor } from '../../../constants/app';
import { formatCurrency, formatSignedCurrency, formatTime } from '../../../utils/format';
import { formatPlatform } from '../../../utils/paymentPlatform';
import type { BillDayGroup } from '../../../utils/billGroups';
import type { Account, Bill, Category } from '../../../native';

const WEEKDAY_LABELS = [
  '周日',
  '周一',
  '周二',
  '周三',
  '周四',
  '周五',
  '周六',
] as const;

interface DayLabel {
  badge: string;
  dateText: string;
  isToday: boolean;
  isYesterday: boolean;
}

function startOfLocalDayTimestamp(date: Date): number {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
  ).getTime();
}

/** 今天 / 昨天 / 周几；跨年时补出年份，避免旧账被误读成今年 */
function getDayLabel(date: Date | null): DayLabel {
  if (!date) {
    return {
      badge: '—',
      dateText: '日期未知',
      isToday: false,
      isYesterday: false,
    };
  }

  const now = new Date();
  const dayDiff = Math.round(
    (startOfLocalDayTimestamp(now) - startOfLocalDayTimestamp(date)) / 86400000,
  );
  const dateText =
    date.getFullYear() === now.getFullYear()
      ? `${date.getMonth() + 1}月${date.getDate()}日`
      : `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;

  if (dayDiff === 0) {
    return { badge: '今天', dateText, isToday: true, isYesterday: false };
  }
  if (dayDiff === 1) {
    return { badge: '昨天', dateText, isToday: false, isYesterday: true };
  }
  return {
    badge: WEEKDAY_LABELS[date.getDay()],
    dateText,
    isToday: false,
    isYesterday: false,
  };
}

/** 单个日组：日期标头（含当日收支小计）+ 当天交易卡片 */
export function DayTradeGroup({
  group,
  categoryById,
  accountById,
  styles,
  isSoft,
  isDark,
  colors,
  isHogwarts,
  onPressBill,
}: {
  group: BillDayGroup;
  categoryById: Map<string, Category>;
  accountById: Map<string, Account>;
  styles: any;
  isSoft: boolean;
  isDark: boolean;
  colors: ThemeColors;
  isHogwarts: boolean;
  onPressBill: (bill: Bill) => void;
}) {
  const label = getDayLabel(group.date);
  const summaryLabel = [
    group.date
      ? label.isToday
        ? '今天'
        : label.isYesterday
          ? '昨天'
          : label.badge
      : '日期未知',
    group.date ? label.dateText : '',
    group.expenseMinor > 0
      ? `支出 ${formatCurrency(group.expenseMinor / 100)}`
      : '',
    group.incomeMinor > 0
      ? `收入 ${formatCurrency(group.incomeMinor / 100)}`
      : '',
  ]
    .filter(Boolean)
    .join('，');

  return (
    <View style={styles.dayGroup}>
      <View
        style={styles.dayHeader}
        accessible
        accessibilityRole="header"
        accessibilityLabel={summaryLabel}
      >
        <View style={styles.dayHeaderLeft}>
          <View
            style={[
              styles.dayBadge,
              label.isToday && styles.dayBadgeToday,
              label.isYesterday && styles.dayBadgeYesterday,
            ]}
          >
            <Text
              style={[
                styles.dayBadgeText,
                isSoft && label.isToday && styles.dayBadgeTodayText,
              ]}
            >
              {label.badge}
            </Text>
          </View>
          <Text style={styles.dayDate} numberOfLines={1}>
            {label.dateText}
          </Text>
        </View>
        <View style={styles.dayTotals}>
          {group.expenseMinor > 0 ? (
            <Text style={styles.dayExpenseTotal} numberOfLines={1}>
              支 {formatCurrency(group.expenseMinor / 100)}
            </Text>
          ) : null}
          {group.incomeMinor > 0 ? (
            <Text style={styles.dayIncomeTotal} numberOfLines={1}>
              收 {formatCurrency(group.incomeMinor / 100)}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.dayCard}>
        {group.bills.map((bill, index) => {
          const category = bill.categoryId
            ? categoryById.get(bill.categoryId)
            : undefined;
          const account = bill.accountId
            ? accountById.get(bill.accountId)
            : undefined;
          const categoryName =
            category?.name ||
            bill.merchant ||
            bill.productDescription ||
            formatPlatform(bill.platform) ||
            '未分类';
          const categoryIcon =
            category?.icon || getCategoryIcon(category?.name);
          const isIncome =
            bill.type === 'income' || bill.type === 'refund';
          const isExpense =
            bill.type === 'expense' || bill.type === 'fee';
          const isNeutral = !isIncome && !isExpense;
          // 转账/还款/调整不参与收支，金额不带正负号，避免渲染成红色 -¥ 支出
          const amountLabel = isNeutral
            ? formatCurrency(Math.abs(bill.amountMinor) / 100)
            : formatSignedCurrency(bill.amountMinor / 100, isIncome);
          const description =
            bill.description ||
            bill.merchant ||
            bill.productDescription ||
            categoryName;
          // 时间已在日组内，元信息只保留「时间 · 平台」；
          // 若右侧账户徽标已明确表示微信/支付宝账户，则隐藏左侧重复平台文案；
          // 平台缺失且分类与标题不同时补分类，避免出现「正餐 / 03:23 · 正餐」这类重复。
          const time = formatTime(bill.occurredAt);
          const timeLabel = time && time !== '00:00' ? time : '';
          const rawPlatformLabel = formatPlatform(bill.platform);
          const platformLabel = shouldHideRedundantPlatform(rawPlatformLabel, account)
            ? ''
            : rawPlatformLabel;
          const metaParts = [timeLabel, platformLabel];
          if (!platformLabel && categoryName !== description) {
            metaParts.push(categoryName);
          }
          const meta = metaParts.filter(Boolean).join(' · ');

          const isAuto = bill.sourceType !== 'manual';
          const rawCategoryColor = category?.color || getCategoryColor(category?.name, '#64748B');
          const softTileBg =
            /^#[0-9a-fA-F]{6}$/.test(rawCategoryColor)
              ? `${rawCategoryColor}${isDark ? '33' : '22'}`
              : colors.surfaceMuted;
          const accountLabel = account
            ? formatAccountBadgeParts(account).fullLabel
            : '';

          return (
            <TouchableOpacity
              key={bill.id}
              style={[
                styles.transactionItem,
                index > 0 && styles.transactionItemBorder,
              ]}
              onPress={() => onPressBill(bill)}
              activeOpacity={0.72}
              accessibilityLabel={[
                description,
                accountLabel,
                amountLabel,
              ]
                .filter(Boolean)
                .join(' ')}
              accessibilityRole="button"
            >
              <View style={styles.transactionLeft}>
                <View
                  style={[
                    styles.transactionIcon,
                    {
                      backgroundColor: isSoft
                        ? softTileBg
                        : isHogwarts
                          ? colors.primaryLight
                          : getCategoryColor(category?.name),
                    },
                  ]}
                >
                  <CategoryIcon
                    icon={categoryIcon}
                    size={21}
                    color={isHogwarts ? colors.primary : undefined}
                    emojiStyle={styles.transactionIconText}
                  />
                </View>
                <View style={styles.transactionInfo}>
                  <Text style={styles.transactionTitle} numberOfLines={1}>
                    {description}
                  </Text>
                  {(meta || (isSoft && isAuto)) ? (
                    <View style={styles.transactionMetaRow}>
                      {meta ? (
                        <Text style={styles.transactionMeta} numberOfLines={1}>
                          {meta}
                        </Text>
                      ) : null}
                      {isSoft && isAuto ? (
                        <View style={styles.autoTag}>
                          <Zap size={10} color={colors.primary} strokeWidth={2.4} />
                          <Text style={styles.autoTagText}>自动</Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </View>
              <View style={styles.transactionRight}>
                <Text
                  style={[
                    styles.transactionAmount,
                    isIncome
                      ? styles.incomeAmount
                      : isExpense
                        ? styles.expenseAmount
                        : styles.neutralAmount,
                  ]}
                  numberOfLines={1}
                >
                  {amountLabel}
                </Text>
                {account ? <AccountBadge account={account} /> : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}
