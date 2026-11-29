/**
 * DailyView - 日收支视图
 * 月日历网格 + 点击某天展示账单明细
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, RefreshControl, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { ThemeColors } from '../../theme/colors';
import { ThemeShape } from '../../theme/shape';
import { spacing } from '../../theme/spacing';
import { useStyles } from '../../hooks';
import { HOGWARTS_FONTS } from '../../constants/hogwartsAssets';
import { nativeData, type Account } from '../../native';
import { CACHE_TIME, GC_TIME, QUERY_KEYS } from '../../lib/queryClient';
import {
  useDailyGridData,
  useDailyBills,
  type ReportBill,
} from '../../hooks/useIncomeExpenseData';
import { CalendarGrid, PeriodNavigator } from '../../components/reports';
import QueryErrorBanner from '../../components/ui/QueryErrorBanner';
import { CalendarSkeleton } from '../../components/skeleton/ReportSkeletons';
import BillItem from '../../components/business/BillItem';
import type { BillData as BillItemData } from '../../components/business/BillItem';
import { typography } from '../../theme';
import { formatDate, formatNumber } from '../../utils/format';

interface DailyViewProps {
  initialYear?: number;
  initialMonth?: number;
  initialSelectedDay?: string | null;
}

/** 模块级空数组：避免每次渲染生成新引用，让 FlatList 的 data 保持稳定。 */
const EMPTY_BILLS: ReportBill[] = [];

/**
 * 报表账单 → 列表项数据。occurredAt 是 UTC ISO（如 2026-10-10T17:30:00.000Z），
 * 直接截断前 10 位会让东八区 00:00–07:59 的账单显示成前一天，必须先转本地日期。
 */
export function toBillItemData(bill: ReportBill): BillItemData {
  return {
    id: bill.id,
    category: bill.category?.name || '未分类',
    amount: bill.amount,
    type: bill.type,
    date: formatDate(bill.date) || bill.date.split('T')[0],
    description: bill.description,
    icon: bill.category?.icon || '💰',
  };
}

