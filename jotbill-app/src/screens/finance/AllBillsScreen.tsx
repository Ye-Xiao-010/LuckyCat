/**
 * 全部账单页面 - Neo-Brutalism 风格
 * 描边筛选栏 + 描边月份分组 + 列表项（增量分页）
 */
import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  Image,
  View,
  Text,
  ScrollView,
  SectionList,
  RefreshControl,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import {
  useNavigation,
  useRoute,
  useFocusEffect,
} from '@react-navigation/native';
import { useQuery } from '@tanstack/react-query';
import { BillItem, type BillData } from '../../components';
import { HogwartsStarDivider } from '../../components/ui';
import QueryErrorBanner from '../../components/ui/QueryErrorBanner';
import { useToast, useStyles, useRefreshControlProps } from '../../hooks';
import { useTheme } from '../../providers';
import { nativeData, type Account, type Category } from '../../native';
import { CACHE_TIME, GC_TIME, QUERY_KEYS } from '../../lib/queryClient';
import { formatPlatform } from '../../utils/paymentPlatform';
import { formatCurrency } from '../../utils/format';
import { ThemeColors } from '../../theme/colors';
import { ThemeShape } from '../../theme/shape';
import { HOGWARTS_FONTS, HOGWARTS_IMAGES } from '../../constants/hogwartsAssets';
import { spacing, borderRadius, typography } from '../../theme';
import {
  getCurrentMonthRange,
  getLastMonthRange,
  formatMonthDisplay,
} from '../../utils/date';
import type { Bill, BillFilter } from '../../native';

/** 单页账单数：首屏与追加分页共用，避免一次性拉全量导致长列表首开卡顿。 */
export const PAGE_SIZE = 50;

/** 账单类型 → 行展示方向：收入含退款、支出含手续费，其余（转账/还款/调整）中性。 */
export function toBillItemType(
  type: Bill['type'],
): 'income' | 'expense' | 'neutral' {
  if (type === 'income' || type === 'refund') return 'income';
  if (type === 'expense' || type === 'fee') return 'expense';
  return 'neutral';
}

/** SectionList 的行数据：账单原文 + 预计算的展示模型 + 账户，渲染时无需再分配对象。 */
interface BillRow {
  bill: Bill;
  display: BillData;
  account?: Account;
}

/** 原始账单 → BillItem 展示模型。 */
function toBillDisplay(rawBill: Bill, category?: Category): BillData {
  return {
    id: rawBill.id.toString(),
    category:
      rawBill.merchant ||
      category?.name ||
      rawBill.productDescription ||
      formatPlatform(rawBill.platform) ||
      '未分类',
    amount: rawBill.amountMinor / 100,
    type: toBillItemType(rawBill.type),
    date: new Date(rawBill.occurredAt).toLocaleString('zh-CN'),
    description: rawBill.description,
    icon: category?.icon || '📝',
  };
}

/** 按月分组；账单本身按时间倒序返回，Object.entries 保持月份倒序。 */
function groupBillsByMonth(billList: Bill[]): { [key: string]: Bill[] } {
  const grouped: { [key: string]: Bill[] } = {};
  billList.forEach(bill => {
    const key = formatMonthDisplay(bill.occurredAt);
    if (!grouped[key]) {
      grouped[key] = [];
    }
    grouped[key].push(bill);
  });
  return grouped;
}

