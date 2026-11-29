/**
 * AI 解析账单卡片（从 AIChatScreen 拆出）。
 * 渲染、样式与交互保持 100% 等价。
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Edit2, Trash2 } from 'lucide-react-native';
import type { ThemeColors } from '../../../theme/colors';
import { borderRadius, spacing, shadow } from '../../../theme/spacing';
import { useTheme } from '../../../providers';
import { formatSignedCurrency } from '../../../utils/format';
import type { BillItem } from '../types';

// 账单卡片组件
interface BillCardProps {
  bill: BillItem;
  onEdit: (bill: BillItem) => void;
  onDelete: (id: string) => void;
  colors: ThemeColors;
}

export function BillCard({ bill, onEdit, onDelete, colors }: BillCardProps) {
  const { isSoft, shape } = useTheme();
  const isExpense = bill.type === 'expense';

  if (isSoft) {
    return (
      <View style={billCardStyles.container}>
        <View
          style={[
            billCardStyles.card,
            {
              backgroundColor: colors.surface,
              borderRadius: shape.radius.card,
              borderWidth: shape.borderWidth.card,
              borderColor: colors.cardBorder,
              ...shape.elevation.card,
            },
          ]}
        >
          <Text style={[billCardStyles.date, { color: colors.textTertiary }]}>{bill.date}</Text>
          <View style={billCardStyles.content}>
            <View
              style={[
                billCardStyles.categoryIcon,
                {
                  borderRadius: 14,
                  backgroundColor: isExpense ? colors.expenseLight : colors.incomeLight,
                },
              ]}
            >
              <Text style={billCardStyles.categoryIconText}>
                {bill.categoryIcon || (isExpense ? '💰' : '💵')}
              </Text>
            </View>
            <View style={billCardStyles.info}>
              <Text style={[billCardStyles.categoryName, { color: colors.textPrimary }]}>{bill.categoryName}</Text>
              <Text style={[billCardStyles.description, { color: colors.textTertiary }]}>{bill.description}</Text>
            </View>
            <Text
              style={[
                billCardStyles.amount,
                {
                  color: isExpense ? colors.expense : colors.income,
                  fontVariant: ['tabular-nums'],
                },
              ]}
            >
              {formatSignedCurrency(Number(bill.amount), !isExpense)}
            </Text>
          </View>
          <View style={[billCardStyles.actions, { marginTop: 12, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider }]}>
            <TouchableOpacity
              style={[billCardStyles.actionButton, { backgroundColor: colors.primaryLight, borderWidth: 0, borderRadius: 12 }]}
              onPress={() => onEdit(bill)}
            >
              <Edit2 size={14} color={colors.primaryDark} />
              <Text style={[billCardStyles.actionButtonText, { color: colors.primaryDark }]}>修改</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[billCardStyles.actionButton, { backgroundColor: colors.expenseLight, borderWidth: 0, borderRadius: 12 }]}
              onPress={() => onDelete(bill.id)}
            >
              <Trash2 size={14} color={colors.expenseStrong} />
              <Text style={[billCardStyles.actionButtonText, { color: colors.expenseStrong }]}>
                删除
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={billCardStyles.container}>
      <View
        style={[
          billCardStyles.card,
          { backgroundColor: isExpense ? '#FFF3E0' : '#E8F5E9' },
          { borderColor: isExpense ? '#FFCC80' : '#C8E6C9' },
        ]}
      >
        {/* 日期 */}
        <Text style={billCardStyles.date}>{bill.date}</Text>

        {/* 账单内容 */}
        <View style={billCardStyles.content}>
          <View
            style={[
              billCardStyles.categoryIcon,
              { backgroundColor: isExpense ? '#FFCC80' : '#C8E6C9' },
            ]}
          >
            <Text style={billCardStyles.categoryIconText}>
              {bill.categoryIcon || (isExpense ? '💰' : '💵')}
            </Text>
          </View>
          <View style={billCardStyles.info}>
            <Text style={billCardStyles.categoryName}>{bill.categoryName}</Text>
            <Text style={billCardStyles.description}>{bill.description}</Text>
          </View>
          <Text
            style={[
              billCardStyles.amount,
              isExpense ? billCardStyles.expenseAmount : billCardStyles.incomeAmount,
            ]}
          >
            {formatSignedCurrency(Number(bill.amount), !isExpense)}
          </Text>
        </View>
      </View>

      {/* 操作按钮 */}
      <View style={billCardStyles.actions}>
        <TouchableOpacity
          style={[billCardStyles.actionButton, { borderColor: colors.primary }]}
          onPress={() => onEdit(bill)}
        >
          <Edit2 size={14} color={colors.primary} />
          <Text style={[billCardStyles.actionButtonText, { color: colors.primary }]}>修改</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[billCardStyles.actionButton, billCardStyles.deleteButton]}
          onPress={() => onDelete(bill.id)}
        >
          <Trash2 size={14} color="#FF3B30" />
          <Text style={[billCardStyles.actionButtonText, billCardStyles.deleteButtonText]}>
            删除
          </Text>
        </TouchableOpacity>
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
    ...shadow.medium,
  },
  date: {
    fontSize: 12,
    color: '#666666',
    marginBottom: spacing.sm,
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
  categoryIconText: {
    fontSize: 22,
  },
  info: {
    flex: 1,
  },
  categoryName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1A1A1A',
    marginBottom: 2,
  },
  description: {
    fontSize: 13,
    color: '#666666',
  },
  amount: {
    fontSize: 18,
    fontWeight: '600',
  },
  expenseAmount: {
    color: '#FF5722',
  },
  incomeAmount: {
    color: '#4CAF50',
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: spacing.xs + 2,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.button,
    borderWidth: 1,
    backgroundColor: '#FFFFFF',
  },
  deleteButton: {
    borderColor: '#FF3B30',
  },
  actionButtonText: {
    fontSize: 13,
    fontWeight: '500',
  },
  deleteButtonText: {
    color: '#FF3B30',
  },
});