export default function DailyView({
  initialYear,
  initialMonth,
  initialSelectedDay = null,
}: DailyViewProps) {
  const styles = useStyles(createStyles);
  const navigation = useNavigation<any>();
  const now = new Date();

  const [year, setYear] = useState(initialYear ?? now.getFullYear());
  const [month, setMonth] = useState(initialMonth ?? now.getMonth());
  const [selectedDay, setSelectedDay] = useState<string | null>(initialSelectedDay);

  // 当外部初始值变化时更新
  useEffect(() => {
    if (initialYear !== undefined) setYear(initialYear);
    if (initialMonth !== undefined) setMonth(initialMonth);
    if (initialSelectedDay !== undefined) setSelectedDay(initialSelectedDay);
  }, [initialYear, initialMonth, initialSelectedDay]);

  const {
    dailyMap,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useDailyGridData(year, month);
  const {
    bills,
    total: billsTotal,
    hasMore: billsHasMore,
    isLoading: billsLoading,
    isError: billsError,
    error: billsErrorDetail,
    refetch: refetchBills,
  } = useDailyBills(selectedDay);
  const { data: accounts = [], refetch: refetchAccounts } = useQuery({
    queryKey: QUERY_KEYS.accountsList,
    queryFn: () => nativeData.getAccounts(),
    staleTime: CACHE_TIME.CATEGORIES,
    gcTime: GC_TIME.DEFAULT,
  });
  const accountById = useMemo(
    () => new Map<string, Account>(accounts.map((account) => [account.id, account])),
    [accounts],
  );

  const handlePrev = () => {
    if (month === 0) {
      setYear(year - 1);
      setMonth(11);
    } else {
      setMonth(month - 1);
    }
    setSelectedDay(null);
  };

  const handleNext = () => {
    if (month === 11) {
      setYear(year + 1);
      setMonth(0);
    } else {
      setMonth(month + 1);
    }
    setSelectedDay(null);
  };

  const isNextDisabled = year === now.getFullYear() && month >= now.getMonth();

  const handleDayPress = (dateStr: string) => {
    setSelectedDay(selectedDay === dateStr ? null : dateStr);
  };

  const handleBillPress = useCallback(
    (bill: BillItemData) => {
      navigation.navigate('BillDetail', { billId: bill.id });
    },
    [navigation],
  );

  // 计算选中日的汇总
  const selectedDayData = selectedDay ? dailyMap.get(selectedDay) : null;
  // hasMore 可能只代表被过滤掉的转账/还款/调整，只有确实还有未展示的
  // 收支明细时才提示“已截断”，避免把隐藏的转账笔数算成更多记录。
  const showTruncatedNotice = billsHasMore && billsTotal > bills.length;

  // ⚠️ 加载中不渲染日历：dailyMap 是空 Map，CalendarGrid 会画出一张
  // "整月无记录"的日历 —— 用户以为这个月没记账。
  //
  // 但**只换内容区、保留 PeriodNavigator**：`isLoading` 在切换月份时同样为 true
  // （queryKey 变了、没有缓存数据），若整屏早返回，用户点"下个月"后
  // 连"2026年10月"这个标题和翻页按钮都消失了 —— 加载完才回来，
  // 比加载中看到空白日历更让人困惑。
  const showGridSkeleton = isLoading;

  // 只有日历就绪、已选日、且明细既未失败也未加载中时才把账单交给 FlatList；
  // 其余状态 data 为空，失败/加载/空态统一由 ListHeaderComponent 表达。
  const showBillList =
    !showGridSkeleton && Boolean(selectedDay) && !billsError && !billsLoading;
  const listData = showBillList ? bills : EMPTY_BILLS;

  const renderBill = useCallback(
    ({ item }: { item: ReportBill }) => (
      <BillItem
        bill={toBillItemData(item)}
        account={item.accountId ? accountById.get(item.accountId) : undefined}
        onPress={handleBillPress}
      />
    ),
    [accountById, handleBillPress],
  );

  const keyExtractor = useCallback((item: ReportBill) => item.id, []);

  // 明细只拉到 100 笔，继续重拉同一页没有意义 —— 直接去全部账单页查看完整列表。
  const handleShowAllBills = useCallback(() => {
    navigation.navigate('AllBills' as never);
  }, [navigation]);

  const listHeader = (
    <>
      <PeriodNavigator
        title={`${year}年${month + 1}月`}
        onPrev={handlePrev}
        onNext={handleNext}
        disableNext={isNextDisabled}
      />

      {/* 日历数据失败时，dailyMap 为空 ⇒ CalendarGrid 画出一张"整月无记录"的
          日历，而实际上可能整月都有记录。必须显式说明。 */}
      {isError ? (
        <QueryErrorBanner
          error={error}
          title="日历数据加载失败"
          hint="下方日历显示为空白，不代表这个月没有记录。"
          onRetry={refetch}
        />
      ) : null}

      {showGridSkeleton ? (
        <CalendarSkeleton showNav={false} fill={false} />
      ) : (
        <CalendarGrid
          year={year}
          month={month}
          dailyData={dailyMap}
          selectedDay={selectedDay}
          onDayPress={handleDayPress}
        />
      )}

      {/* 选中日的明细头部：日期标题 + 当日汇总 + 失败/加载/空态 */}
      {!showGridSkeleton && selectedDay && (
        <View style={styles.detailSection}>
          <View style={styles.detailHeader}>
            <Text style={styles.detailTitle}>
              {parseInt(selectedDay.split('-')[1], 10)}月{parseInt(selectedDay.split('-')[2], 10)}日明细
            </Text>
            {selectedDayData && (
              <View style={styles.daySummary}>
                {selectedDayData.income > 0 && (
                  <Text style={styles.incomeText}>收 +{formatNumber(selectedDayData.income, 2)}</Text>
                )}
                {selectedDayData.expense > 0 && (
                  <Text style={styles.expenseText}>支 -{formatNumber(selectedDayData.expense, 2)}</Text>
                )}
              </View>
            )}
          </View>

          {billsError ? (
            <QueryErrorBanner
              error={billsErrorDetail}
              title="明细加载失败"
              hint="当天可能有记录但读不出来。"
              onRetry={refetchBills}
              style={styles.inlineError}
            />
          ) : billsLoading ? (
            <ActivityIndicator
              style={styles.loading}
              color={styles._colors.primary}
            />
          ) : bills.length === 0 ? (
            // 转账/还款/调整不出现在收支明细里，文案需明确"无收支记录"
            <Text style={styles.emptyText}>当天无收支记录</Text>
          ) : null}
        </View>
      )}
    </>
  );

  const listFooter = (
    <>
      {/* ⚠️ limit=100 的静默截断必须说出来。
          上方汇总取自 dailyTrends（全量），下方明细只到 100 笔 ——
          超过时会出现"汇总 ¥5,000、明细只列 ¥300"的自相矛盾画面，
          而用户完全无从判断缺了多少。 */}
      {showTruncatedNotice ? (
        <View style={styles.truncatedNotice}>
          <Text style={styles.truncatedText}>
            仅显示最近 {bills.length} 笔，当天共 {billsTotal} 笔。
            上方汇算是全量金额，明细列表未全部展示。
          </Text>
          <TouchableOpacity
            style={styles.truncatedButton}
            onPress={handleShowAllBills}
          >
            <Text style={styles.truncatedButtonText}>查看全部账单</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <View style={{ height: spacing.xxxl }} />
    </>
  );

  return (
    <FlatList
      style={styles.container}
      data={listData}
      keyExtractor={keyExtractor}
      renderItem={renderBill}
      ListHeaderComponent={listHeader}
      ListFooterComponent={listFooter}
      refreshControl={
        <RefreshControl
          refreshing={isFetching && !isLoading}
          onRefresh={() => {
            void refetch();
            void refetchAccounts();
          }}
        />
      }
      showsVerticalScrollIndicator={false}
      initialNumToRender={15}
      maxToRenderPerBatch={15}
      windowSize={5}
      removeClippedSubviews
    />
  );
}

const createStyles = (colors: ThemeColors, shape: ThemeShape) => ({
  ...StyleSheet.create({
    container: {
      flex: 1,
    },
    detailSection: {
      marginTop: spacing.lg,
    },
    detailHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      marginBottom: spacing.sm,
    },
    detailTitle: {
      fontSize: 15,
      fontWeight: shape.isHogwarts ? undefined : '800',
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.display : undefined,
      color: colors.textPrimary,
    },
    daySummary: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    incomeText: {
      fontSize: 12,
      fontWeight: shape.isHogwarts ? undefined : '700',
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.numeric : typography.fontFamily.mono,
      color: colors.income,
    },
    expenseText: {
      fontSize: 12,
      fontWeight: shape.isHogwarts ? undefined : '700',
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.numeric : typography.fontFamily.mono,
      color: colors.expense,
    },
    loading: {
      padding: spacing.xxxl,
    },
    emptyText: {
      fontSize: 14,
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textTertiary,
      textAlign: 'center',
      padding: spacing.xxxl,
    },
    inlineError: {
      margin: 0,
    },
    truncatedNotice: {
      marginTop: spacing.md,
      padding: spacing.md,
      borderRadius: shape.radius.card,
      borderWidth: shape.borderWidth.card,
      borderColor: colors.warning,
      backgroundColor: colors.surface,
    },
    truncatedText: {
      fontSize: 12,
      lineHeight: 18,
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textSecondary,
    },
    truncatedButton: {
      alignSelf: 'flex-start',
      marginTop: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: shape.radius.button,
      borderWidth: shape.borderWidth.subtle,
      borderColor: shape.isHogwarts ? colors.accent : colors.stroke,
      backgroundColor: colors.primary,
    },
    truncatedButtonText: {
      fontSize: 12,
      fontWeight: shape.isHogwarts ? undefined : '800',
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: '#FFFFFF',
    },
  }),
  _colors: colors,
});
