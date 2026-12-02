/**
 * 创建/编辑账单屏幕 - Neo-Brutalism 风格
 * 描边金额输入 + 糖果色类型切换 + 描边分类网格
 */
import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Keyboard,
  Modal,
  PanResponder,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronDown } from 'lucide-react-native';
import { AddCategoryModal, CategoryRuleLearningModal, ConfirmModal } from '../../components/modals';
import CategoryIcon from '../../components/business/CategoryIcon';
import AccountIcon from '../../components/business/AccountIcon';
import { accountDisplayName, resolveAccountIcon } from '../../constants/accountIcons';
import { useToast, useCategories, useStyles } from '../../hooks';
import { useTheme } from '../../providers';
import {
  nativeData,
  type Account,
  type Bill,
  type Category,
  type CategoryRuleSuggestion,
} from '../../native';
import { invalidateCache, QUERY_KEYS, CACHE_TIME } from '../../lib/queryClient';
import { findDuplicateBills } from '../../lib/billDuplicateCheck';
import {
  applyLearnedCategoryRule,
  checkCategoryRuleSuggestion,
  dismissCategoryRuleSuggestion,
} from '../../lib/categoryRuleLearning';
import {
  evaluateAmountExpression,
  hasExpressionOperator,
} from '../../utils/amountExpression';
import { triggerSoftHaptic } from '../../utils/haptics';
import { createStyles } from './CreateBillScreen.styles';
import {
  buildCategoryList,
  FORM_TYPE_OPTIONS,
  sortCategoryChildren,
  type BillFormType,
} from './components/billFormShared';
import { SoftCreateBillLayout } from './components/SoftCreateBillLayout';

/**
 * P15：生成表单会话级幂等键（每次进入创建表单生成一次）。
 * 保存失败重试、双击、网络超时后重发都复用同一个键，原生侧按
 * `manual:<key>` 确定性主键幂等，杜绝此前「随机 UUID、重试必双记」的窗口。
 */
function generateClientRequestId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** 编辑既有账单时，回显支持的手动类型；不支持的类型（退款/手续费等）回退支出。 */
function resolveInitialFormType(billType: string | undefined, fallback?: 'income' | 'expense'): BillFormType {
  const supported: BillFormType[] = ['expense', 'income', 'transfer', 'repayment'];
  if (billType && (supported as string[]).includes(billType)) {
    return billType as BillFormType;
  }
  return fallback ?? 'expense';
}

interface CreateBillScreenProps {
  navigation: any;
  route?: {
    params?: {
      bill?: Bill;
      initialType?: 'income' | 'expense';
    };
  };
}

