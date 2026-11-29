/**
 * 财务目标领域查询 Hook
 */
import { useQuery } from '@tanstack/react-query';
import { nativeData, type FinancialGoal } from '../native';
import { CACHE_TIME, GC_TIME, QUERY_KEYS } from '../lib/queryClient';

/** 获取财务目标列表。 */
export function useFinancialGoals(enabled: boolean = true) {
  const query = useQuery({
    queryKey: QUERY_KEYS.financialGoals,
    queryFn: (): Promise<FinancialGoal[]> => nativeData.getFinancialGoals(),
    enabled,
    staleTime: CACHE_TIME.BILLS_LIST,
    gcTime: GC_TIME.DEFAULT,
  });

  return {
    financialGoals: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
