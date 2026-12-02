/**
 * 待确认中心领域查询 Hooks
 *
 * 查询键与参数和 ReviewScreen 既有实现保持一致，确保两处共用同一份缓存：
 * 待确认列表（QUERY_KEYS.recognition.pending，首屏 50 条）与识别链路状态
 * （QUERY_KEYS.recognition.status）。
 */
import { useQuery } from '@tanstack/react-query';
import {
  nativeData,
  nativeRecognition,
  type PaginatedResponse,
  type PendingTransaction,
  type RecognitionStatus,
} from '../native';
import { CACHE_TIME, GC_TIME, QUERY_KEYS } from '../lib/queryClient';

/** 获取待确认交易首屏列表（分页响应原样透出）。 */
export function usePendingTransactions(enabled: boolean = true) {
  const query = useQuery({
    queryKey: QUERY_KEYS.recognition.pending,
    queryFn: (): Promise<PaginatedResponse<PendingTransaction>> =>
      nativeData.getPendingTransactions({ page: 1, limit: 50 }),
    enabled,
    staleTime: CACHE_TIME.BILLS_LIST,
    gcTime: GC_TIME.DEFAULT,
  });

  return {
    data: query.data,
    pendingTransactions: query.data?.items ?? [],
    total: query.data?.total ?? 0,
    hasMore: query.data?.hasMore ?? false,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}

/** 获取识别链路整体状态（活跃会话数 / 待确认数 / AI 识别中标记）。 */
export function useRecognitionStatus(enabled: boolean = true) {
  const query = useQuery({
    queryKey: QUERY_KEYS.recognition.status,
    queryFn: (): Promise<RecognitionStatus> =>
      nativeRecognition.getRecognitionStatus(),
    enabled,
    staleTime: CACHE_TIME.BILLS_LIST,
    gcTime: GC_TIME.DEFAULT,
  });

  return {
    data: query.data,
    recognitionStatus: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