const CreateBillScreen: React.FC<CreateBillScreenProps> = ({ navigation, route }) => {
  const { showSuccess, showError } = useToast();
  const styles = useStyles(createStyles);
  const { isSoft, playMagicSound } = useTheme();
  const insets = useSafeAreaInsets();
  const [showNoteEditor, setShowNoteEditor] = useState(false);

  const editingBill = route?.params?.bill;
  const initialType = route?.params?.initialType;
  const isEditing = !!editingBill;
  // 编辑退款/手续费/调整类账单时锁定类型：表单不支持这些类型，若随表单提交会把
  // refund/fee 静默改写成 expense，收支统计双向偏移（同笔金额从收入侧挪到支出侧）。
  const editingTypeLocked = !!editingBill &&
    !(['expense', 'income', 'transfer', 'repayment'] as string[]).includes(editingBill.type);

  const [amount, setAmount] = useState(
    editingBill ? (editingBill.amountMinor / 100).toFixed(2) : ''
  );
  const [type, setType] = useState<BillFormType>(
    resolveInitialFormType(editingBill?.type, initialType)
  );
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  // 批 6:账单表单中展开子分类区域的顶级分类 ID(点顶级展开,点子分类选中)
  const [expandedBillCategoryId, setExpandedBillCategoryId] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string | undefined>(editingBill?.accountId);
  // 阶段五 T7：转账/还款目标账户（编辑回显）
  const [selectedTargetAccountId, setSelectedTargetAccountId] = useState<string | undefined>(
    editingBill?.targetAccountId
  );
  const [description, setDescription] = useState(editingBill?.description || '');
  const [selectedDate, setSelectedDate] = useState<Date>(() =>
    editingBill?.occurredAt ? new Date(editingBill.occurredAt) : new Date(),
  );
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [loading, setLoading] = useState(false);
  const sheetDragY = useRef(new Animated.Value(0)).current;

  const sheetDismissResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        gesture.dy > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.3,
      onPanResponderMove: (_evt, gesture) => {
        if (gesture.dy > 0) {
          sheetDragY.setValue(gesture.dy);
        }
      },
      onPanResponderRelease: (_evt, gesture) => {
        if (gesture.dy > 90 || gesture.vy > 0.85) {
          Keyboard.dismiss();
          Animated.timing(sheetDragY, {
            toValue: 520,
            duration: 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(() => navigation.goBack());
        } else {
          Animated.spring(sheetDragY, {
            toValue: 0,
            useNativeDriver: true,
            speed: 24,
            bounciness: 4,
          }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(sheetDragY, {
          toValue: 0,
          useNativeDriver: true,
        }).start();
      },
    }),
  ).current;

  // 系统键盘被返回键收起时，自动关闭备注编辑态以恢复内置计算键盘
  useEffect(() => {
    if (!isSoft || !showNoteEditor) return;
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setShowNoteEditor(false);
    });
    return () => hideSub.remove();
  }, [isSoft, showNoteEditor]);
  // P15：表单会话级幂等键 —— 本组件实例生命周期内稳定，创建保存的重试/
  // 双击复用同一键；成功保存后页面返回、实例销毁，下次进入重新生成。
  const clientRequestIdRef = useRef(generateClientRequestId());
  // M8：查重命中的二次确认弹窗状态（暂存完整创建流程，确认后续跑）
  const [showDuplicateConfirm, setShowDuplicateConfirm] = useState(false);
  const [duplicateHint, setDuplicateHint] = useState('');
  const pendingDuplicateActionRef = useRef<(() => Promise<void>) | null>(null);
  // 改分类自学习规则弹窗状态
  const [ruleSuggestion, setRuleSuggestion] = useState<CategoryRuleSuggestion | null>(null);
  const [ruleSuggestionCategory, setRuleSuggestionCategory] = useState<Category | null>(null);
  const [ruleLearningSaving, setRuleLearningSaving] = useState(false);

  // 转账/还款不计收支，无分类概念
  const isTransferLike = type === 'transfer' || type === 'repayment';
  const { categories } = useCategories(isTransferLike ? 'expense' : type);

  useEffect(() => {
    let mounted = true;
    nativeData.getAccounts()
      .then(nextAccounts => {
        if (mounted) setAccounts(nextAccounts);
      })
      .catch(() => {
        if (mounted) setAccounts([]);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // 预取另一类型的分类：首次滑动切换时网格直接命中缓存，不会因为等桥接数据
  // 而在滑入后突然重排（分类数量不同的换页会让高度变化，是卡顿感来源之一）
  const prefetchQueryClient = useQueryClient();
  useEffect(() => {
    const otherType = isTransferLike ? 'income' : (type === 'income' ? 'expense' : 'income');
    void prefetchQueryClient.prefetchQuery({
      queryKey: QUERY_KEYS.categories.byType(otherType),
      queryFn: () => nativeData.getCategories(otherType),
      staleTime: CACHE_TIME.CATEGORIES,
    });
    // 仅挂载时预取一次；切换后的预取由 useCategories 自身缓存覆盖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setSelectedAccountId(editingBill?.accountId);
    setSelectedTargetAccountId(editingBill?.targetAccountId);
  }, [editingBill?.accountId, editingBill?.targetAccountId]);

  useEffect(() => {
    if (!editingBill?.categoryId) return;
    const matched = categories.find(category => category.id === editingBill.categoryId) || null;
    setSelectedCategory(matched);
    // 批 6 缺陷修复:编辑回显时若分类为子分类,自动展开其父级,便于用户看到当前选中项
    setExpandedBillCategoryId(matched?.parentId ?? null);
  }, [categories, editingBill?.categoryId]);

  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);
  /** 账户选择弹窗：'source' = 主账户 / 'target' = 转账目标账户；null = 关闭 */
  const [accountPickerTarget, setAccountPickerTarget] = useState<'source' | 'target' | null>(null);

  /** 切换类型时清空分类与目标账户（不同类型的字段语义不同）。 */
  const handleTypeChange = (newType: BillFormType) => {
    setType(newType);
    setSelectedCategory(null);
    setExpandedBillCategoryId(null);
    setSelectedTargetAccountId(undefined);
  };

  // 左右滑动切换类型：内容跟手位移 + 松手滑动过渡/回弹，避免"瞬切"的生硬感。
  // 顶部文字栏固定不动，只有其中的色块指示器跟手滑动。
  // PanResponder 挂在整页手势区（含空白处），只在水平位移显著时接管，垂直滚动不受影响；
  // responder 只创建一次，内部经 ref 读最新状态，避免闭包捕获旧值。
  const typeRef = useRef(type);
  typeRef.current = type;
  const typeLockedRef = useRef(editingTypeLocked);
  typeLockedRef.current = editingTypeLocked;
  const handleTypeChangeRef = useRef(handleTypeChange);
  handleTypeChangeRef.current = handleTypeChange;

  /**
   * 类型栏内层宽度（onLayout 测得的是纯按钮行的宽度，不含边框/内边距，
   * 避免宽度算术误差导致色块与文字错位）。
   */
  const [typeRowWidth, setTypeRowWidth] = useState(0);
  const typeButtonWidth =
    typeRowWidth > 0 ? typeRowWidth / FORM_TYPE_OPTIONS.length : 0;
  const typeButtonWidthRef = useRef(typeButtonWidth);
  typeButtonWidthRef.current = typeButtonWidth;

  /** 内容跟手位移（px），只做视觉反馈，不参与布局 */
  const swipeTranslateX = useRef(new Animated.Value(0)).current;
  /** 内容透明度：切换时淡出再淡入，掩盖内容换树的瞬间（跳变感的主要来源） */
  const swipeOpacity = useRef(new Animated.Value(1)).current;
  /** 类型栏色块指示器位移（px） */
  const indicatorTranslateX = useRef(new Animated.Value(0)).current;
  /** 滑动切换中：过渡动画期间拒绝第二次手势，避免动画叠动画 */
  const swipeAnimatingRef = useRef(false);

  /**
   * 色块位置的驱动之一：**点 Tab** 切换时滑到新位置。
   * 滑动切换走 slideSwitchType 内同步驱动的动画，此时跳过本效果
   * （swipeAnimatingRef 为 true），避免两段动画抢同一个值。
   */
  useEffect(() => {
    if (typeButtonWidth <= 0 || swipeAnimatingRef.current) return;
    const index = FORM_TYPE_OPTIONS.findIndex(option => option.value === type);
    Animated.timing(indicatorTranslateX, {
      toValue: index * typeButtonWidth,
      duration: 160,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [type, typeButtonWidth, indicatorTranslateX]);

  /**
   * 松手切换：滑出 + 淡出 → 换类型 → 反向滑入 + 淡入。
   *
   * 卡顿/跳变的两个根因分别处理：
   * 1. **换树瞬间的视觉跳变**：内容在滑出终点（30% 屏宽处）从旧树换到新树，
   *    即使动画连续，也会看到"内容突然变了"的硬切感。用透明度淡出/淡入
   *    掩盖换树瞬间——这就是之前"卡顿感"的主要来源。
   * 2. **分类数据重排**：useCategories keepPreviousData + 挂载预取，
   *    换树时网格数据已就位，不会塌陷再重排。
   * 色块动画同一回调同步启动，不等 useEffect（commit 后才跑会被拖晚）。
   */
  const slideSwitchType = (direction: 1 | -1) => {
    if (swipeAnimatingRef.current) return;
    swipeAnimatingRef.current = true;
    const screenWidth = Dimensions.get('window').width;
    const index = FORM_TYPE_OPTIONS.findIndex(option => option.value === typeRef.current);
    const nextIndex = index - direction; // 左滑(direction=-1) => index+1
    const next = FORM_TYPE_OPTIONS[nextIndex];
    if (typeButtonWidthRef.current > 0) {
      Animated.timing(indicatorTranslateX, {
        toValue: nextIndex * typeButtonWidthRef.current,
        duration: 160,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
    const exitDistance = screenWidth * 0.12;
    Animated.parallel([
      Animated.timing(swipeTranslateX, {
        toValue: direction * exitDistance,
        duration: 120,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(swipeOpacity, {
        toValue: 0,
        duration: 110,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      // 动画被新的手势/回弹打断：不换类型，直接回弹归位
      if (!finished) {
        swipeAnimatingRef.current = false;
        springBackSwipe();
        return;
      }
      // 换树瞬间内容完全透明，用户看不到硬切
      if (next) handleTypeChangeRef.current(next.value);
      swipeTranslateX.setValue(-direction * exitDistance);
      Animated.parallel([
        Animated.timing(swipeTranslateX, {
          toValue: 0,
          duration: 170,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(swipeOpacity, {
          toValue: 1,
          duration: 170,
          useNativeDriver: true,
        }),
      ]).start(() => {
        swipeAnimatingRef.current = false;
      });
    });
  };

  /** 未达切换阈值：弹性回弹归位（先停掉可能有残留的动画，避免位置打架） */
  const springBackSwipe = () => {
    swipeTranslateX.stopAnimation();
    indicatorTranslateX.stopAnimation();
    swipeOpacity.stopAnimation();
    Animated.parallel([
      Animated.spring(swipeTranslateX, {
        toValue: 0,
        speed: 18,
        bounciness: 6,
        useNativeDriver: true,
      }),
      Animated.timing(swipeOpacity, {
        toValue: 1,
        duration: 120,
        useNativeDriver: true,
      }),
    ]).start();
    if (typeButtonWidthRef.current > 0) {
      const index = FORM_TYPE_OPTIONS.findIndex(option => option.value === typeRef.current);
      Animated.spring(indicatorTranslateX, {
        toValue: index * typeButtonWidthRef.current,
        speed: 18,
        bounciness: 6,
        useNativeDriver: true,
      }).start();
    }
  };

  const typeSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        Math.abs(gesture.dx) > 16 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
      onPanResponderMove: (_evt, gesture) => {
        if (typeLockedRef.current || swipeAnimatingRef.current) return;
        const index = FORM_TYPE_OPTIONS.findIndex(option => option.value === typeRef.current);
        const atStart = index <= 0 && gesture.dx > 0;
        const atEnd = index >= FORM_TYPE_OPTIONS.length - 1 && gesture.dx < 0;
        // 首尾边界阻尼：只给 25% 位移并快速衰减，明确"到头了"
        const raw = atStart || atEnd ? gesture.dx * 0.25 : gesture.dx;
        swipeTranslateX.setValue(raw * 0.6);
        // 色块跟手：左滑（dx<0）往右移到下一个 Tab
        const btnWidth = typeButtonWidthRef.current;
        if (btnWidth > 0) {
          const follow = index * btnWidth - gesture.dx * 0.6;
          const maxX = (FORM_TYPE_OPTIONS.length - 1) * btnWidth;
          indicatorTranslateX.setValue(Math.max(0, Math.min(maxX, follow)));
        }
      },
      onPanResponderRelease: (_evt, gesture) => {
        if (typeLockedRef.current || swipeAnimatingRef.current) {
          springBackSwipe();
          return;
        }
        const index = FORM_TYPE_OPTIONS.findIndex(option => option.value === typeRef.current);
        const canNext = index < FORM_TYPE_OPTIONS.length - 1;
        const canPrev = index > 0;
        const crossed = Math.abs(gesture.dx) >= 48 || Math.abs(gesture.vx) > 0.5;
        if (gesture.dx < 0 && canNext && crossed) {
          slideSwitchType(-1);
        } else if (gesture.dx > 0 && canPrev && crossed) {
          slideSwitchType(1);
        } else {
          springBackSwipe();
        }
      },
      onPanResponderTerminate: () => {
        springBackSwipe();
      },
    }),
  ).current;

  const handleCategoryLongPress = (category: Category) => {
    if (category.isDefault) {
      showError('系统默认分类不能删除');
      return;
    }
    setCategoryToDelete(category);
    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = async () => {
    if (!categoryToDelete) return;
    try {
      await nativeData.deleteCategory(categoryToDelete.id);
      showSuccess('分类删除成功');
      invalidateCache.categories();
      if (selectedCategory?.id === categoryToDelete.id) {
        setSelectedCategory(null);
      }
    } catch (error: any) {
      showError(error.message || '删除分类失败');
    } finally {
      setShowDeleteConfirm(false);
      setCategoryToDelete(null);
    }
  };

  const handleOtherClick = () => {
    setShowAddCategoryModal(true);
  };

  const handleAddCategorySuccess = () => {
    invalidateCache.categories();
  };

  const selectableAccounts = accounts.filter(
    account => account.isActive || account.id === editingBill?.accountId,
  );

  /** 转账/还款的目标账户候选：转账为全部启用账户，还款限定负债账户。 */
  const selectableTargetAccounts = selectableAccounts.filter(account =>
    type === 'repayment' ? account.kind === 'liability' : true,
  );

  /** 解析表单金额（柔光主题支持 + / − 计算表达式） */
  const resolveNumericAmount = (): { valid: boolean; value: number; error?: string } => {
    const trimmedAmount = amount.trim();
    if (!trimmedAmount) {
      return { valid: false, value: 0, error: '请输入有效的金额' };
    }
    if (isSoft && hasExpressionOperator(trimmedAmount)) {
      const evaluated = evaluateAmountExpression(trimmedAmount);
      if (!Number.isFinite(evaluated) || evaluated <= 0) {
        return { valid: false, value: 0, error: '请输入有效的金额' };
      }
      if (evaluated > 99_999_999.99) {
        return { valid: false, value: 0, error: '金额过大（上限 9999 万）' };
      }
      return { valid: true, value: evaluated };
    }
    const cleaned = isSoft ? trimmedAmount.replace(/[+-]$/, '') : trimmedAmount;
    const parsedAmount = Number(cleaned);
    if (!cleaned || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return { valid: false, value: 0, error: '请输入有效的金额' };
    }
    if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
      return { valid: false, value: 0, error: '金额最多两位小数' };
    }
    if (parsedAmount > 99_999_999.99) {
      return { valid: false, value: 0, error: '金额过大（上限 9999 万）' };
    }
    return { valid: true, value: parsedAmount };
  };

  /** 表单校验：金额合法且有上限；账户必填；非转账类必选分类；转账/还款必选双账户且源≠目标、还款目标为负债。 */
  const validateForm = () => {
    const resolved = resolveNumericAmount();
    if (!resolved.valid) {
      showError(resolved.error || '请输入有效的金额');
      return false;
    }
    if (isTransferLike) {
      if (!selectedAccountId) {
        showError('请选择源账户');
        return false;
      }
      if (!selectedTargetAccountId) {
        showError(type === 'repayment' ? '请选择还款的负债账户' : '请选择目标账户');
        return false;
      }
      if (selectedAccountId === selectedTargetAccountId) {
        showError('源账户与目标账户不能相同');
        return false;
      }
      const target = accounts.find(account => account.id === selectedTargetAccountId);
      if (type === 'repayment' && target && target.kind !== 'liability') {
        showError('还款的目标账户必须是负债账户（信用卡/花呗等）');
        return false;
      }
      return true;
    }
    // ⚠️ 账户是原生层的硬性入账前提：LedgerRepository.validateBillAccounts
    // 无条件要求 accountId（缺失即抛 "Transaction requires an account"）。
    // 此前只有转账分支校验账户，非转账分支"不选就不传"，于是每一笔普通支出
    // 都要先失败一次才能看到错误 —— 而错误提示来自 Toast，恰好在本页可见，
    // 用户看到的是一句英文。这里补上前端校验，把问题拦在提交之前。
    if (!selectedAccountId) {
      showError('请选择账户');
      return false;
    }
    if (!selectedCategory) {
      showError('请选择分类');
      return false;
    }
    return true;
  };

  const handleSave = async (continueAfterSave: boolean = false) => {
    if (!validateForm()) return;
    const numericAmount = resolveNumericAmount().value;
    try {
      setLoading(true);
      const amountMinor = Math.round(numericAmount * 100);
      const billData = {
        amountMinor,
        // 类型锁定的编辑（退款/手续费等）保留原类型，仅允许修改金额/备注/分类/账户
        type: editingTypeLocked ? editingBill!.type : type,
        description: description.trim() || null,
        occurredAt: selectedDate.toISOString(),
        // 转账/还款不计收支，不写分类
        ...(isTransferLike ? {} : { categoryId: selectedCategory!.id }),
        sourceType: editingBill?.sourceType || 'manual' as const,
        ...(isTransferLike
          ? { accountId: selectedAccountId, targetAccountId: selectedTargetAccountId }
          : selectedAccountId
            ? { accountId: selectedAccountId }
            : {}),
      };

      if (isEditing) {
        const updatedCategory = isTransferLike ? null : selectedCategory;
        await nativeData.updateBill(editingBill!.id, {
          ...billData,
          version: editingBill!.version,
        });
        invalidateCache.bills();
        if (isSoft) triggerSoftHaptic('success');
        playMagicSound('coin_drop');
        showSuccess('账单更新成功');
        if (updatedCategory) {
          try {
            const suggestion = await checkCategoryRuleSuggestion({
              bill: editingBill!,
              nextBillType: billData.type,
              nextCategoryId: updatedCategory.id,
            });
            if (suggestion) {
              Keyboard.dismiss();
              setRuleSuggestion(suggestion);
              setRuleSuggestionCategory(updatedCategory);
              return;
            }
          } catch (suggestionError) {
            console.warn('检查改分类自学习规则建议失败，跳过提示', suggestionError);
          }
        }
        navigation.goBack();
        return;
      }

      // 创建路径的完整收尾（P15 幂等键 + 缓存失效 + 提示 + 返回/再记）——
      // M8 查重命中后的弹窗确认路径复用同一份，避免两处漂移。
      const completeCreate = async () => {
        await nativeData.addBill({
          ...billData,
          clientRequestId: clientRequestIdRef.current,
        });
        invalidateCache.bills();
        if (isSoft) triggerSoftHaptic('success');
        playMagicSound('coin_drop');
        showSuccess('账单创建成功');
        if (continueAfterSave) {
          // 再记一笔：清空金额与备注，并刷新 P15 幂等键，避免下一笔误撞同键
          clientRequestIdRef.current = generateClientRequestId();
          setAmount('');
          setDescription('');
          setShowNoteEditor(false);
        } else {
          navigation.goBack();
        }
      };

      // M8：手动录入保存前查重（与 AI 提案同款「同日同额同向」判据，共享实现）——
      // 命中先弹确认，用户明确后再入账；查重失败保守放行（不阻塞保存）。
      // 转账/还款无收支方向语义，不参与查重。
      if (!isTransferLike) {
        let duplicates: string[] = [];
        try {
          const checkDate = selectedDate;
          const dateText = `${checkDate.getFullYear()}-${
            String(checkDate.getMonth() + 1).padStart(2, '0')
          }-${String(checkDate.getDate()).padStart(2, '0')}`;
          duplicates = await findDuplicateBills([{
            amount: numericAmount,
            type: type as 'income' | 'expense',
            date: dateText,
            description: description.trim(),
          }]);
        } catch (error) {
          console.warn('手动录入保存前查重失败，按无重复继续', error);
        }
        if (duplicates.length > 0) {
          pendingDuplicateActionRef.current = completeCreate;
          setDuplicateHint(duplicates.join('、'));
          setShowDuplicateConfirm(true);
          setLoading(false);
          return;
        }
      }
      await completeCreate();
    } catch (error: any) {
      showError(error.message || '操作失败');
    } finally {
      setLoading(false);
    }
  };

  /** M8 弹窗确认：执行暂存的完整创建流程（与直接保存同一错误处理）。 */
  const handleDuplicateConfirm = async () => {
    setShowDuplicateConfirm(false);
    const action = pendingDuplicateActionRef.current;
    pendingDuplicateActionRef.current = null;
    if (!action) return;
    setLoading(true);
    try {
      await action();
    } catch (error: any) {
      showError(error.message || '操作失败');
    } finally {
      setLoading(false);
    }
  };

  /** 改分类自学习弹窗确认：创建/更新规则并按需同步历史账单。 */
  const handleRuleLearningConfirm = async (applyToHistory: boolean) => {
    if (!ruleSuggestion || ruleLearningSaving) return;
    const activeSuggestion = ruleSuggestion;
    const categoryName =
      ruleSuggestionCategory?.name || activeSuggestion.categoryName || '该分类';
    const isUpdate = activeSuggestion.status === 'update';
    setRuleLearningSaving(true);
    try {
      const result = await applyLearnedCategoryRule(
        activeSuggestion,
        categoryName,
        applyToHistory,
      );
      setRuleSuggestion(null);
      setRuleSuggestionCategory(null);
      if (result.historyApplyFailed) {
        showSuccess(
          isUpdate
            ? '规则已更新，历史账单可稍后在规则页手动应用'
            : '已记住规则，历史账单可稍后在规则页手动应用',
        );
      } else if (applyToHistory && result.appliedCount > 0) {
        showSuccess(
          isUpdate
            ? `已更新规则，并同步更新 ${result.appliedCount} 笔历史账单`
            : `已记住规则，并同步更新 ${result.appliedCount} 笔历史账单`,
        );
      } else {
        showSuccess(
          isUpdate
            ? `已更新规则：以后「${activeSuggestion.merchant}」将自动归为「${categoryName}」`
            : `已记住：以后「${activeSuggestion.merchant}」将自动归为「${categoryName}」`,
        );
      }
      navigation.goBack();
    } catch (error: any) {
      showError(error?.message || '保存自动分类规则失败');
      setRuleSuggestion(null);
      setRuleSuggestionCategory(null);
      navigation.goBack();
    } finally {
      setRuleLearningSaving(false);
    }
  };

  /** 改分类自学习弹窗忽略：本会话内不再重复提示同一商户与分类组合。 */
  const handleRuleLearningDismiss = () => {
    if (ruleLearningSaving) return;
    if (ruleSuggestion) {
      dismissCategoryRuleSuggestion(ruleSuggestion.merchant, ruleSuggestion.categoryId);
    }
    setRuleSuggestion(null);
    setRuleSuggestionCategory(null);
    navigation.goBack();
  };


  const handleSwapTransferAccounts = () => {
    if (type === 'repayment') {
      const source = selectableAccounts.find(a => a.id === selectedAccountId);
      if (source && source.kind !== 'liability') {
        showError('还款的目标账户必须是负债账户（信用卡/花呗等）');
        return;
      }
    }
    const prevSource = selectedAccountId;
    setSelectedAccountId(selectedTargetAccountId);
    setSelectedTargetAccountId(prevSource);
  };

  const renderSharedModals = () => (
    <>
      {/* 账户选择弹窗：主账户 / 转账目标账户共用，按目标过滤候选 */}
      <Modal
        visible={accountPickerTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setAccountPickerTarget(null)}
      >
        <TouchableOpacity
          style={styles.accountModalOverlay}
          activeOpacity={1}
          onPress={() => setAccountPickerTarget(null)}
        >
          <View style={styles.accountModalCard}>
            <Text style={styles.accountModalTitle}>
              {accountPickerTarget === 'target'
                ? (type === 'repayment' ? '选择还款目标（限负债账户）' : '选择转入账户')
                : (isTransferLike ? '选择转出账户' : '选择账户')}
            </Text>
            <ScrollView style={styles.accountModalScroll}>
              {(accountPickerTarget === 'target'
                ? selectableTargetAccounts
                : selectableAccounts
              ).map(account => {
                const isSelected =
                  accountPickerTarget === 'target'
                    ? selectedTargetAccountId === account.id
                    : selectedAccountId === account.id;
                return (
                  <TouchableOpacity
                    key={account.id}
                    style={[
                      styles.accountModalItem,
                      isSelected && styles.accountModalItemSelected,
                    ]}
                    onPress={() => {
                      if (accountPickerTarget === 'target') {
                        setSelectedTargetAccountId(account.id);
                      } else {
                        setSelectedAccountId(account.id);
                      }
                      setAccountPickerTarget(null);
                    }}
                  >
                    <AccountIcon
                      icon={account.icon}
                      name={account.name}
                      subtype={account.subtype}
                      size={26}
                    />
                    <View style={styles.accountModalItemText}>
                      <Text style={styles.accountModalItemName} numberOfLines={1}>
                        {account.name}
                      </Text>
                      <Text style={styles.accountModalItemKind}>
                        {account.kind === 'liability' ? '负债' : '资产'}
                      </Text>
                    </View>
                    {isSelected ? (
                      <Check size={18} color={styles._colors.primary} />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
              {accountPickerTarget === 'target' && selectableTargetAccounts.length === 0 ? (
                <Text style={styles.accountModalEmpty}>
                  没有可用的负债账户。请先在「账户管理」添加信用卡或消费信贷账户。
                </Text>
              ) : null}
            </ScrollView>
            <TouchableOpacity
              style={styles.accountModalCancel}
              onPress={() => setAccountPickerTarget(null)}
            >
              <Text style={styles.accountModalCancelText}>取消</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <AddCategoryModal
        visible={showAddCategoryModal}
        onClose={() => setShowAddCategoryModal(false)}
        onSuccess={handleAddCategorySuccess}
        billType={type === 'income' ? 'income' : 'expense'}
      />

      <ConfirmModal
        visible={showDeleteConfirm}
        title="删除分类"
        message={`确定要删除分类"${categoryToDelete?.name}"吗？`}
        confirmText="删除"
        cancelText="取消"
        onConfirm={handleConfirmDelete}
        onCancel={() => { setShowDeleteConfirm(false); setCategoryToDelete(null); }}
      />
      {/* M8：疑似重复二次确认（命中"同日同额同向"既有账单时先弹） */}
      <ConfirmModal
        visible={showDuplicateConfirm}
        title="疑似重复"
        message={`当日已有同金额同方向的账单：${duplicateHint}，确定仍要入账吗？`}
        confirmText="仍要入账"
        cancelText="取消"
        onConfirm={handleDuplicateConfirm}
        onCancel={() => {
          setShowDuplicateConfirm(false);
          pendingDuplicateActionRef.current = null;
        }}
      />
      {/* 改分类一键生成规则自学习 */}
      <CategoryRuleLearningModal
        visible={ruleSuggestion !== null}
        suggestion={ruleSuggestion}
        categoryName={ruleSuggestionCategory?.name || ruleSuggestion?.categoryName || ''}
        categoryIcon={ruleSuggestionCategory?.icon}
        submitting={ruleLearningSaving}
        onConfirm={handleRuleLearningConfirm}
        onDismiss={handleRuleLearningDismiss}
      />
    </>
  );

  if (isSoft) {
    return (
      <SoftCreateBillLayout
        navigation={navigation}
        bottomInset={insets.bottom}
        sheetDragY={sheetDragY}
        sheetDismissResponder={sheetDismissResponder}
        typeSwipeResponder={typeSwipeResponder}
        type={type}
        editingTypeLocked={editingTypeLocked}
        onSelectType={handleTypeChange}
        amount={amount}
        onChangeAmount={setAmount}
        description={description}
        onChangeDescription={setDescription}
        showNoteEditor={showNoteEditor}
        onChangeNoteEditor={setShowNoteEditor}
        showDatePicker={showDatePicker}
        onChangeDatePicker={setShowDatePicker}
        selectedDate={selectedDate}
        onChangeDate={setSelectedDate}
        selectableAccounts={selectableAccounts}
        selectedSourceAccountId={selectedAccountId}
        selectedTargetAccountId={selectedTargetAccountId}
        onOpenAccountPicker={setAccountPickerTarget}
        onSwapTransferAccounts={handleSwapTransferAccounts}
        categoryList={buildCategoryList(categories)}
        selectedCategory={selectedCategory}
        onSelectCategory={setSelectedCategory}
        expandedCategoryId={expandedBillCategoryId}
        onChangeExpandedCategory={setExpandedBillCategoryId}
        onLongPressCategory={handleCategoryLongPress}
        onOpenAddCategory={handleOtherClick}
        swipeOpacity={swipeOpacity}
        swipeTranslateX={swipeTranslateX}
        isEditing={isEditing}
        loading={loading}
        onSave={() => { void handleSave(false); }}
        onSaveAndContinue={() => { void handleSave(true); }}
        modals={renderSharedModals()}
      />
    );
  }

  return (
    <View style={styles.container} {...typeSwipeResponder.panHandlers}>
      {/* 类型栏固定不随滑动移动；内部色块指示器跟手滑动 */}
      <View style={styles.typeSelector}>
        {/* 内层按钮行：onLayout 测到的是纯按钮区宽度，色块定位与之一一对应 */}
        <View
          style={styles.typeRow}
          onLayout={event => setTypeRowWidth(event.nativeEvent.layout.width)}
        >
          {typeButtonWidth > 0 ? (
            <Animated.View
              style={[
                styles.typeIndicator,
                {
                  width: typeButtonWidth,
                  transform: [{ translateX: indicatorTranslateX }],
                },
                type === 'expense' && styles.typeIndicatorExpense,
                type === 'income' && styles.typeIndicatorIncome,
                type === 'transfer' && styles.typeIndicatorTransfer,
                type === 'repayment' && styles.typeIndicatorRepayment,
              ]}
            />
          ) : null}
          {FORM_TYPE_OPTIONS.map(option => (
            <TouchableOpacity
              key={option.value}
              disabled={editingTypeLocked}
              style={styles.typeButton}
              onPress={() => handleTypeChange(option.value)}
            >
              <Text style={[styles.typeButtonText, type === option.value && styles.typeButtonTextActive]}>
                {option.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      {editingTypeLocked && (
        <Text style={styles.typeLockHint}>
          退款/手续费类型不可更改（仅可修改金额、备注、分类、账户）；如需变更类型请删除后重新记账。
        </Text>
      )}

      <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false}>
        <Animated.View
          style={[
            styles.content,
            {
              opacity: swipeOpacity,
              transform: [{ translateX: swipeTranslateX }],
            },
          ]}
        >

          {/* 金额 + 备注合并卡片：金额大字在上，备注输入紧随其下 */}
          <View style={styles.amountCard}>
            <View style={styles.amountRow}>
              <Text style={styles.currencySymbol}>¥</Text>
              <TextInput
                style={styles.amountInput}
                value={amount}
                onChangeText={setAmount}
                placeholder="0.00"
                keyboardType="decimal-pad"
                placeholderTextColor={styles._colors.textTertiary}
              />
            </View>
            <View style={styles.amountDivider} />
            <TextInput
              style={styles.noteInput}
              value={description}
              onChangeText={setDescription}
              placeholder="添加备注..."
              placeholderTextColor={styles._colors.textTertiary}
            />
          </View>

          {/* 账户选择：弹窗选择（不再平铺全部账户） */}
          {selectableAccounts.length === 0 ? (
            <TouchableOpacity
              style={styles.accountPickerRow}
              onPress={() => navigation.navigate('Accounts')}
            >
              <Text style={styles.accountPickerPlaceholder}>尚未创建账户，点此去添加</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={styles.accountPickerRow}
              onPress={() => setAccountPickerTarget('source')}
            >
              {(() => {
                const selected = selectableAccounts.find(a => a.id === selectedAccountId);
                return selected ? (
                  <>
                    <AccountIcon
                      icon={selected.icon}
                      name={selected.name}
                      subtype={selected.subtype}
                      size={22}
                    />
                    <Text style={styles.accountPickerValue} numberOfLines={1}>
                      {accountDisplayName(selected.name, resolveAccountIcon(selected.icon, selected.name))}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.accountPickerPlaceholder}>
                    {isTransferLike ? '选择转出账户' : '选择账户'}
                  </Text>
                );
              })()}
              <ChevronDown size={18} color={styles._colors.textSecondary} />
            </TouchableOpacity>
          )}

          {/* 目标账户（转账/还款双账户，还款限负债账户） */}
          {isTransferLike ? (
            <TouchableOpacity
              style={styles.accountPickerRow}
              onPress={() => setAccountPickerTarget('target')}
            >
              {(() => {
                const selected = selectableAccounts.find(a => a.id === selectedTargetAccountId);
                return selected ? (
                  <>
                    <AccountIcon
                      icon={selected.icon}
                      name={selected.name}
                      subtype={selected.subtype}
                      size={22}
                    />
                    <Text style={styles.accountPickerValue} numberOfLines={1}>
                      {accountDisplayName(selected.name, resolveAccountIcon(selected.icon, selected.name))}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.accountPickerPlaceholder}>
                    {type === 'repayment' ? '选择还款目标（限负债账户）' : '选择转入账户'}
                  </Text>
                );
              })()}
              <ChevronDown size={18} color={styles._colors.textSecondary} />
            </TouchableOpacity>
          ) : null}

          {/* 分类选择（转账/还款不计收支，无分类） */}
          {!isTransferLike && (
          <View style={styles.formGroup}>
            {(() => {
              const allCats = buildCategoryList(categories);
              const topLevel = allCats.filter(cat => !cat.parentId);
              const rows = [];
              for (let i = 0; i < topLevel.length; i += 4) {
                rows.push(topLevel.slice(i, i + 4));
              }
              return rows.map((rowCats, rowIndex) => (
                <View key={`cat-row-${rowIndex}`} style={styles.categoryRowGrid}>
                  {rowCats.map((category) => {
                    const children = allCats.filter(cat => cat.parentId === category.id);
                    const childSelected = children.some(cat => cat.id === selectedCategory?.id);
                    const topLevelSelected =
                      selectedCategory?.id === category.id || childSelected;
                    const expanded = expandedBillCategoryId === category.id;
                    return (
                      <TouchableOpacity
                        key={category.id}
                        style={[styles.categoryItem, topLevelSelected && styles.categoryItemSelected]}
                        onPress={() => {
                          // 点击顶级分类:若其子分类已被选中,再次点击顶级会取消子分类
                          // 并使用顶级分类;否则按原逻辑展开/收起子分类面板。
                          setSelectedCategory(category);
                          if (children.length > 0) {
                            if (expanded) {
                              setExpandedBillCategoryId(null);
                            } else if (childSelected) {
                              // 取消子分类,使用顶级分类;保持面板关闭
                              setExpandedBillCategoryId(null);
                            } else {
                              setExpandedBillCategoryId(category.id);
                            }
                          } else {
                            setExpandedBillCategoryId(null);
                          }
                        }}
                        onLongPress={() => handleCategoryLongPress(category)}
                        delayLongPress={500}
                      >
                        <CategoryIcon icon={category.icon} size={24} emojiStyle={styles.categoryIcon} />
                        <Text
                          style={[styles.categoryName, topLevelSelected && styles.categoryNameSelected]}
                        >
                          {category.name}
                          {children.length > 0 ? (expanded ? ' ▾' : ' ›') : ''}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  {rowIndex === rows.length - 1 ? (
                    <TouchableOpacity
                      style={styles.categoryItem}
                      onPress={handleOtherClick}
                    >
                      <Text style={styles.categoryIcon}>➕</Text>
                      <Text style={styles.categoryName}>其他</Text>
                    </TouchableOpacity>
                  ) : null}
                  {expandedBillCategoryId &&
                  rowCats.some(cat => cat.id === expandedBillCategoryId) ? (
                    <View style={styles.childChipArea}>
                      {sortCategoryChildren(
                        allCats.filter(cat => cat.parentId === expandedBillCategoryId),
                      ).map((child) => (
                          <TouchableOpacity
                            key={child.id}
                            style={[
                              styles.childChip,
                              selectedCategory?.id === child.id && styles.childChipSelected,
                            ]}
                            onPress={() => {
                              // 选中子分类后保持子分类面板展开,只有点击顶级分类才收起
                              setSelectedCategory(child);
                            }}
                          >
                            <Text style={styles.childChipText}>{child.name}</Text>
                          </TouchableOpacity>
                        ))}
                    </View>
                  ) : null}
                </View>
              ));
            })()}
          </View>
          )}
        </Animated.View>
      </ScrollView>

      {/* 底部操作按钮 */}
      <View style={styles.bottomActions}>
        <TouchableOpacity style={styles.cancelButton} onPress={() => navigation.goBack()} activeOpacity={0.8}>
          <Text style={styles.cancelButtonText}>取消</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.saveButton} onPress={() => { void handleSave(false); }} disabled={loading} activeOpacity={0.8}>
          {/* 文案此前写"下一步"，但 handleSave 没有任何后续步骤：直接提交并 goBack。
            与行为不符的按钮会让人以为还有一屏内容。 */}
          <Text style={styles.saveButtonText}>{isEditing ? '更新账单' : '保存'}</Text>
        </TouchableOpacity>
      </View>

      {/* Toast 已提升为全局单例（ToastProvider），此处不再重复渲染 ——
          否则本页面与全局 Toast 会同时显示同一条提示。 */}

      {renderSharedModals()}
    </View>
  );
};

export default CreateBillScreen;
