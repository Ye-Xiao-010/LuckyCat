/**
 * AI 解析账单卡片（从 AIChatScreen 拆出）。
 * 支持账户徽标、CategoryIcon 图标渲染、历史账单只读模式。
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Edit2, Trash2 } from 'lucide-react-native';
import type { ThemeColors } from '../../../theme/colors';
import { borderRadius, borderWidth, spacing, shadow } from '../../../theme/spacing';
import { HOGWARTS_FONTS } from '../../../constants/hogwartsAssets';
import { formatSignedCurrency } from '../../../utils/format';
import { useTheme } from '../../../providers';
import CategoryIcon from '../../../components/business/CategoryIcon';
import AccountBadge from '../../../components/business/AccountBadge';
import type { BillItem } from '../types';
import type { Account } from '../../../native';

interface BillCardProps {
  bill: BillItem;
  account?: Account;
  readOnly?: boolean;
  onEdit: (bill: BillItem) => void;
  onDelete: (id: string) => void;
  colors: ThemeColors;
}

export function BillCard({ bill, account, readOnly = false, onEdit, onDelete, colors }: BillCardProps) {
  const { isSoft, isHogwarts, shape } = useTheme();
  const isExpense = bill.type === 'expense';
  const amountColor = isExpense ? colors.expense : colors.income;
  const iconBgColor = isExpense ? colors.expenseLight : colors.incomeLight;

  return (
    <View style={billCardStyles.container} testID={`ai-bill-card-${bill.id}`}>
      <View
        style={[
          billCardStyles.card,
          {
            backgroundColor: colors.surface,
            borderRadius: shape.radius.card,
            borderWidth: isSoft || isHogwarts ? shape.borderWidth.card : borderWidth.thin,
            borderColor: isSoft || isHogwarts ? colors.cardBorder : colors.stroke,
            ...(isSoft || isHogwarts ? shape.elevation.card : shadow.small),
          },
        ]}
      >
        <View style={billCardStyles.metaRow}>
          <Text
            style={[
              billCardStyles.date,
              {
                color: colors.textTertiary,
                fontFamily: isHogwarts ? HOGWARTS_FONTS.numeric : undefined,
              },
            ]}
          >
            {bill.date}
          </Text>
          {account ? (
            <AccountBadge account={account} compact testID={`ai-bill-account-${bill.id}`} />
          ) : null}
        </View>

        <View style={billCardStyles.content}>
          <View
            style={[
              billCardStyles.categoryIcon,
              isSoft ? billCardStyles.categoryIconSoft : billCardStyles.categoryIconDefault,
              { backgroundColor: iconBgColor },
            ]}
          >
            <CategoryIcon
              icon={bill.categoryIcon}
              size={22}
              color={amountColor}
              emojiStyle={billCardStyles.categoryIconText}
            />
          </View>
          <View style={billCardStyles.info}>
            <Text
              style={[
                billCardStyles.categoryName,
                !isHogwarts && billCardStyles.weightBold,
                {
                  color: colors.textPrimary,
                  fontFamily: isHogwarts ? HOGWARTS_FONTS.display : undefined,
                },
              ]}
              numberOfLines={1}
            >
              {bill.categoryName}
            </Text>
            <Text
              style={[
                billCardStyles.description,
                {
                  color: colors.textSecondary,
                  fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
                },
              ]}
              numberOfLines={2}
            >
              {bill.description}
            </Text>
          </View>
          <Text
            style={[
              billCardStyles.amount,
              !isHogwarts && billCardStyles.weightBold,
              {
                color: amountColor,
                fontFamily: isHogwarts ? HOGWARTS_FONTS.numeric : undefined,
              },
            ]}
          >
            {formatSignedCurrency(Number(bill.amount), !isExpense)}
          </Text>
        </View>

        <View
          style={[
            billCardStyles.actions,
            { borderTopColor: colors.divider },
          ]}
        >
          {readOnly ? (
            <Text
              testID={`ai-bill-historical-tag-${bill.id}`}
              style={[
                billCardStyles.historicalHint,
                {
                  color: colors.textTertiary,
                  fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
                },
              ]}
            >
              历史账单建议（仅供查看）
            </Text>
          ) : (
            <>
              <TouchableOpacity
                testID={`ai-bill-edit-${bill.id}`}
                style={[
                  billCardStyles.actionButton,
                  isSoft
                    ? [billCardStyles.actionButtonSoft, { backgroundColor: colors.primaryLight }]
                    : {
                        backgroundColor: colors.surfaceMuted,
                        borderColor: isHogwarts ? colors.cardBorder : colors.stroke,
                      },
                ]}
                onPress={() => onEdit(bill)}
              >
                <Edit2 size={14} color={isSoft ? colors.primaryDark : colors.primary} />
                <Text
                  style={[
                    billCardStyles.actionButtonText,
                    !isHogwarts && billCardStyles.weightSemiBold,
                    {
                      color: isSoft ? colors.primaryDark : colors.primary,
                      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
                    },
                  ]}
                >
                  修改
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID={`ai-bill-delete-${bill.id}`}
                style={[
                  billCardStyles.actionButton,
                  isSoft
                    ? [billCardStyles.actionButtonSoft, { backgroundColor: colors.expenseLight }]
                    : {
                        backgroundColor: colors.expenseLight,
                        borderColor: colors.error,
                      },
                ]}
                onPress={() => onDelete(bill.id)}
              >
                <Trash2 size={14} color={isSoft ? colors.expenseStrong : colors.error} />
                <Text
                  style={[
                    billCardStyles.actionButtonText,
                    !isHogwarts && billCardStyles.weightSemiBold,
                    {
                      color: isSoft ? colors.expenseStrong : colors.error,
                      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
                    },
                  ]}
                >
                  删除
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </View>
  );
}

const billCardStyles = StyleSheet.create({
  container: {
    marginBottom: spacing.md,
  },
  card: {
    borderRadius: borderRadius.large,
    padding: spacing.md,
    borderWidth: 1,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  date: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  categoryIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  categoryIconSoft: {
    borderRadius: 14,
  },
  categoryIconDefault: {
    borderRadius: borderRadius.medium,
  },
  weightBold: {
    fontWeight: '700',
  },
  historicalHint: {
    fontSize: 12,
    paddingVertical: 2,
  },
  weightSemiBold: {
    fontWeight: '600',
  },
  actionButtonSoft: {
    borderWidth: 0,
    borderRadius: 12,
  },
  categoryIconText: {
    fontSize: 22,
  },
  info: {
    flex: 1,
    marginRight: spacing.sm,
  },
  categoryName: {
    fontSize: 16,
    marginBottom: 2,
  },
  description: {
    fontSize: 13,
  },
  amount: {
    fontSize: 18,
    fontVariant: ['tabular-nums'],
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.button,
    borderWidth: 1,
  },
  actionButtonText: {
    fontSize: 13,
  },
});

