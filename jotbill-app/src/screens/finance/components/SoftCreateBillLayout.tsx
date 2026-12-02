/**
 * 创建/编辑账单 —— 柔光主题底部抽屉布局（从 CreateBillScreen 抽出，保持原样）
 *
 * 仅负责柔光形态的展示与本地交互（日期快捷栏、分类网格、内置键盘接线），
 * 表单状态与保存流程仍由 CreateBillScreen 持有，经 props 传入。
 */
import React from 'react';
import {
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type PanResponderInstance,
} from 'react-native';
import {
  ArrowUpDown,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Pencil,
  Plus,
  X,
} from 'lucide-react-native';
import { SegmentedControl } from '../../../components';
import SoftBillKeypad from '../../../components/finance/SoftBillKeypad';
import CategoryIcon from '../../../components/business/CategoryIcon';
import AccountIcon from '../../../components/business/AccountIcon';
import { accountDisplayName, resolveAccountIcon } from '../../../constants/accountIcons';
import { getCategoryColor } from '../../../constants/app';
import { useTheme } from '../../../providers';
import { useStyles } from '../../../hooks';
import type { Account, Category } from '../../../native';
import {
  applyKeypadInput,
  evaluateAmountExpression,
  formatExpressionPreview,
  hasExpressionOperator,
  type KeypadKey,
} from '../../../utils/amountExpression';
import { triggerSoftHaptic } from '../../../utils/haptics';
import { formatTime } from '../../../utils/format';
import { createStyles } from '../CreateBillScreen.styles';
import {
  FORM_TYPE_OPTIONS,
  sortCategoryChildren,
  type BillFormType,
} from './billFormShared';

interface SoftNavigation {
  goBack: () => void;
  navigate: (screen: string) => void;
}

export interface SoftCreateBillLayoutProps {
  navigation: SoftNavigation;
  bottomInset: number;
  sheetDragY: Animated.Value;
  sheetDismissResponder: PanResponderInstance;
  typeSwipeResponder: PanResponderInstance;
  type: BillFormType;
  editingTypeLocked: boolean;
  onSelectType: (nextType: BillFormType) => void;
  amount: string;
  onChangeAmount: React.Dispatch<React.SetStateAction<string>>;
  description: string;
  onChangeDescription: React.Dispatch<React.SetStateAction<string>>;
  showNoteEditor: boolean;
  onChangeNoteEditor: (visible: boolean) => void;
  showDatePicker: boolean;
  onChangeDatePicker: React.Dispatch<React.SetStateAction<boolean>>;
  selectedDate: Date;
  onChangeDate: React.Dispatch<React.SetStateAction<Date>>;
  selectableAccounts: Account[];
  selectedSourceAccountId?: string;
  selectedTargetAccountId?: string;
  onOpenAccountPicker: (target: 'source' | 'target') => void;
  onSwapTransferAccounts: () => void;
  categoryList: Category[];
  selectedCategory: Category | null;
  onSelectCategory: (category: Category) => void;
  expandedCategoryId: string | null;
  onChangeExpandedCategory: (id: string | null) => void;
  onLongPressCategory: (category: Category) => void;
  onOpenAddCategory: () => void;
  swipeOpacity: Animated.Value;
  swipeTranslateX: Animated.Value;
  isEditing: boolean;
  loading: boolean;
  onSave: () => void;
  onSaveAndContinue: () => void;
  modals: React.ReactNode;
}

function dayDiffFromToday(date: Date): number {
  const now = new Date();
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const b = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.round((a - b) / 86_400_000);
}

