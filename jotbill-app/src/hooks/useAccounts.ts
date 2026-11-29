/**
 * 账户与资产领域查询 Hooks
 *
 * 统一收敛账户页 / 设置页 / 资产页对 nativeData 账户查询的调用口径：
 * - 缓存键必须走 QUERY_KEYS，避免同一份数据出现多套 key；
 * - 原生 `getAccounts()` 没有过滤入参，`activeOnly` 在前端基于同一份缓存过滤，
 *   不额外发起桥接调用。
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  nativeData,
  type Account,
  type BalanceReconcileMismatch,
  type BalanceReconcileWarnings,
  type NetWorthSummary,
} from '../native';
import { CACHE_TIME, GC_TIME, QUERY_KEYS } from '../lib/queryClient';

export interface UseAccountsOptions {
  /** 只返回启用中的账户（前端过滤，复用同一份缓存）。 */
  activeOnly?: boolean;
  /** 是否启用查询，默认 true。 */
  enabled?: boolean;
}

/** 获取账户列表；`activeOnly` 为 true 时仅返回启用中的账户。 */
export function useAccounts(options: UseAccountsOptions = {}) {
  const { activeOnly = false, enabled = true } = options;

  const query = useQuery({
    queryKey: QUERY_KEYS.accounts,
    queryFn: (): Promise<Account[]> => nativeData.getAccounts(),
    enabled,
    staleTime: CACHE_TIME.BILLS_LIST,
    gcTime: GC_TIME.DEFAULT,
  });

  const allAccounts = useMemo(() => query.data ?? [], [query.data]);
  const accounts = useMemo(
    () =>
      activeOnly ? allAccounts.filter((account) => account.isActive) : allAccounts,
    [activeOnly, allAccounts],
  );

  return {
    accounts,
    allAccounts,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

/** 获取净资产汇总（资产 / 负债 / 净资产，单位分）。 */
export function useNetWorth(enabled: boolean = true) {
  const query = useQuery({
    queryKey: QUERY_KEYS.netWorth,
    queryFn: (): Promise<NetWorthSummary> => nativeData.getNetWorth(),
    enabled,
    staleTime: CACHE_TIME.DASHBOARD,
    gcTime: GC_TIME.DEFAULT,
  });

  return {
    netWorth: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

/** 获取余额一致性抽检结果；mismatches 为空表示全部一致。 */
export function useBalanceReconcileWarnings(enabled: boolean = true) {
  const query = useQuery({
    queryKey: QUERY_KEYS.balanceReconcileWarnings,
    queryFn: (): Promise<BalanceReconcileWarnings> =>
      nativeData.getBalanceReconcileWarnings(),
    enabled,
    staleTime: CACHE_TIME.BILLS_LIST,
    gcTime: GC_TIME.DEFAULT,
  });

  const warnings = query.data;
  const mismatches = useMemo<BalanceReconcileMismatch[]>(
    () => warnings?.mismatches ?? [],
    [warnings],
  );

  return {
    warnings,
    mismatches,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
