/**
 * AI 账单编辑弹窗（从 AIChatScreen 拆出）。
 * 支持金额/描述/日期/类型/分类/账户编辑。
 */
import React, { useEffect, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import type { ThemeColors } from '../../../theme/colors';
import { borderRadius, spacing } from '../../../theme/spacing';
import { HOGWARTS_FONTS } from '../../../constants/hogwartsAssets';
import { isValidDateString } from '../../../utils/date';
import { useAlert, useTheme } from '../../../providers';
import CategoryIcon from '../../../components/business/CategoryIcon';
import AccountIcon from '../../../components/business/AccountIcon';
import type { BillItem } from '../types';
import type { Category, Account } from '../../../native';
import { matchAccountIdByName } from '../../../lib/aiAccountMatch';

interface EditBillModalProps {
  visible: boolean;
  bill: BillItem | null;
  categories: Category[];
  accounts: Account[];
  defaultAccountId?: string;
  onClose: () => void;
  onSave: (bill: BillItem) => void;
  colors: ThemeColors;
}

export function EditBillModal({
  visible,
  bill,
  categories,
  accounts,
  defaultAccountId,
  onClose,
  onSave,
  colors,
}: EditBillModalProps) {
  const { alert: showEditAlert } = useAlert();
  const { isSoft, isHogwarts } = useTheme();
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | undefined>();
  const [selectedAccountId, setSelectedAccountId] = useState<string | undefined>();

  useEffect(() => {
    if (bill) {
      setAmount(bill.amount.toString());
      setDescription(bill.description);
      setDate(bill.date);
      setType(bill.type);
      setSelectedCategoryId(bill.categoryId);
      setSelectedAccountId(
        bill.accountId || matchAccountIdByName(bill.accountName, accounts) || defaultAccountId,
      );
    }
  }, [bill, accounts, defaultAccountId]);

  const handleSave = () => {
    if (!bill) return;
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      showEditAlert('提示', '请输入有效金额');
      return;
    }
    const trimmedDate = date.trim();
    if (!isValidDateString(trimmedDate)) {
      showEditAlert('提示', '请输入有效日期（格式：YYYY-MM-DD）');
      return;
    }

    const selectedCategory = categories.find(c => c.id === selectedCategoryId);
    const selectedAccount = accounts.find(a => a.id === selectedAccountId);
    onSave({
      ...bill,
      amount: parsedAmount,
      description,
      date: trimmedDate,
      type,
      categoryId: selectedCategoryId,
      categoryName: selectedCategory?.name || bill.categoryName,
      categoryIcon: selectedCategory?.icon || bill.categoryIcon,
      accountId: selectedAccount?.id ?? selectedAccountId,
      accountName: selectedAccount?.name ?? bill.accountName,
    });
  };

  const filteredCategories = categories.filter(c => c.type === type);

  const modalStyles = createEditModalStyles(colors, isSoft, isHogwarts);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={modalStyles.overlay}>
        <View style={modalStyles.content}>
          <View style={modalStyles.header}>
            <Text style={modalStyles.title}>编辑账单</Text>
            <TouchableOpacity onPress={onClose} style={modalStyles.closeButton}>
              <X size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={modalStyles.body} showsVerticalScrollIndicator={false}>
            {/* 类型选择 */}
            <View style={modalStyles.field}>
              <Text style={modalStyles.label}>类型</Text>
              <View style={modalStyles.typeSelector}>
                <TouchableOpacity
                  style={[
                    modalStyles.typeButton,
                    type === 'expense' && modalStyles.typeButtonActive,
                  ]}
                  onPress={() => setType('expense')}
                >
                  <Text
                    style={[
                      modalStyles.typeButtonText,
                      type === 'expense' && modalStyles.typeButtonTextActive,
                    ]}
                  >
                    支出
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    modalStyles.typeButton,
                    type === 'income' && modalStyles.typeButtonActiveIncome,
                  ]}
                  onPress={() => setType('income')}
                >
                  <Text
                    style={[
                      modalStyles.typeButtonText,
                      type === 'income' && modalStyles.typeButtonTextActiveIncome,
                    ]}
                  >
                    收入
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* 金额 */}
            <View style={modalStyles.field}>
              <Text style={modalStyles.label}>金额</Text>
              <TextInput
                style={modalStyles.input}
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={colors.textTertiary}
              />
            </View>

            {/* 账户 */}
            {accounts.length > 0 && (
              <View style={modalStyles.field}>
                <Text style={modalStyles.label}>记账账户</Text>
                <View style={modalStyles.accountGrid}>
                  {accounts.map(account => {
                    const isSelected = selectedAccountId === account.id;
                    return (
                      <TouchableOpacity
                        key={account.id}
                        testID={`edit-bill-account-${account.id}`}
                        style={[
                          modalStyles.accountChip,
                          isSelected && modalStyles.accountChipActive,
                        ]}
                        onPress={() => setSelectedAccountId(account.id)}
                      >
                        <AccountIcon
                          icon={account.icon}
                          name={account.name}
                          subtype={account.subtype}
                          size={16}
                          color={isSelected ? colors.primary : colors.textSecondary}
                        />
                        <Text
                          style={[
                            modalStyles.accountChipText,
                            isSelected && modalStyles.accountChipTextActive,
                          ]}
                          numberOfLines={1}
                        >
                          {account.name}
                          {account.cardTail ? ` · ${account.cardTail}` : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}

            {/* 分类 */}
            <View style={modalStyles.field}>
              <Text style={modalStyles.label}>分类</Text>
              <View style={modalStyles.categoryGrid}>
                {filteredCategories.map(category => (
                  <TouchableOpacity
                    key={category.id}
                    style={[
                      modalStyles.categoryItem,
                      selectedCategoryId === category.id && modalStyles.categoryItemActive,
                    ]}
                    onPress={() => setSelectedCategoryId(category.id)}
                  >
                    <CategoryIcon icon={category.icon} size={24} emojiStyle={modalStyles.categoryIcon} />
                    <Text
                      style={[
                        modalStyles.categoryName,
                        selectedCategoryId === category.id && modalStyles.categoryNameActive,
                      ]}
                    >
                      {category.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* 描述 */}
            <View style={modalStyles.field}>
              <Text style={modalStyles.label}>描述</Text>
              <TextInput
                style={modalStyles.input}
                value={description}
                onChangeText={setDescription}
                placeholder="账单描述"
                placeholderTextColor={colors.textTertiary}
              />
            </View>

            {/* 日期 */}
            <View style={modalStyles.field}>
              <Text style={modalStyles.label}>日期</Text>
              <TextInput
                style={modalStyles.input}
                value={date}
                onChangeText={setDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={colors.textTertiary}
              />
            </View>
          </ScrollView>

          <View style={modalStyles.footer}>
            <TouchableOpacity style={modalStyles.cancelButton} onPress={onClose}>
              <Text style={modalStyles.cancelButtonText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="edit-bill-save-btn"
              style={modalStyles.saveButton}
              onPress={handleSave}
            >
              <Text style={modalStyles.saveButtonText}>保存</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const createEditModalStyles = (colors: ThemeColors, isSoft: boolean, isHogwarts: boolean) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.5)',
      justifyContent: 'flex-end',
    },
    content: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: borderRadius.large,
      borderTopRightRadius: borderRadius.large,
      maxHeight: '88%',
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    title: {
      fontSize: 18,
      fontWeight: isHogwarts ? undefined : '800',
      fontFamily: isHogwarts ? HOGWARTS_FONTS.display : undefined,
      color: colors.textPrimary,
    },
    closeButton: {
      padding: spacing.xs,
    },
    body: {
      padding: spacing.lg,
    },
    field: {
      marginBottom: spacing.md,
    },
    label: {
      fontSize: 15,
      fontWeight: isHogwarts ? undefined : '700',
      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textPrimary,
      marginBottom: spacing.sm,
    },
    input: {
      borderWidth: 1,
      borderColor: colors.divider,
      borderRadius: borderRadius.medium,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      fontSize: 15,
      color: colors.textPrimary,
      backgroundColor: colors.background,
    },
    typeSelector: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    typeButton: {
      flex: 1,
      paddingVertical: spacing.sm,
      borderRadius: borderRadius.medium,
      borderWidth: 1,
      borderColor: colors.divider,
      alignItems: 'center',
    },
    typeButtonActive: {
      backgroundColor: colors.expenseLight,
      borderColor: colors.expense,
    },
    typeButtonActiveIncome: {
      backgroundColor: colors.incomeLight,
      borderColor: colors.income,
    },
    typeButtonText: {
      fontSize: 15,
      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textSecondary,
    },
    typeButtonTextActive: {
      color: colors.expense,
      fontWeight: isHogwarts ? undefined : '700',
    },
    typeButtonTextActiveIncome: {
      color: colors.income,
      fontWeight: isHogwarts ? undefined : '700',
    },
    accountGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    accountChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: spacing.sm,
      borderRadius: isSoft ? borderRadius.large : borderRadius.medium,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.divider,
      maxWidth: '48%',
    },
    accountChipActive: {
      backgroundColor: colors.primaryLight,
      borderColor: colors.primary,
    },
    accountChipText: {
      flexShrink: 1,
      fontSize: 13,
      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textSecondary,
    },
    accountChipTextActive: {
      color: colors.primary,
      fontWeight: isHogwarts ? undefined : '700',
    },
    categoryGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    categoryItem: {
      width: '22%',
      aspectRatio: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: borderRadius.medium,
      backgroundColor: colors.background,
      borderWidth: 1,
      borderColor: colors.divider,
    },
    categoryItemActive: {
      backgroundColor: colors.primaryLight,
      borderColor: colors.primary,
    },
    categoryIcon: {
      fontSize: 24,
      marginBottom: 4,
    },
    categoryName: {
      fontSize: 12,
      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textSecondary,
    },
    categoryNameActive: {
      color: colors.primary,
      fontWeight: isHogwarts ? undefined : '700',
    },
    footer: {
      flexDirection: 'row',
      gap: spacing.md,
      padding: spacing.lg,
      borderTopWidth: 1,
      borderTopColor: colors.divider,
    },
    cancelButton: {
      flex: 1,
      paddingVertical: spacing.sm + 2,
      borderRadius: borderRadius.medium,
      backgroundColor: colors.background,
      alignItems: 'center',
      borderWidth: 1,
      borderColor: colors.divider,
    },
    cancelButtonText: {
      fontSize: 15,
      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textPrimary,
    },
    saveButton: {
      flex: 1,
      paddingVertical: spacing.sm + 2,
      borderRadius: borderRadius.medium,
      backgroundColor: colors.primary,
      alignItems: 'center',
    },
    saveButtonText: {
      fontSize: 15,
      fontWeight: isHogwarts ? undefined : '700',
      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: isSoft || isHogwarts ? colors.onPrimary : '#FFFFFF',
    },
  });