function formatSoftDateChipLabel(date: Date): string {
  const diff = dayDiffFromToday(date);
  const hhmm = formatTime(date.toISOString());
  if (diff === 0) return `今天 ${hhmm}`;
  if (diff === 1) return `昨天 ${hhmm}`;
  if (diff === 2) return `前天 ${hhmm}`;
  const nowYear = new Date().getFullYear();
  const md = `${date.getMonth() + 1}月${date.getDate()}日`;
  return date.getFullYear() === nowYear ? `${md} ${hhmm}` : `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

export function SoftCreateBillLayout({
  navigation,
  bottomInset,
  sheetDragY,
  sheetDismissResponder,
  typeSwipeResponder,
  type,
  editingTypeLocked,
  onSelectType,
  amount,
  onChangeAmount,
  description,
  onChangeDescription,
  showNoteEditor,
  onChangeNoteEditor,
  showDatePicker,
  onChangeDatePicker,
  selectedDate,
  onChangeDate,
  selectableAccounts,
  selectedSourceAccountId,
  selectedTargetAccountId,
  onOpenAccountPicker,
  onSwapTransferAccounts,
  categoryList,
  selectedCategory,
  onSelectCategory,
  expandedCategoryId,
  onChangeExpandedCategory,
  onLongPressCategory,
  onOpenAddCategory,
  swipeOpacity,
  swipeTranslateX,
  isEditing,
  loading,
  onSave,
  onSaveAndContinue,
  modals,
}: SoftCreateBillLayoutProps) {
  const styles = useStyles(createStyles);
  const { colors, isDark } = useTheme();
  const isTransferLike = type === 'transfer' || type === 'repayment';

  const hasOp = hasExpressionOperator(amount);
  const evaluated = evaluateAmountExpression(amount);
  const displayAmount = !amount
    ? '0.00'
    : hasOp
      ? `${evaluated < 0 ? '-' : ''}${Math.abs(evaluated).toLocaleString('zh-CN', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })}`
      : amount;
  const exprPreview = formatExpressionPreview(amount);
  const selectedSourceAccount = selectableAccounts.find(a => a.id === selectedSourceAccountId);
  const selectedTargetAccount = selectableAccounts.find(a => a.id === selectedTargetAccountId);
  const currentDayDiff = dayDiffFromToday(selectedDate);
  const timeLabel = formatSoftDateChipLabel(selectedDate);

  const applyDateOffsetDays = (daysAgo: number) => {
    const base = new Date();
    base.setDate(base.getDate() - daysAgo);
    base.setHours(selectedDate.getHours(), selectedDate.getMinutes(), selectedDate.getSeconds(), 0);
    onChangeDate(base);
    triggerSoftHaptic('light');
  };

  const shiftSelectedDateBy = (deltaDays: number) => {
    const next = new Date(selectedDate);
    next.setDate(next.getDate() + deltaDays);
    // 不允许超过今天
    if (dayDiffFromToday(next) < 0) return;
    onChangeDate(next);
    triggerSoftHaptic('light');
  };

  const handleSoftKeyPress = (key: KeypadKey) => {
    onChangeNoteEditor(false);
    onChangeDatePicker(false);
    onChangeAmount(prev => applyKeypadInput(prev, key));
  };

  return (
    <KeyboardAvoidingView
      style={styles.softModalRoot}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <TouchableOpacity
        style={styles.softBackdrop}
        activeOpacity={1}
        onPress={() => {
          Keyboard.dismiss();
          navigation.goBack();
        }}
        accessibilityLabel="关闭记账弹层"
      />
      <Animated.View
        style={[
          styles.softSheet,
          {
            paddingBottom: Math.max(bottomInset, 14),
            transform: [{ translateY: sheetDragY }],
          },
        ]}
        {...typeSwipeResponder.panHandlers}
      >
        {/* 顶部抓手与标题区支持下滑手势关闭抽屉 */}
        <View {...sheetDismissResponder.panHandlers}>
          <View style={styles.softGrabberHitArea}>
            <View style={styles.softGrabber} />
          </View>
          <View style={styles.softSheetHeader}>
            <TouchableOpacity
              style={styles.softCloseBtn}
              onPress={() => {
                Keyboard.dismiss();
                navigation.goBack();
              }}
              activeOpacity={0.75}
              accessibilityLabel="关闭"
              accessibilityRole="button"
            >
              <X size={18} color={colors.textSecondary} strokeWidth={2} />
            </TouchableOpacity>
            <View style={styles.softSegmentWrap}>
              <SegmentedControl
                options={FORM_TYPE_OPTIONS.map(o => ({ key: o.value, label: o.label }))}
                selectedKey={type}
                onSelect={(key) => {
                  if (!editingTypeLocked) onSelectType(key as BillFormType);
                }}
              />
            </View>
            <View style={styles.softHeaderSpacer} />
          </View>
        </View>

        {editingTypeLocked ? (
          <Text style={styles.softLockHint}>
            退款/手续费类型不可更改（仅可修改金额、备注、分类、账户）。
          </Text>
        ) : null}

        {/* 金额主显示区（右对齐等宽大字 + 算式回显） */}
        <View style={styles.softAmountBlock}>
          <Text style={styles.softAmountExpr} numberOfLines={1}>
            {exprPreview || ' '}
          </Text>
          <View style={styles.softAmountLine}>
            <Text style={styles.softCurrency}>¥</Text>
            <Text
              style={[
                styles.softAmountValue,
                !amount && styles.softAmountEmpty,
                amount && type === 'expense' && styles.softAmountExpense,
                amount && type === 'income' && styles.softAmountIncome,
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {displayAmount}
            </Text>
          </View>
        </View>

        {/* 元信息胶囊条 */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.softChipScroll}
          contentContainerStyle={styles.softChipRow}
        >
          <TouchableOpacity
            style={[
              styles.softMetaChip,
              (showDatePicker || currentDayDiff !== 0) && styles.softMetaChipActive,
            ]}
            onPress={() => {
              Keyboard.dismiss();
              onChangeNoteEditor(false);
              onChangeDatePicker(v => !v);
              triggerSoftHaptic('light');
            }}
            activeOpacity={0.75}
            accessibilityLabel="选择记账日期"
            accessibilityRole="button"
          >
            <Calendar
              size={14}
              color={showDatePicker || currentDayDiff !== 0 ? colors.primary : colors.textTertiary}
              strokeWidth={2}
            />
            <Text
              style={[
                styles.softMetaChipText,
                (showDatePicker || currentDayDiff !== 0) && { color: colors.primaryDark },
              ]}
            >
              {timeLabel}
            </Text>
          </TouchableOpacity>
          {!isTransferLike ? (
            <TouchableOpacity
              style={[
                styles.softMetaChip,
                !selectedSourceAccount && styles.softMetaChipWarn,
              ]}
              onPress={() =>
                selectableAccounts.length === 0
                  ? navigation.navigate('Accounts')
                  : onOpenAccountPicker('source')
              }
              activeOpacity={0.75}
            >
              {selectedSourceAccount ? (
                <AccountIcon
                  icon={selectedSourceAccount.icon}
                  name={selectedSourceAccount.name}
                  subtype={selectedSourceAccount.subtype}
                  size={15}
                />
              ) : (
                <CreditCard size={14} color={colors.textTertiary} strokeWidth={2} />
              )}
              <Text style={styles.softMetaChipText} numberOfLines={1}>
                {selectableAccounts.length === 0
                  ? '去添加账户'
                  : selectedSourceAccount
                    ? accountDisplayName(
                        selectedSourceAccount.name,
                        resolveAccountIcon(selectedSourceAccount.icon, selectedSourceAccount.name),
                      )
                    : '选择账户'}
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[styles.softMetaChip, (showNoteEditor || !!description) && styles.softMetaChipActive]}
            onPress={() => {
              onChangeDatePicker(false);
              if (showNoteEditor) {
                Keyboard.dismiss();
                onChangeNoteEditor(false);
              } else {
                onChangeNoteEditor(true);
              }
            }}
            activeOpacity={0.75}
          >
            <Pencil size={14} color={description ? colors.primary : colors.textTertiary} strokeWidth={2} />
            <Text
              style={[
                styles.softMetaChipText,
                description && { color: colors.primaryDark },
              ]}
              numberOfLines={1}
            >
              {description.trim() || '备注'}
            </Text>
          </TouchableOpacity>
        </ScrollView>

        {/* 补记日期快捷选择栏 */}
        {showDatePicker ? (
          <View style={styles.softDatePickerRow}>
            <View style={styles.softDatePresets}>
              {[
                { label: '今天', offset: 0 },
                { label: '昨天', offset: 1 },
                { label: '前天', offset: 2 },
              ].map(item => {
                const active = currentDayDiff === item.offset;
                return (
                  <TouchableOpacity
                    key={item.label}
                    style={[styles.softDatePresetBtn, active && styles.softDatePresetBtnActive]}
                    onPress={() => applyDateOffsetDays(item.offset)}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.softDatePresetText,
                        active && styles.softDatePresetTextActive,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.softDateStepper}>
              <TouchableOpacity
                style={styles.softDateStepBtn}
                onPress={() => shiftSelectedDateBy(-1)}
                accessibilityLabel="前一天"
              >
                <ChevronLeft size={16} color={colors.textSecondary} strokeWidth={2} />
              </TouchableOpacity>
              <Text style={styles.softDateStepperLabel}>
                {`${selectedDate.getMonth() + 1}/${selectedDate.getDate()}`}
              </Text>
              <TouchableOpacity
                style={[styles.softDateStepBtn, currentDayDiff <= 0 && styles.softDateStepDisabled]}
                onPress={() => shiftSelectedDateBy(1)}
                disabled={currentDayDiff <= 0}
                accessibilityLabel="后一天"
              >
                <ChevronRight size={16} color={colors.textSecondary} strokeWidth={2} />
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {showNoteEditor ? (
          <View style={styles.softNoteInputRow}>
            <TextInput
              style={styles.softNoteInput}
              value={description}
              onChangeText={onChangeDescription}
              placeholder="写点备注（商户、商品等）..."
              placeholderTextColor={colors.textQuaternary}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => {
                Keyboard.dismiss();
                onChangeNoteEditor(false);
              }}
            />
            <TouchableOpacity
              style={styles.softNoteDoneBtn}
              onPress={() => {
                Keyboard.dismiss();
                onChangeNoteEditor(false);
              }}
            >
              <Text style={styles.softNoteDoneText}>完成</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* 中部内容区：分类网格 或 转账/还款账户卡片 */}
        <ScrollView
          style={styles.softBodyScroll}
          contentContainerStyle={styles.softBodyContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Animated.View
            style={{
              opacity: swipeOpacity,
              transform: [{ translateX: swipeTranslateX }],
            }}
          >
            {isTransferLike ? (
              <View style={styles.softXferWrap}>
                <TouchableOpacity
                  style={styles.softXferRow}
                  onPress={() =>
                    selectableAccounts.length === 0
                      ? navigation.navigate('Accounts')
                      : onOpenAccountPicker('source')
                  }
                  activeOpacity={0.78}
                >
                  <View style={styles.softXferIconWrap}>
                    {selectedSourceAccount ? (
                      <AccountIcon
                        icon={selectedSourceAccount.icon}
                        name={selectedSourceAccount.name}
                        subtype={selectedSourceAccount.subtype}
                        size={24}
                      />
                    ) : (
                      <CreditCard size={20} color={colors.textTertiary} />
                    )}
                  </View>
                  <View style={styles.softXferText}>
                    <Text style={styles.softXferLabel}>转出账户</Text>
                    <Text style={styles.softXferValue} numberOfLines={1}>
                      {selectedSourceAccount ? selectedSourceAccount.name : '点击选择转出账户'}
                    </Text>
                  </View>
                  <ChevronDown size={18} color={colors.textTertiary} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.softXferSwap}
                  onPress={onSwapTransferAccounts}
                  activeOpacity={0.8}
                  accessibilityLabel="交换转出与转入账户"
                >
                  <ArrowUpDown size={16} color={colors.primary} strokeWidth={2.2} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.softXferRow}
                  onPress={() => onOpenAccountPicker('target')}
                  activeOpacity={0.78}
                >
                  <View style={styles.softXferIconWrap}>
                    {selectedTargetAccount ? (
                      <AccountIcon
                        icon={selectedTargetAccount.icon}
                        name={selectedTargetAccount.name}
                        subtype={selectedTargetAccount.subtype}
                        size={24}
                      />
                    ) : (
                      <CreditCard size={20} color={colors.textTertiary} />
                    )}
                  </View>
                  <View style={styles.softXferText}>
                    <Text style={styles.softXferLabel}>
                      {type === 'repayment' ? '还款到（限负债账户）' : '转入账户'}
                    </Text>
                    <Text style={styles.softXferValue} numberOfLines={1}>
                      {selectedTargetAccount
                        ? selectedTargetAccount.name
                        : type === 'repayment'
                          ? '选择信用卡 / 负债账户'
                          : '点击选择转入账户'}
                    </Text>
                  </View>
                  <ChevronDown size={18} color={colors.textTertiary} />
                </TouchableOpacity>

                <Text style={styles.softXferTip}>
                  {type === 'repayment'
                    ? '还款会同时减少转出账户余额与负债账户欠款。'
                    : '转账不计入收支统计，只调整两个账户余额。'}
                </Text>
              </View>
            ) : (
              (() => {
                const allCats = categoryList;
                const topLevel = allCats.filter(cat => !cat.parentId);
                const rows: Category[][] = [];
                for (let i = 0; i < topLevel.length; i += 5) {
                  rows.push(topLevel.slice(i, i + 5));
                }
                if (rows.length === 0) rows.push([]);
                return rows.map((rowCats, rowIndex) => (
                  <View key={`soft-cat-row-${rowIndex}`} style={styles.softCatRowWrap}>
                    <View style={styles.softCatRow}>
                      {rowCats.map(category => {
                        const children = allCats.filter(cat => cat.parentId === category.id);
                        const childSelected = children.some(cat => cat.id === selectedCategory?.id);
                        const topLevelSelected =
                          selectedCategory?.id === category.id || childSelected;
                        const expanded = expandedCategoryId === category.id;
                        const baseColor = category.color || getCategoryColor(category.name, '#4F46E5');
                        const tintBg = /^#[0-9a-fA-F]{6}$/.test(baseColor)
                          ? `${baseColor}${isDark ? '33' : '22'}`
                          : colors.surfaceMuted;

                        return (
                          <TouchableOpacity
                            key={category.id}
                            style={styles.softCatItem}
                            onPress={() => {
                              onSelectCategory(category);
                              if (children.length > 0) {
                                if (expanded || childSelected) {
                                  onChangeExpandedCategory(null);
                                } else {
                                  onChangeExpandedCategory(category.id);
                                }
                              } else {
                                onChangeExpandedCategory(null);
                              }
                            }}
                            onLongPress={() => onLongPressCategory(category)}
                            delayLongPress={500}
                            activeOpacity={0.75}
                          >
                            <View
                              style={[
                                styles.softCatTile,
                                {
                                  backgroundColor: topLevelSelected ? baseColor : tintBg,
                                },
                              ]}
                            >
                              <CategoryIcon
                                icon={category.icon}
                                size={22}
                                emojiStyle={styles.softCatEmoji}
                              />
                            </View>
                            <Text
                              style={[
                                styles.softCatName,
                                topLevelSelected && styles.softCatNameSelected,
                              ]}
                              numberOfLines={1}
                            >
                              {category.name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                      {rowIndex === rows.length - 1 ? (
                        <TouchableOpacity
                          style={styles.softCatItem}
                          onPress={onOpenAddCategory}
                          activeOpacity={0.75}
                        >
                          <View style={[styles.softCatTile, { backgroundColor: colors.surfaceMuted }]}>
                            <Plus size={20} color={colors.textSecondary} strokeWidth={2} />
                          </View>
                          <Text style={styles.softCatName} numberOfLines={1}>其他</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>

                    {expandedCategoryId &&
                    rowCats.some(cat => cat.id === expandedCategoryId) ? (
                      <View style={styles.softChildChipArea}>
                        {sortCategoryChildren(
                          allCats.filter(cat => cat.parentId === expandedCategoryId),
                        ).map(child => {
                          const active = selectedCategory?.id === child.id;
                          return (
                            <TouchableOpacity
                              key={child.id}
                              style={[
                                styles.softChildChip,
                                active && styles.softChildChipSelected,
                              ]}
                              onPress={() => onSelectCategory(child)}
                              activeOpacity={0.75}
                            >
                              <Text
                                style={[
                                  styles.softChildChipText,
                                  active && styles.softChildChipTextSelected,
                                ]}
                              >
                                {child.name}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                ));
              })()
            )}
          </Animated.View>
        </ScrollView>

        {/* 底部内置 4×4 计算键盘 */}
        {!showNoteEditor ? (
          <SoftBillKeypad
            onKey={handleSoftKeyPress}
            onSave={onSave}
            onSaveAndContinue={onSaveAndContinue}
            saveLabel={isEditing ? '更新' : '保存'}
            showContinue={!isEditing}
            disabled={loading}
          />
        ) : null}
      </Animated.View>

      {modals}
    </KeyboardAvoidingView>
  );
}
