/**
 * Dashboard 首页 - 轻量化 Neo-Brutalism 风格
 * 保留暖白、积木色块与偏移阴影，集中强调本月支出和近期交易。
 * 近期交易按天分组展示；预算与目标卡片默认隐藏，由「设置 → 显示」开关控制。
 */
import React, { useCallback, useMemo, useState } from 'react';
import {
  Image,
  ImageBackground,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import {
  Bell,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  Inbox,
  PieChart as PieChartIcon,
  Search,
  Sparkles,
  Zap,
} from 'lucide-react-native';
import {
  HogwartsStarDivider,
  HogwartsWaxSeal,
  QueryErrorBanner,
  SoftGradient,
} from '../../components/ui';
import { DashboardSkeleton } from '../../components/skeleton';
import HogwartsIcon from '../../components/icons/HogwartsIcon';
import { HOGWARTS_HOUSES, HOGWARTS_IMAGES } from '../../constants/hogwartsAssets';
import {
  useBudgetProgress,
  useDashboard,
  useFinancialGoals,
  useRefreshControlProps,
  useStyles,
} from '../../hooks';
import { useDisplayPreferences, useTheme } from '../../providers';
import { nativeData, nativeRecognition } from '../../native';
import { formatCurrency } from '../../utils/format';
import { getBudgetStatusColor } from '../../constants/app';
import {
  groupBillsByDay,
  limitBillDayGroups,
  reconcileDayGroupsWithDailyTrends,
} from '../../utils/billGroups';
import { CACHE_TIME, GC_TIME, QUERY_KEYS } from '../../lib/queryClient';
import type {
  Account,
  Bill,
  BudgetProgress,
  Category,
  FinancialGoal,
} from '../../native';
import {
  DayTradeGroup,
  ProgressCardCarousel,
  RecognitionPermissionBanner,
  type ProgressCardItem,
} from './components';
import { createStyles } from './DashboardScreen.styles';

interface GoalProgress extends FinancialGoal {
  progress: number;
  isCompleted: boolean;
}

export interface DashboardScreenProps {
  onSelectTab?: (tab: string) => void;
}

export default function DashboardScreen({ onSelectTab }: DashboardScreenProps = {}) {
  const navigation = useNavigation();
  const styles = useStyles(createStyles);
  const refreshControlProps = useRefreshControlProps();
  const { colors, isSoft, isDark, isHogwarts, hogwartsHouse, playMagicSound } = useTheme();
  const [hideAmounts, setHideAmounts] = useState(false);
  const activeHouseMeta = HOGWARTS_HOUSES[hogwartsHouse] ?? HOGWARTS_HOUSES.classic;
  // 预算与目标卡片默认关闭；偏好读取完成后才允许发起预算/目标请求
  const {
    showDashboardBudget,
    isLoaded: isDisplayPrefsLoaded,
  } = useDisplayPreferences();
  const budgetEnabled = isDisplayPrefsLoaded && showDashboardBudget;
  const {
    recentBills,
    statistics,
    hasMoreRecentBills: dashboardHasMoreRecentBills,
    monthIncome,
    monthExpense,
    monthBalance,
    isLoading,
    isFetching,
    isError: isDashboardError,
    error: dashboardError,
    refetch,
  } = useDashboard();

  const { data: categories = [] } = useQuery({
    queryKey: QUERY_KEYS.categories.all,
    queryFn: () => nativeData.getCategories(),
    staleTime: CACHE_TIME.CATEGORIES,
    gcTime: GC_TIME.DEFAULT,
  });

  const { data: accounts = [], refetch: refetchAccounts } = useQuery({
    queryKey: QUERY_KEYS.accountsList,
    queryFn: () => nativeData.getAccounts(),
    staleTime: CACHE_TIME.CATEGORIES,
    gcTime: GC_TIME.DEFAULT,
  });

  /** 待确认笔数：与 ReviewScreen 共享同一 queryKey/缓存；桥接失败时
   *  data 为 undefined → count=0 不渲染横幅（失败静默，不打断首页主信息）。 */
  const { data: recognitionStatus } = useQuery({
    queryKey: QUERY_KEYS.recognition.status,
    queryFn: () => nativeRecognition.getRecognitionStatus(),
    staleTime: 30 * 1000,
    gcTime: GC_TIME.DEFAULT,
  });
  const pendingCount = recognitionStatus?.pendingCount ?? 0;
  const categoryById = useMemo(
    () =>
      new Map<string, Category>(
        categories.map(category => [category.id, category]),
      ),
    [categories],
  );
  const accountById = useMemo(
    () =>
      new Map<string, Account>(
        accounts.map(account => [account.id, account]),
      ),
    [accounts],
  );

  const {
    budgetProgress: budgetProgressData,
    isLoading: isBudgetsLoading,
    isError: isBudgetsError,
    error: budgetsError,
    refetch: refetchBudgets,
  } = useBudgetProgress(budgetEnabled);

  const {
    financialGoals,
    isLoading: isGoalsLoading,
    isError: isGoalsError,
    error: goalsError,
    refetch: refetchGoals,
  } = useFinancialGoals(budgetEnabled);

  // 目标进度是展示派生值，保留在屏幕侧计算（与原先 queryFn 内联映射等价）。
  const goalProgressData: GoalProgress[] = useMemo(
    () =>
      financialGoals.map(goal => {
        const progress =
          goal.targetAmountMinor === 0
            ? 0
            : (goal.currentAmountMinor / goal.targetAmountMinor) * 100;
        return {
          ...goal,
          progress,
          isCompleted: goal.currentAmountMinor >= goal.targetAmountMinor,
        };
      }),
    [financialGoals],
  );

  const progressCards: ProgressCardItem[] = useMemo(() => {
    const cards: ProgressCardItem[] = [];

    (budgetProgressData ?? [])
      .filter((b: BudgetProgress) => b.isPeriodActive !== false)
      .forEach((b: BudgetProgress) => {
        cards.push({
          id: `budget-${b.id}`,
          type: 'budget',
          title: b.name,
          icon: '📊',
          progress: b.progress * 100,
          currentAmount: b.spentMinor / 100,
          totalAmount: b.amountMinor / 100,
          color: getBudgetStatusColor(b.isOverBudget, b.needsAlert, colors),
          percent: b.progressPct,
          periodLabel: b.periodLabel,
          labelLeft: `已用 ${formatCurrency(b.spentMinor / 100)}`,
          labelRight: `剩余 ${formatCurrency(Math.max(0, b.remainingMinor / 100))}`,
        });
      });

    (goalProgressData ?? [])
      .filter(g => !g.isCompleted)
      .forEach(g => {
        cards.push({
          id: `goal-${g.id}`,
          type: 'goal',
          title: g.name,
          icon: '🎯',
          progress: g.progress,
          currentAmount: g.currentAmountMinor / 100,
          totalAmount: g.targetAmountMinor / 100,
          color: colors.success,
          percent: Math.round(g.progress),
          labelLeft: `已存 ¥${(g.currentAmountMinor / 100).toLocaleString()}`,
          labelRight: `目标 ¥${(g.targetAmountMinor / 100).toLocaleString()}`,
        });
      });

    return cards;
  }, [budgetProgressData, goalProgressData, colors]);

  const hasAnyBudgetOrGoal =
    (budgetProgressData?.length ?? 0) > 0 || (goalProgressData?.length ?? 0) > 0;

  // 按本地日期分组（30 条原始数据 → 最多 4 个完整日组 / 12 笔）。
  // limit 30 只截断明细，日小计改用原生 dailyTrends 全量覆盖，避免单日超 30 笔时
  // 「支出/收入」小计静默偏小；日组被截断或拉取本身还有更早账单时保留「查看更早」入口。
  const {
    groups: recentDayGroups,
    hasMore: hasMoreRecentBills,
  } = useMemo(() => {
    const reconciled = reconcileDayGroupsWithDailyTrends(
      groupBillsByDay(recentBills),
      statistics?.dailyTrends,
    );
    const limited = limitBillDayGroups(reconciled);
    return {
      groups: limited.groups,
      hasMore: limited.hasMore || dashboardHasMoreRecentBills,
    };
  }, [recentBills, statistics, dashboardHasMoreRecentBills]);

  const currentDate = new Date();
  const monthName = isHogwarts
    ? `${currentDate.getMonth() + 1}月账卷`
    : `${currentDate.getMonth() + 1}月账本`;
  const yearName = isHogwarts
    ? `${currentDate.getFullYear()} · ${activeHouseMeta.label}`
    : `${currentDate.getFullYear()}`;

  const onRefresh = useCallback(async () => {
    const tasks: Promise<unknown>[] = [refetch(), refetchAccounts()];
    // 预算卡片关闭时不触发预算/目标请求，避免无谓的原生桥接开销
    if (budgetEnabled) {
      tasks.push(refetchBudgets(), refetchGoals());
    }
    await Promise.all(tasks);
  }, [refetch, refetchAccounts, refetchBudgets, refetchGoals, budgetEnabled]);

  const handleAddBill = () => {
    playMagicSound('quill');
    navigation.navigate('CreateBill' as never);
  };

  const handleViewAllBills = () => {
    navigation.navigate('AllBills');
  };

  const handleViewExpense = () => {
    navigation.navigate('AllBills', { initialFilter: 'expense' });
  };

  const handleViewIncome = () => {
    navigation.navigate('AllBills', { initialFilter: 'income' });
  };

  const handleViewBillDetail = (bill: Bill) => {
    navigation.navigate({
      name: 'BillDetail',
      params: { billId: bill.id },
    } as never);
  };

  const embeddedBudgetCard = isSoft && budgetEnabled
    ? progressCards.find(card => card.type === 'budget') ?? null
    : null;
  const remainingProgressCards = embeddedBudgetCard
    ? progressCards.filter(card => card.id !== embeddedBudgetCard.id)
    : progressCards;

  const formattedExpenseParts = useMemo(() => {
    const abs = Math.abs(monthExpense);
    const fixed = abs.toLocaleString('zh-CN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const [intPart, decPart] = fixed.split('.');
    return { sign: monthExpense < 0 ? '-' : '', intPart, decPart };
  }, [monthExpense]);

  if (isLoading) {
    return <DashboardSkeleton showBudgetCard={budgetEnabled} />;
  }

  return (
    <View style={styles.screenRoot}>
      {isHogwarts && !isDark ? (
        <View pointerEvents="none" style={styles.parchmentBackdrop}>
          <Image
            source={HOGWARTS_IMAGES.parchmentTexture}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
        </View>
      ) : null}
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl {...refreshControlProps} refreshing={isFetching} onRefresh={onRefresh} />
        }
        showsVerticalScrollIndicator={false}
      >
        {isSoft ? (
          <View style={styles.softHeader}>
            <View>
              <Text style={styles.softHeaderTitle}>{monthName}</Text>
              <Text style={styles.softHeaderSubtitle}>{yearName}年</Text>
            </View>
            <View style={styles.softHeaderActions}>
              <TouchableOpacity
                style={styles.softIconButton}
                onPress={handleViewAllBills}
                activeOpacity={0.75}
                accessibilityLabel="搜索账单"
                accessibilityRole="button"
              >
                <Search size={20} color={colors.textSecondary} strokeWidth={2} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.softIconButton}
                onPress={() => navigation.navigate('Review' as never)}
                activeOpacity={0.75}
                accessibilityLabel={pendingCount > 0 ? `${pendingCount} 笔交易待确认` : '待确认中心'}
                accessibilityRole="button"
              >
                <Bell size={20} color={colors.textSecondary} strokeWidth={2} />
                {pendingCount > 0 ? <View style={styles.softBellDot} /> : null}
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.header}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.headerTitle}>{monthName}</Text>
              <Text style={styles.headerSubtitle}>{yearName}</Text>
            </View>
            {isHogwarts ? (
              <Image
                source={activeHouseMeta.crest}
                style={styles.headerCrest}
                resizeMode="cover"
              />
            ) : null}
          </View>
        )}

      <RecognitionPermissionBanner />

      {/* 主查询失败：顶部警示条 + 重试；失败时不再渲染「暂无交易」空态，
          避免把故障伪装成"没记账" */}
      <QueryErrorBanner
        error={isDashboardError ? dashboardError : null}
        title="首页数据加载失败"
        hint="这不代表你没有账目记录"
        onRetry={onRefresh}
        style={styles.errorBanner}
      />

      {isSoft ? (
        <>
          {/* 柔光 Hero 主卡：渐变底 + 金额主视觉 + 收入/结余 + 内嵌预算条 */}
          <SoftGradient
            glow
            colors={[colors.gradientPrimaryStart, colors.primary, colors.gradientPrimaryEnd]}
            style={styles.softHeroCard}
          >
            <View style={styles.softHeroTopRow}>
              <View style={styles.softHeroLabelGroup}>
                <Text style={styles.softHeroLabel}>本月支出</Text>
                <TouchableOpacity
                  onPress={() => setHideAmounts(v => !v)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityLabel={hideAmounts ? '显示金额' : '隐藏金额'}
                  accessibilityRole="button"
                >
                  {hideAmounts ? (
                    <EyeOff size={15} color="rgba(255,255,255,0.8)" strokeWidth={2} />
                  ) : (
                    <Eye size={15} color="rgba(255,255,255,0.8)" strokeWidth={2} />
                  )}
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                style={styles.softHeroPillLink}
                onPress={handleViewExpense}
                activeOpacity={0.8}
                accessibilityLabel="查看支出明细"
                accessibilityRole="button"
              >
                <Text style={styles.softHeroPillText}>明细</Text>
                <ChevronRight size={13} color="rgba(255,255,255,0.9)" strokeWidth={2.4} />
              </TouchableOpacity>
            </View>

            <Text
              style={styles.softHeroAmount}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.65}
            >
              {hideAmounts ? (
                <>
                  <Text style={styles.softHeroCurrency}>¥ </Text>
                  ••••
                </>
              ) : (
                <>
                  {formattedExpenseParts.sign}
                  <Text style={styles.softHeroCurrency}>¥</Text>
                  {formattedExpenseParts.intPart}
                  <Text style={styles.softHeroDecimal}>.{formattedExpenseParts.decPart}</Text>
                </>
              )}
            </Text>

            <View style={styles.softHeroStats}>
              <TouchableOpacity
                style={styles.softHeroStatItem}
                onPress={handleViewIncome}
                activeOpacity={0.75}
                accessibilityLabel={`本月收入 ${formatCurrency(monthIncome)}`}
                accessibilityRole="button"
              >
                <Text style={styles.softHeroStatLabel}>收入</Text>
                <Text style={styles.softHeroStatValue} numberOfLines={1}>
                  {hideAmounts ? '••••' : formatCurrency(monthIncome)}
                </Text>
              </TouchableOpacity>
              <View style={styles.softHeroStatDivider} />
              <View style={styles.softHeroStatItem}>
                <Text style={styles.softHeroStatLabel}>结余</Text>
                <Text style={styles.softHeroStatValue} numberOfLines={1}>
                  {hideAmounts ? '••••' : formatCurrency(monthBalance)}
                </Text>
              </View>
            </View>

            {embeddedBudgetCard ? (
              <TouchableOpacity
                style={styles.softHeroBudget}
                onPress={() => navigation.navigate('Budgets' as never)}
                activeOpacity={0.85}
              >
                <View style={styles.softHeroBudgetRow}>
                  <Text style={styles.softHeroBudgetText} numberOfLines={1}>
                    {embeddedBudgetCard.title} ·{' '}
                    <Text style={styles.softHeroBudgetBold}>
                      {embeddedBudgetCard.percent ?? Math.round(embeddedBudgetCard.progress)}%
                    </Text>
                  </Text>
                  <Text style={styles.softHeroBudgetText} numberOfLines={1}>
                    {hideAmounts ? '••' : embeddedBudgetCard.labelRight}
                  </Text>
                </View>
                <View style={styles.softHeroBudgetTrack}>
                  <View
                    style={[
                      styles.softHeroBudgetFill,
                      { width: `${Math.min(100, Math.max(0, embeddedBudgetCard.progress))}%` },
                    ]}
                  />
                </View>
              </TouchableOpacity>
            ) : null}
          </SoftGradient>

          {/* 柔光待确认暖色提示卡 */}
          {pendingCount > 0 ? (
            <TouchableOpacity
              style={styles.softPendingCard}
              onPress={() => navigation.navigate('Review' as never)}
              activeOpacity={0.85}
              accessibilityLabel={`${pendingCount} 笔交易待确认，点击前往处理`}
              accessibilityRole="button"
            >
              <View style={styles.softPendingIconBox}>
                <Inbox size={20} color={colors.warning} strokeWidth={2} />
                <View style={styles.softPendingCountBadge}>
                  <Text style={styles.softPendingCountText}>{pendingCount}</Text>
                </View>
              </View>
              <View style={styles.softPendingBody}>
                <Text style={styles.softPendingTitle}>{pendingCount} 笔交易待确认</Text>
                <Text style={styles.softPendingSub} numberOfLines={1}>
                  账户不明或疑似重复，确认后才会入账
                </Text>
              </View>
              <ChevronRight size={18} color={colors.textQuaternary} strokeWidth={2} />
            </TouchableOpacity>
          ) : null}

          {/* 柔光 4 快捷入口 */}
          <View style={styles.softQuickRow}>
            {[
              {
                key: 'import',
                label: '导入账单',
                color: isDark ? '#38BDF8' : '#0EA5E9',
                Icon: Download,
                onPress: () => navigation.navigate('Import' as never),
              },
              {
                key: 'ai',
                label: 'AI 记账',
                color: isDark ? '#A78BFA' : '#8B5CF6',
                Icon: Sparkles,
                onPress: () => (onSelectTab ? onSelectTab('ai') : navigation.navigate('AIChat' as never)),
              },
              {
                key: 'budget',
                label: '预算',
                color: isDark ? '#FBBF24' : '#F59E0B',
                Icon: PieChartIcon,
                onPress: () => navigation.navigate('Budgets' as never),
              },
              {
                key: 'auto',
                label: '自动记账',
                color: isDark ? '#34D399' : '#10B981',
                Icon: Zap,
                onPress: () => navigation.navigate('AutoBookkeeping' as never),
              },
            ].map(({ key, label, color, Icon, onPress }) => (
              <TouchableOpacity
                key={key}
                style={styles.softQuickItem}
                onPress={onPress}
                activeOpacity={0.78}
                accessibilityRole="button"
                accessibilityLabel={label}
              >
                <View style={styles.softQuickIconBox}>
                  <Icon size={22} color={color} strokeWidth={2} />
                </View>
                <Text style={styles.softQuickLabel}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      ) : (
        <>
          {/* 待确认入口：有待确认卡时才出现，0 笔不占位 */}
          {pendingCount > 0 ? (
            <TouchableOpacity
              style={styles.pendingBanner}
              onPress={() => {
                playMagicSound('chime');
                navigation.navigate('Review' as never);
              }}
              activeOpacity={0.8}
              accessibilityLabel={`${pendingCount} 笔交易待确认，点击前往处理`}
              accessibilityRole="button"
            >
              {isHogwarts ? (
                <View style={styles.pendingOwlWrap}>
                  <HogwartsIcon name="smartphone" size={20} color={colors.primary} />
                </View>
              ) : null}
              <View style={styles.pendingBadge}>
                <Text style={styles.pendingBadgeText}>{pendingCount}</Text>
              </View>
              <Text style={styles.pendingText}>
                {isHogwarts ? '猫头鹰信箱 · 待确认交易' : '有待确认的交易'}
              </Text>
              <Text style={styles.pendingAction}>去处理 →</Text>
            </TouchableOpacity>
          ) : null}

          <View style={styles.overviewCard}>
            {isHogwarts ? (
              <ImageBackground
                source={isDark ? HOGWARTS_IMAGES.heroDark : HOGWARTS_IMAGES.heroLight}
                style={styles.overviewContent}
                imageStyle={styles.heroImage}
                resizeMode="cover"
              >
                <View
                  pointerEvents="none"
                  style={[
                    styles.heroHouseWash,
                    {
                      backgroundColor: isDark
                        ? activeHouseMeta.heroWashDark
                        : activeHouseMeta.heroWashLight,
                    },
                  ]}
                />
                <View style={styles.overviewLabelRow}>
                  <View style={styles.heroLabelGroup}>
                    <View style={styles.heroHousePill}>
                      <Text style={styles.heroHousePillText}>
                        {activeHouseMeta.enBadge}
                      </Text>
                    </View>
                    <Text style={styles.overviewLabel}>本月支出</Text>
                  </View>
                  <TouchableOpacity
                    onPress={handleViewExpense}
                    activeOpacity={0.75}
                    accessibilityLabel="查看支出明细"
                    accessibilityRole="button"
                  >
                    <Text style={styles.overviewLink}>支出明细 →</Text>
                  </TouchableOpacity>
                </View>
                <View style={styles.overviewBalanceRow}>
                  <Text
                    style={[styles.overviewBalance, styles.overviewBalanceFlex]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.6}
                  >
                    {formatCurrency(monthExpense)}
                  </Text>
                  <HogwartsWaxSeal size={40} style={styles.heroWaxSeal} />
                </View>

                <View style={styles.overviewDivider} />

                <View style={styles.overviewStats}>
                  <TouchableOpacity
                    style={styles.statBlock}
                    onPress={handleViewIncome}
                    activeOpacity={0.75}
                    accessibilityLabel={`本月收入 ${formatCurrency(monthIncome)}`}
                    accessibilityRole="button"
                  >
                    <Text style={styles.statLabel}>本月收入</Text>
                    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                      {formatCurrency(monthIncome)}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.statDivider} />
                  <View style={styles.statBlock}>
                    <Text style={styles.statLabel}>本月结余</Text>
                    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                      {formatCurrency(monthBalance)}
                    </Text>
                  </View>
                </View>
              </ImageBackground>
            ) : (
              <View style={styles.overviewContent}>
                <View style={styles.overviewLabelRow}>
                  <Text style={styles.overviewLabel}>本月支出</Text>
                  <TouchableOpacity
                    onPress={handleViewExpense}
                    activeOpacity={0.75}
                    accessibilityLabel="查看支出明细"
                    accessibilityRole="button"
                  >
                    <Text style={styles.overviewLink}>支出明细 →</Text>
                  </TouchableOpacity>
                </View>
                <Text
                  style={styles.overviewBalance}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {formatCurrency(monthExpense)}
                </Text>

                <View style={styles.overviewDivider} />

                <View style={styles.overviewStats}>
                  <TouchableOpacity
                    style={styles.statBlock}
                    onPress={handleViewIncome}
                    activeOpacity={0.75}
                    accessibilityLabel={`本月收入 ${formatCurrency(monthIncome)}`}
                    accessibilityRole="button"
                  >
                    <Text style={styles.statLabel}>本月收入</Text>
                    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                      {formatCurrency(monthIncome)}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.statDivider} />
                  <View style={styles.statBlock}>
                    <Text style={styles.statLabel}>本月结余</Text>
                    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                      {formatCurrency(monthBalance)}
                    </Text>
                  </View>
                </View>
              </View>
            )}
          </View>
        </>
      )}

      {/* 预算与目标：默认隐藏，仅在「设置 → 显示」开启后渲染并请求数据 */}
      {budgetEnabled ? (
        remainingProgressCards.length > 0 ? (
          <ProgressCardCarousel
            cards={remainingProgressCards}
            styles={styles}
            colors={colors}
          />
        ) : embeddedBudgetCard ? null : isBudgetsError || isGoalsError ? (
          <QueryErrorBanner
            error={budgetsError ?? goalsError}
            title="预算与目标加载失败"
            onRetry={() => {
              refetchBudgets();
              refetchGoals();
            }}
            style={styles.errorBanner}
          />
        ) : isBudgetsLoading || isGoalsLoading ? (
          // 加载中占位：固定高度，避免数据到达后整段下移跳动
          <View style={styles.progressLoadingPlaceholder} />
        ) : (
          <TouchableOpacity
            style={styles.progressEmptyCard}
            onPress={() => navigation.navigate('FinancialGoals' as never)}
            activeOpacity={0.8}
          >
            <Text style={styles.progressEmptyIcon}>📊</Text>
            <Text style={styles.progressEmptyText}>
              {hasAnyBudgetOrGoal
                ? '当前没有进行中的预算或目标'
                : '设置预算或财务目标来追踪进度'}
            </Text>
            <Text style={styles.progressEmptyHint}>点击前往设置 →</Text>
          </TouchableOpacity>
        )
      ) : null}

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>近期交易</Text>
          <TouchableOpacity
            onPress={handleViewAllBills}
            style={styles.viewAllButton}
            activeOpacity={0.75}
            accessibilityLabel="查看全部交易"
            accessibilityRole="button"
          >
            <Text style={styles.viewAllText}>
              {isSoft ? '查看全部 ›' : '查看全部 →'}
            </Text>
          </TouchableOpacity>
        </View>

        {recentBills.length > 0 ? (
          <>
            {recentDayGroups.map(group => (
              <DayTradeGroup
                key={group.dateKey}
                group={group}
                categoryById={categoryById}
                accountById={accountById}
                styles={styles}
                isSoft={isSoft}
                isDark={isDark}
                colors={colors}
                isHogwarts={isHogwarts}
                onPressBill={handleViewBillDetail}
              />
            ))}
            {hasMoreRecentBills ? (
              <TouchableOpacity
                style={styles.moreDaysButton}
                onPress={handleViewAllBills}
                activeOpacity={0.75}
                accessibilityLabel="查看更早的交易"
                accessibilityRole="button"
              >
                <Text style={styles.moreDaysText}>
                  {isSoft ? '查看更早的交易 ›' : '查看更早的交易 →'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </>
        ) : isDashboardError ? (
          // 主查询失败时顶部已有警示条，这里不再显示「暂无交易记录」空态
          null
        ) : (
          <View style={styles.emptyState}>
            {isHogwarts ? (
              <>
                <Image
                  source={HOGWARTS_IMAGES.emptyOwl}
                  style={styles.emptyOwlArt}
                  resizeMode="contain"
                />
                <HogwartsStarDivider
                  color={colors.accent}
                  width={160}
                  style={styles.emptyStarDivider}
                />
              </>
            ) : (
              <Text style={styles.emptyIcon}>📝</Text>
            )}
            <Text style={styles.emptyText}>
              {isHogwarts ? '账卷尚无落墨记录' : '暂无交易记录'}
            </Text>
            <TouchableOpacity
              style={styles.emptyButton}
              onPress={handleAddBill}
              activeOpacity={0.8}
              accessibilityLabel="添加第一笔账单"
              accessibilityRole="button"
            >
              <Text style={styles.emptyButtonText}>
                {isHogwarts ? '挥杖记第一笔' : '添加第一笔'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
      </ScrollView>
    </View>
  );
}
