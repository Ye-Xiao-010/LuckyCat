/**
 * 预算领域查询 Hooks
 * 列表与进度分别缓存，键与 invalidateCache.budgets 保持一致。
 */
import { useQuery } from '@tanstack/react-query';
import { nativeData, type Budget, type BudgetProgress } from '../native';
import { CACHE_TIME, GC_TIME, QUERY_KEYS } from '../lib/queryClient';

/** 获取预算列表。 */
export function useBudgets(enabled: boolean = true) {
  const query = useQuery({
    queryKey: QUERY_KEYS.budgets,
    queryFn: (): Promise<Budget[]> => nativeData.getBudgets(),
    enabled,
    staleTime: CACHE_TIME.BILLS_LIST,
    gcTime: GC_TIME.DEFAULT,
  });

  return {
    budgets: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

/** 获取预算执行进度（含已用 / 剩余 / 超支标记）。 */
export function useBudgetProgress(enabled: boolean = true) {
  const query = useQuery({
    queryKey: QUERY_KEYS.budgetProgress,
    queryFn: (): Promise<BudgetProgress[]> => nativeData.getBudgetProgress(),
    enabled,
    staleTime: CACHE_TIME.BILLS_LIST,
    gcTime: GC_TIME.DEFAULT,
  });

  return {
    budgetProgress: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
