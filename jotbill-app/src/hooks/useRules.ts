/**
 * 自动记账规则领域查询 Hook
 */
import { useQuery } from '@tanstack/react-query';
import { nativeData, type Rule } from '../native';
import { CACHE_TIME, GC_TIME, QUERY_KEYS } from '../lib/queryClient';

/** 获取规则列表（按原生返回的优先级排序）。 */
export function useRules(enabled: boolean = true) {
  const query = useQuery({
    queryKey: QUERY_KEYS.rules,
    queryFn: (): Promise<Rule[]> => nativeData.getRules(),
    enabled,
    staleTime: CACHE_TIME.BILLS_LIST,
    gcTime: GC_TIME.DEFAULT,
  });

  return {
    rules: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