const AllBillsScreen: React.FC = () => {
  const navigation = useNavigation<any>();
  const route = useRoute();
  const { showError } = useToast();
  const { isHogwarts, colors } = useTheme();
  const styles = useStyles(createStyles);
  const refreshControlProps = useRefreshControlProps();

  const routeParams = route.params as
    | { initialFilter?: 'all' | 'income' | 'expense' }
    | undefined;

  const [bills, setBills] = useState<Bill[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  /** 加载失败信息；非空时渲染失败态而非"暂无账单"空态 */
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'income' | 'expense'>(
    routeParams?.initialFilter || 'all',
  );
  const [timeRange, setTimeRange] = useState<
    'all' | 'month' | 'lastMonth' | 'custom'
  >('all');

  /**
   * 请求序号：切换筛选 / 下拉刷新时自增，用于丢弃过期响应。
   * 否则旧筛选的第 2 页可能晚于新筛选的第 1 页返回，把数据串进新列表。
   */
  const requestSeqRef = useRef(0);
  /** 同步锁：onEndReached 可能在 state 更新前连续触发，避免重复追加同一页。 */
  const loadingMoreRef = useRef(false);

  const { data: categories = [] } = useQuery({
    queryKey: QUERY_KEYS.categories.all,
    queryFn: () => nativeData.getCategories(),
    staleTime: CACHE_TIME.CATEGORIES,
    gcTime: GC_TIME.DEFAULT,
  });
  const categoryById = useMemo(
    () =>
      new Map<string, Category>(
        categories.map(category => [category.id, category]),
      ),
    [categories],
  );
  const { data: accounts = [], refetch: refetchAccounts } = useQuery({
    queryKey: QUERY_KEYS.accountsList,
    queryFn: () => nativeData.getAccounts(),
    staleTime: CACHE_TIME.CATEGORIES,
    gcTime: GC_TIME.DEFAULT,
  });
  const accountById = useMemo(
    () =>
      new Map<string, Account>(
        accounts.map(account => [account.id, account]),
      ),
    [accounts],
  );

  /** 当前筛选条件 → 原生查询参数（首屏与追加分页共用同一口径）。 */
  const buildFilterParams = useCallback((): BillFilter => {
    const params: BillFilter = {};
    if (filter !== 'all') {
      params.type = filter;
      // 与 calculateMonthTotal / 行展示口径一致：收入筛选包含退款、
      // 支出筛选包含手续费，否则筛选后的合计会凭空少掉这些记录。
      params.includeAccountingEquivalents = true;
    }

    if (timeRange === 'month') {
      const dateRange = getCurrentMonthRange();
      params.startDate = dateRange.startDate;
      params.endDate = dateRange.endDate;
    } else if (timeRange === 'lastMonth') {
      const dateRange = getLastMonthRange();
      params.startDate = dateRange.startDate;
      params.endDate = dateRange.endDate;
    }
    return params;
  }, [filter, timeRange]);

  /** 首屏 / 切换筛选 / 下拉刷新：只拉第 1 页并替换列表。 */
  const fetchBills = useCallback(
    async (isRefresh = false) => {
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      loadingMoreRef.current = false;
      setLoadingMore(false);

      try {
        if (isRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        const response = await nativeData.getBills({
          ...buildFilterParams(),
          page: 1,
          limit: PAGE_SIZE,
        });
        // 过期响应（期间又切换了筛选/刷新）直接丢弃
        if (seq !== requestSeqRef.current) return;

        setBills(response.items);
        setPage(1);
        setHasMore(response.hasMore);
        setLoadError(null);
      } catch (error: any) {
        if (seq !== requestSeqRef.current) return;
        setLoadError(error?.message || '加载账单失败');
        showError(error?.message || '加载账单失败');
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [buildFilterParams, showError],
  );

  const calculateMonthTotal = useCallback((monthBills: Bill[]) => {
    // 口径与原生统计一致（BillDao.getSummary）：income/refund 计入、expense/fee 计出，
    // 转账/还款/调整不参与收支，否则一笔 5000 转账会让月合计虚减 5000。
    return monthBills.reduce((total, bill) => {
      const amount = bill.amountMinor / 100;
      if (bill.type === 'income' || bill.type === 'refund') return total + amount;
      if (bill.type === 'expense' || bill.type === 'fee') return total - amount;
      return total;
    }, 0);
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchBills();
    }, [fetchBills]),
  );

  const handleBillPress = useCallback(
    (bill: BillData) => {
      navigation.navigate({
        name: 'BillDetail',
        params: { billId: bill.id },
      } as never);
    },
    [navigation],
  );

  const handleRefresh = useCallback(() => {
    void fetchBills(true);
    void refetchAccounts();
  }, [fetchBills, refetchAccounts]);

  /** 追加下一页；按 bill.id 去重，防止后端分页边界重叠产生重复行。 */
  const handleLoadMore = useCallback(async () => {
    if (!hasMore || loading || refreshing || loadingMoreRef.current) return;

    const seq = requestSeqRef.current;
    const nextPage = page + 1;
    loadingMoreRef.current = true;
    setLoadingMore(true);

    try {
      const response = await nativeData.getBills({
        ...buildFilterParams(),
        page: nextPage,
        limit: PAGE_SIZE,
      });
      if (seq !== requestSeqRef.current) return;

      setBills(prev => {
        const seen = new Set(prev.map(bill => bill.id));
        const merged = prev.slice();
        response.items.forEach(item => {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        });
        return merged;
      });
      setPage(nextPage);
      setHasMore(response.hasMore);
      setLoadError(null);
    } catch (error: any) {
      if (seq !== requestSeqRef.current) return;
      showError(error?.message || '加载更多账单失败');
    } finally {
      if (seq === requestSeqRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [
    hasMore,
    loading,
    refreshing,
    page,
    buildFilterParams,
    showError,
  ]);

  /** 按月分组为 SectionList sections；月合计口径与原生统计一致 */
  const sections = useMemo(
    () =>
      Object.entries(groupBillsByMonth(bills)).map(([month, monthBills]) => ({
        title: month,
        total: calculateMonthTotal(monthBills),
        data: monthBills.map<BillRow>(rawBill => {
          const category = rawBill.categoryId
            ? categoryById.get(rawBill.categoryId)
            : undefined;
          return {
            bill: rawBill,
            display: toBillDisplay(rawBill, category),
            account: rawBill.accountId
              ? accountById.get(rawBill.accountId)
              : undefined,
          };
        }),
      })),
    [bills, categoryById, accountById, calculateMonthTotal],
  );

  const renderItem = useCallback(
    ({ item }: { item: BillRow }) => (
      <BillItem
        bill={item.display}
        account={item.account}
        onPress={handleBillPress}
      />
    ),
    [handleBillPress],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: { title: string; total: number } }) => (
      <View style={styles.monthHeader}>
        <Text style={styles.monthTitle}>{section.title}</Text>
        <Text
          style={[
            styles.monthTotal,
            {
              color:
                section.total >= 0
                  ? styles._colors.income
                  : styles._colors.expense,
            },
          ]}
        >
          {formatCurrency(Math.abs(section.total))}
        </Text>
      </View>
    ),
    [styles],
  );

  const renderSectionFooter = useCallback(
    () => <View style={styles.monthSection} />,
    [styles],
  );

  const keyExtractor = useCallback(
    (item: BillRow) => String(item.bill.id),
    [],
  );

  const renderListFooter = useCallback(() => {
    if (loadingMore) {
      return (
        <View style={styles.footerLoading}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.footerLoadingText}>加载更多...</Text>
        </View>
      );
    }
    if (bills.length > 0 && !hasMore) {
      return <Text style={styles.footerEndText}>已加载全部账单</Text>;
    }
    return null;
  }, [loadingMore, bills.length, hasMore, styles, colors.primary]);

  return (
    <View style={styles.container}>
      {/* 筛选栏 */}
      <View style={styles.filterBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <TouchableOpacity
            style={[
              styles.filterBtn,
              filter === 'all' && styles.filterBtnActive,
            ]}
            onPress={() => setFilter('all')}
          >
            <Text
              style={[
                styles.filterText,
                filter === 'all' && styles.filterTextActive,
              ]}
            >
              全部
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterBtn,
              filter === 'expense' && styles.filterBtnActive,
            ]}
            onPress={() => setFilter('expense')}
          >
            <Text
              style={[
                styles.filterText,
                filter === 'expense' && styles.filterTextActive,
              ]}
            >
              支出
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterBtn,
              filter === 'income' && styles.filterBtnActive,
            ]}
            onPress={() => setFilter('income')}
          >
            <Text
              style={[
                styles.filterText,
                filter === 'income' && styles.filterTextActive,
              ]}
            >
              收入
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterBtn,
              timeRange === 'month' && styles.filterBtnActive,
            ]}
            onPress={() => setTimeRange('month')}
          >
            <Text
              style={[
                styles.filterText,
                timeRange === 'month' && styles.filterTextActive,
              ]}
            >
              本月
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.filterBtn,
              timeRange === 'lastMonth' && styles.filterBtnActive,
            ]}
            onPress={() => setTimeRange('lastMonth')}
          >
            <Text
              style={[
                styles.filterText,
                timeRange === 'lastMonth' && styles.filterTextActive,
              ]}
            >
              上月
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </View>

      {/* 账单列表：SectionList 虚拟化 + 滚动到底部增量分页 */}
      {loading && !refreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={styles._colors.primary} />
          <Text style={styles.loadingText}>加载中...</Text>
        </View>
      ) : (
        <SectionList
          style={styles.scrollView}
          sections={sections}
          keyExtractor={keyExtractor}
          showsVerticalScrollIndicator={false}
          stickySectionHeadersEnabled={false}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={renderListFooter}
          refreshControl={
            <RefreshControl {...refreshControlProps} refreshing={refreshing} onRefresh={handleRefresh} />
          }
          renderSectionHeader={renderSectionHeader}
          renderSectionFooter={renderSectionFooter}
          renderItem={renderItem}
          ListEmptyComponent={
            loadError ? (
              // 失败态与空态分离：加载失败不能渲染成"暂无账单记录"
              <QueryErrorBanner
                error={loadError}
                title="账单加载失败"
                hint="这不代表你没有账单记录"
                onRetry={() => fetchBills(true)}
              />
            ) : (
              <View style={styles.emptyContainer}>
                {isHogwarts ? (
                  <>
                    <Image
                      source={HOGWARTS_IMAGES.emptyOwl}
                      style={styles.emptyOwlArt}
                      resizeMode="contain"
                    />
                    <HogwartsStarDivider
                      color={colors.accent}
                      width={150}
                      style={styles.emptyStarDivider}
                    />
                  </>
                ) : (
                  <Text style={styles.emptyIcon}>📋</Text>
                )}
                <Text style={styles.emptyText}>
                  {isHogwarts ? '账卷尚无落墨记录' : '暂无账单记录'}
                </Text>
              </View>
            )
          }
        />
      )}
    </View>
  );
};

