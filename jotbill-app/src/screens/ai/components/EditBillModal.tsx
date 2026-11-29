/**
 * 编辑账单弹窗（从 AIChatScreen 拆出）。
 * 渲染、样式与交互保持 100% 等价。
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
import { useAlert } from '../../../providers';
import CategoryIcon from '../../../components/business/CategoryIcon';
import type { Category } from '../../../native';
import type { BillItem } from '../types';

interface EditBillModalProps {
  visible: boolean;
  bill: BillItem | null;
  categories: Category[];
  onClose: () => void;
  onSave: (bill: BillItem) => void;
  colors: ThemeColors;
}

export function EditBillModal({
  visible,
  bill,
  categories,
  onClose,
  onSave,
  colors,
}: EditBillModalProps) {
  const { alert: showEditAlert } = useAlert();
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [type, setType] = useState<'income' | 'expense'>('expense');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | undefined>();

  useEffect(() => {
    if (bill) {
      setAmount(bill.amount.toString());
      setDescription(bill.description);
      setDate(bill.date);
      setType(bill.type);
      setSelectedCategoryId(bill.categoryId);
    }
  }, [bill]);

  const handleSave = () => {
    if (!bill) return;
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      showEditAlert('提示', '请输入有效金额');
      return;
    }

    const selectedCategory = categories.find(c => c.id === selectedCategoryId);
    onSave({
      ...bill,
      amount: parsedAmount,
      description,
      date,
      type,
      categoryId: selectedCategoryId,
      categoryName: selectedCategory?.name || bill.categoryName,
      categoryIcon: selectedCategory?.icon || bill.categoryIcon,
    });
  };

  const filteredCategories = categories.filter(c => c.type === type);

  const modalStyles = createEditModalStyles(colors);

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
            <TouchableOpacity style={modalStyles.saveButton} onPress={handleSave}>
              <Text style={modalStyles.saveButtonText}>保存</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const createEditModalStyles = (colors: ThemeColors) =>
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
      maxHeight: '85%',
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
      fontWeight: '800',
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
      fontWeight: '700',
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
      backgroundColor: colors.expense + '1A',
      borderColor: colors.expense,
    },
    typeButtonActiveIncome: {
      backgroundColor: colors.income + '1A',
      borderColor: colors.income,
    },
    typeButtonText: {
      fontSize: 15,
      color: colors.textSecondary,
    },
    typeButtonTextActive: {
      color: colors.expense,
      fontWeight: '700',
    },
    typeButtonTextActiveIncome: {
      color: colors.income,
      fontWeight: '700',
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
      backgroundColor: colors.primary + '1A',
      borderColor: colors.primary,
    },
    categoryIcon: {
      fontSize: 24,
      marginBottom: 4,
    },
    categoryName: {
      fontSize: 12,
      color: colors.textSecondary,
    },
    categoryNameActive: {
      color: colors.primary,
      fontWeight: '700',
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
      fontWeight: '700',
      color: '#FFFFFF',
    },
  });