const createStyles = (colors: ThemeColors, shape: ThemeShape) => ({
  ...StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    filterBar: {
      backgroundColor: shape.isSoft ? colors.background : colors.surface,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderBottomWidth: shape.isSoft ? 0 : shape.borderWidth.subtle,
      borderBottomColor: shape.isHogwarts ? colors.divider : colors.stroke,
    },
    filterBtn: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderRadius: shape.isSoft || shape.isHogwarts ? shape.radius.pill : borderRadius.small,
      marginRight: spacing.sm,
      backgroundColor: colors.surface,
      borderWidth: shape.isSoft ? shape.borderWidth.card : shape.borderWidth.subtle,
      borderColor: shape.isSoft || shape.isHogwarts ? colors.cardBorder : colors.stroke,
      ...(shape.isSoft ? shape.elevation.card : {}),
    },
    filterBtnActive: {
      backgroundColor: colors.primary,
      borderColor: shape.isSoft ? colors.primary : shape.isHogwarts ? colors.accent : colors.stroke,
    },
    filterText: {
      fontSize: 13,
      color: colors.textSecondary,
      fontWeight: shape.isHogwarts ? undefined : shape.isSoft ? '600' : '700',
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.body : undefined,
    },
    filterTextActive: {
      color: colors.onPrimary,
      fontWeight: shape.isHogwarts ? undefined : shape.isSoft ? '700' : '800',
    },
    scrollView: { flex: 1 },
    monthSection: { marginBottom: spacing.md },
    monthHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: spacing.lg,
      paddingVertical: shape.isSoft ? spacing.sm : spacing.md,
      backgroundColor: shape.isSoft ? colors.background : shape.isHogwarts ? colors.surfaceMuted : colors.surface,
      borderBottomWidth: shape.isSoft ? 0 : shape.borderWidth.subtle,
      borderBottomColor: shape.isHogwarts ? colors.divider : colors.stroke,
    },
    monthTitle: {
      fontSize: shape.isSoft ? 14 : 15,
      fontWeight: shape.isHogwarts ? undefined : shape.isSoft ? '700' : '800',
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.display : undefined,
      color: shape.isSoft ? colors.textSecondary : colors.textPrimary,
    },
    monthTotal: {
      fontSize: shape.isSoft ? 14 : 15,
      fontWeight: shape.isHogwarts ? undefined : shape.isSoft ? '700' : '800',
      fontFamily: shape.isSoft ? undefined : shape.isHogwarts ? HOGWARTS_FONTS.numeric : typography.fontFamily.mono,
      fontVariant: ['tabular-nums'],
    },
    loadingContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingTop: 100,
    },
    loadingText: {
      marginTop: spacing.md,
      fontSize: 15,
      fontWeight: shape.isHogwarts ? undefined : '600',
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textSecondary,
    },
    footerLoading: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.lg,
    },
    footerLoadingText: {
      fontSize: 13,
      fontWeight: shape.isHogwarts ? undefined : '600',
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textTertiary,
    },
    footerEndText: {
      textAlign: 'center',
      paddingVertical: spacing.lg,
      fontSize: 12,
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textTertiary,
    },
    emptyContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingTop: 80,
    },
    emptyOwlArt: {
      width: 128,
      height: 128,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      marginBottom: spacing.sm,
    },
    emptyStarDivider: {
      marginBottom: spacing.sm,
    },
    emptyIcon: { fontSize: 48, marginBottom: spacing.md },
    emptyText: {
      fontSize: 15,
      fontWeight: shape.isHogwarts ? undefined : '700',
      fontFamily: shape.isHogwarts ? HOGWARTS_FONTS.body : undefined,
      color: colors.textTertiary,
    },
  }),
  _colors: colors,
});

export default AllBillsScreen;
