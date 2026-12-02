/**
 * 第三档 · 轨道 B：领域查询 Hooks 单元测试
 *
 * 覆盖 useAccounts / useNetWorth / useBalanceReconcileWarnings、useBudgets /
 * useBudgetProgress、useFinancialGoals、useRules、usePendingTransactions /
 * useRecognitionStatus：
 * 1. 返回数据与原生桥接返回一致，缓存落在约定的 QUERY_KEYS 上；
 * 2. 调用的是正确的 nativeData / nativeRecognition 方法（含分页参数）；
 * 3. enabled=false 时不发任何桥接请求；
 * 4. useAccounts 的 activeOnly 在前端基于同一份缓存过滤，不额外请求；
 * 5. hooks 统一出口补齐了历史遗漏的网格 / 资产 Hooks。
 */
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as hooks from '../src/hooks';
import { QUERY_KEYS } from '../src/lib/queryClient';
import type {
  Account,
  BalanceReconcileWarnings,
  Budget,
  BudgetProgress,
  FinancialGoal,
  NetWorthSummary,
  PaginatedResponse,
  PendingTransaction,
  RecognitionStatus,
  Rule,
} from '../src/native';

const mockGetAccounts = jest.fn();
const mockGetNetWorth = jest.fn();
const mockGetBalanceReconcileWarnings = jest.fn();
const mockGetBudgets = jest.fn();
const mockGetBudgetProgress = jest.fn();
const mockGetFinancialGoals = jest.fn();
const mockGetRules = jest.fn();
const mockGetPendingTransactions = jest.fn();
const mockGetRecognitionStatus = jest.fn();

jest.mock('../src/native', () => ({
  nativeData: {
    getAccounts: (...args: unknown[]) => mockGetAccounts(...args),
    getNetWorth: (...args: unknown[]) => mockGetNetWorth(...args),
    getBalanceReconcileWarnings: (...args: unknown[]) =>
      mockGetBalanceReconcileWarnings(...args),
    getBudgets: (...args: unknown[]) => mockGetBudgets(...args),
    getBudgetProgress: (...args: unknown[]) => mockGetBudgetProgress(...args),
    getFinancialGoals: (...args: unknown[]) => mockGetFinancialGoals(...args),
    getRules: (...args: unknown[]) => mockGetRules(...args),
    getPendingTransactions: (...args: unknown[]) =>
      mockGetPendingTransactions(...args),
  },
  nativeRecognition: {
    getRecognitionStatus: (...args: unknown[]) =>
      mockGetRecognitionStatus(...args),
  },
}));

const TIMESTAMP = '2026-11-01T00:00:00.000Z';

const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: 'acc-asset',
    name: '工资卡',
    subtype: 'bank_debit',
    kind: 'asset',
    initialBalanceMinor: 0,
    currentBalanceMinor: 100000,
    currency: 'CNY',
    sortOrder: 0,
    isActive: true,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
  },
  {
    id: 'acc-inactive',
    name: '旧卡',
    subtype: 'bank_debit',
    kind: 'asset',
    initialBalanceMinor: 0,
    currentBalanceMinor: 0,
    currency: 'CNY',
    sortOrder: 1,
    isActive: false,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
  },
];

const SAMPLE_NET_WORTH: NetWorthSummary = {
  totalAssetsMinor: 100000,
  totalLiabilitiesMinor: 20000,
  netWorthMinor: 80000,
  accountCount: 2,
  updatedAt: TIMESTAMP,
};

const SAMPLE_RECONCILE: BalanceReconcileWarnings = {
  checkedAt: 1764547200000,
  mismatches: [
    {
      accountId: 'acc-asset',
      expectedMinor: 120000,
      actualMinor: 100000,
      diffMinor: -20000,
    },
  ],
};

const SAMPLE_BUDGETS: Budget[] = [
  {
    id: 'bud-1',
    name: '餐饮预算',
    amountMinor: 300000,
    period: 'monthly',
    alertAt: 0.8,
    isActive: true,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
  },
];

const SAMPLE_BUDGET_PROGRESS: BudgetProgress[] = [
  {
    ...SAMPLE_BUDGETS[0],
    spentMinor: 120000,
    grossSpentMinor: 120000,
    refundMinor: 0,
    remainingMinor: 180000,
    progress: 0.4,
    progressPct: 40,
    isOverBudget: false,
    needsAlert: false,
    periodStartAt: TIMESTAMP,
    periodEndAt: TIMESTAMP,
    periodLabel: '11/01–11/30',
    isPeriodActive: true,
  },
];

const SAMPLE_GOALS: FinancialGoal[] = [
  {
    id: 'goal-1',
    name: '旅行基金',
    targetAmountMinor: 1000000,
    currentAmountMinor: 250000,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
  },
];

const SAMPLE_RULES: Rule[] = [
  {
    id: 'rule-1',
    name: '外卖归类',
    condition: 'merchant_contains',
    conditionValue: '美团',
    action: 'set_category',
    actionValue: 'cat-food',
    priority: 100,
    isActive: true,
    createdAt: TIMESTAMP,
    updatedAt: TIMESTAMP,
  },
];

const SAMPLE_PENDING: PaginatedResponse<PendingTransaction> = {
  items: [
    {
      pendingId: 'pending-1',
      amountMinor: 2500,
      type: 'expense',
      occurredAt: TIMESTAMP,
      merchant: '美团',
      mergedSignalCount: 1,
      sourceType: 'notification',
      createdAt: TIMESTAMP,
      version: 1,
    },
  ],
  total: 1,
  page: 1,
  limit: 50,
  hasMore: false,
};

const SAMPLE_RECOGNITION_STATUS: RecognitionStatus = {
  activeSessions: 0,
  pendingCount: 1,
  aiRequesting: false,
};

async function flushQueries() {
  for (let i = 0; i < 4; i += 1) {
    await act(async () => {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    });
  }
}

interface RenderHookResult<T> {
  result: { current: T | undefined };
  queryClient: QueryClient;
  unmount: () => Promise<void>;
}

async function renderHook<T>(useHook: () => T): Promise<RenderHookResult<T>> {
  const result: { current: T | undefined } = { current: undefined };
  function Probe() {
    result.current = useHook();
    return null;
  }

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  let renderer: ReactTestRenderer.ReactTestRenderer | undefined;
  await act(async () => {
    renderer = ReactTestRenderer.create(
      <QueryClientProvider client={queryClient}>
        <Probe />
      </QueryClientProvider>,
    );
  });
  await flushQueries();

  return {
    result,
    queryClient,
    unmount: async () => {
      await act(async () => {
        renderer?.unmount();
      });
      queryClient.clear();
    },
  };
}

describe('useAccounts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('returns all accounts from QUERY_KEYS.accounts with one bridge call', async () => {
    mockGetAccounts.mockResolvedValue(SAMPLE_ACCOUNTS);
    const { result, queryClient, unmount } = await renderHook(() =>
      hooks.useAccounts(),
    );

    expect(mockGetAccounts).toHaveBeenCalledTimes(1);
    expect(mockGetAccounts).toHaveBeenCalledWith();
    expect(result.current?.accounts.map(a => a.id)).toEqual([
      'acc-asset',
      'acc-inactive',
    ]);
    expect(result.current?.isError).toBe(false);
    expect(queryClient.getQueryData(QUERY_KEYS.accounts)).toEqual(
      SAMPLE_ACCOUNTS,
    );

    await unmount();
  });

  test('activeOnly filters inactive accounts client-side without a second request', async () => {
    mockGetAccounts.mockResolvedValue(SAMPLE_ACCOUNTS);
    const { result, queryClient, unmount } = await renderHook(() =>
      hooks.useAccounts({ activeOnly: true }),
    );

    expect(mockGetAccounts).toHaveBeenCalledTimes(1);
    expect(result.current?.accounts.map(a => a.id)).toEqual(['acc-asset']);
    // 完整列表与启用列表共享同一份缓存
    expect(result.current?.allAccounts).toHaveLength(2);
    expect(queryClient.getQueryData(QUERY_KEYS.accounts)).toEqual(
      SAMPLE_ACCOUNTS,
    );

    await unmount();
  });

  test('does not hit the bridge when disabled', async () => {
    const { result, unmount } = await renderHook(() =>
      hooks.useAccounts({ activeOnly: true, enabled: false }),
    );

    expect(mockGetAccounts).not.toHaveBeenCalled();
    expect(result.current?.accounts).toEqual([]);
    expect(result.current?.isLoading).toBe(false);

    await unmount();
  });
});

describe('useNetWorth / useBalanceReconcileWarnings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('loads net worth and reconcile warnings into their query keys', async () => {
    mockGetNetWorth.mockResolvedValue(SAMPLE_NET_WORTH);
    mockGetBalanceReconcileWarnings.mockResolvedValue(SAMPLE_RECONCILE);
    const { result, queryClient, unmount } = await renderHook(() => ({
      netWorth: hooks.useNetWorth(),
      reconcile: hooks.useBalanceReconcileWarnings(),
    }));

    expect(mockGetNetWorth).toHaveBeenCalledWith();
    expect(mockGetBalanceReconcileWarnings).toHaveBeenCalledWith();
    expect(result.current?.netWorth.netWorth).toEqual(SAMPLE_NET_WORTH);
    expect(result.current?.reconcile.warnings).toEqual(SAMPLE_RECONCILE);
    expect(result.current?.reconcile.mismatches).toEqual(
      SAMPLE_RECONCILE.mismatches,
    );
    expect(queryClient.getQueryData(QUERY_KEYS.netWorth)).toEqual(
      SAMPLE_NET_WORTH,
    );
    expect(
      queryClient.getQueryData(QUERY_KEYS.balanceReconcileWarnings),
    ).toEqual(SAMPLE_RECONCILE);

    await unmount();
  });

  test('skips both queries when disabled', async () => {
    const { result, unmount } = await renderHook(() => ({
      netWorth: hooks.useNetWorth(false),
      reconcile: hooks.useBalanceReconcileWarnings(false),
    }));

    expect(mockGetNetWorth).not.toHaveBeenCalled();
    expect(mockGetBalanceReconcileWarnings).not.toHaveBeenCalled();
    expect(result.current?.netWorth.netWorth).toBeUndefined();
    expect(result.current?.reconcile.mismatches).toEqual([]);

    await unmount();
  });
});

describe('useBudgets / useBudgetProgress', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('loads budgets and progress into their query keys', async () => {
    mockGetBudgets.mockResolvedValue(SAMPLE_BUDGETS);
    mockGetBudgetProgress.mockResolvedValue(SAMPLE_BUDGET_PROGRESS);
    const { result, queryClient, unmount } = await renderHook(() => ({
      budgets: hooks.useBudgets(),
      progress: hooks.useBudgetProgress(),
    }));

    expect(mockGetBudgets).toHaveBeenCalledWith();
    expect(mockGetBudgetProgress).toHaveBeenCalledWith();
    expect(result.current?.budgets.budgets).toEqual(SAMPLE_BUDGETS);
    expect(result.current?.progress.budgetProgress).toEqual(
      SAMPLE_BUDGET_PROGRESS,
    );
    expect(queryClient.getQueryData(QUERY_KEYS.budgets)).toEqual(
      SAMPLE_BUDGETS,
    );
    expect(queryClient.getQueryData(QUERY_KEYS.budgetProgress)).toEqual(
      SAMPLE_BUDGET_PROGRESS,
    );

    await unmount();
  });

  test('skips both queries when disabled', async () => {
    const { result, unmount } = await renderHook(() => ({
      budgets: hooks.useBudgets(false),
      progress: hooks.useBudgetProgress(false),
    }));

    expect(mockGetBudgets).not.toHaveBeenCalled();
    expect(mockGetBudgetProgress).not.toHaveBeenCalled();
    expect(result.current?.budgets.budgets).toEqual([]);
    expect(result.current?.progress.budgetProgress).toEqual([]);

    await unmount();
  });
});

describe('useFinancialGoals', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('loads goals into QUERY_KEYS.financialGoals', async () => {
    mockGetFinancialGoals.mockResolvedValue(SAMPLE_GOALS);
    const { result, queryClient, unmount } = await renderHook(() =>
      hooks.useFinancialGoals(),
    );

    expect(mockGetFinancialGoals).toHaveBeenCalledWith();
    expect(result.current?.financialGoals).toEqual(SAMPLE_GOALS);
    expect(queryClient.getQueryData(QUERY_KEYS.financialGoals)).toEqual(
      SAMPLE_GOALS,
    );

    await unmount();
  });

  test('does not hit the bridge when disabled', async () => {
    const { result, unmount } = await renderHook(() =>
      hooks.useFinancialGoals(false),
    );

    expect(mockGetFinancialGoals).not.toHaveBeenCalled();
    expect(result.current?.financialGoals).toEqual([]);

    await unmount();
  });
});

describe('useRules', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('loads rules into QUERY_KEYS.rules', async () => {
    mockGetRules.mockResolvedValue(SAMPLE_RULES);
    const { result, queryClient, unmount } = await renderHook(() =>
      hooks.useRules(),
    );

    expect(mockGetRules).toHaveBeenCalledWith();
    expect(result.current?.rules).toEqual(SAMPLE_RULES);
    expect(queryClient.getQueryData(QUERY_KEYS.rules)).toEqual(SAMPLE_RULES);

    await unmount();
  });

  test('does not hit the bridge when disabled', async () => {
    const { result, unmount } = await renderHook(() => hooks.useRules(false));

    expect(mockGetRules).not.toHaveBeenCalled();
    expect(result.current?.rules).toEqual([]);

    await unmount();
  });
});

describe('usePendingTransactions / useRecognitionStatus', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('loads pending list with the same page params as ReviewScreen', async () => {
    mockGetPendingTransactions.mockResolvedValue(SAMPLE_PENDING);
    const { result, queryClient, unmount } = await renderHook(() =>
      hooks.usePendingTransactions(),
    );

    expect(mockGetPendingTransactions).toHaveBeenCalledTimes(1);
    expect(mockGetPendingTransactions).toHaveBeenCalledWith({
      page: 1,
      limit: 50,
    });
    expect(result.current?.pendingTransactions).toEqual(SAMPLE_PENDING.items);
    expect(result.current?.total).toBe(1);
    expect(result.current?.hasMore).toBe(false);
    expect(
      queryClient.getQueryData(QUERY_KEYS.recognition.pending),
    ).toEqual(SAMPLE_PENDING);

    await unmount();
  });

  test('loads recognition status through nativeRecognition', async () => {
    mockGetRecognitionStatus.mockResolvedValue(SAMPLE_RECOGNITION_STATUS);
    const { result, queryClient, unmount } = await renderHook(() =>
      hooks.useRecognitionStatus(),
    );

    expect(mockGetRecognitionStatus).toHaveBeenCalledWith();
    expect(result.current?.recognitionStatus).toEqual(
      SAMPLE_RECOGNITION_STATUS,
    );
    expect(queryClient.getQueryData(QUERY_KEYS.recognition.status)).toEqual(
      SAMPLE_RECOGNITION_STATUS,
    );

    await unmount();
  });

  test('skips both recognition queries when disabled', async () => {
    const { result, unmount } = await renderHook(() => ({
      pending: hooks.usePendingTransactions(false),
      status: hooks.useRecognitionStatus(false),
    }));

    expect(mockGetPendingTransactions).not.toHaveBeenCalled();
    expect(mockGetRecognitionStatus).not.toHaveBeenCalled();
    expect(result.current?.pending.pendingTransactions).toEqual([]);
    expect(result.current?.status.recognitionStatus).toBeUndefined();

    await unmount();
  });
});

describe('hooks barrel', () => {
  test('exports domain hooks plus previously missing grid and assets hooks', () => {
    expect(typeof hooks.useAccounts).toBe('function');
    expect(typeof hooks.useNetWorth).toBe('function');
    expect(typeof hooks.useBalanceReconcileWarnings).toBe('function');
    expect(typeof hooks.useBudgets).toBe('function');
    expect(typeof hooks.useBudgetProgress).toBe('function');
    expect(typeof hooks.useFinancialGoals).toBe('function');
    expect(typeof hooks.useRules).toBe('function');
    expect(typeof hooks.usePendingTransactions).toBe('function');
    expect(typeof hooks.useRecognitionStatus).toBe('function');
    expect(typeof hooks.useDailyGridData).toBe('function');
    expect(typeof hooks.useDailyBills).toBe('function');
    expect(typeof hooks.useMonthlyGridData).toBe('function');
    expect(typeof hooks.useYearlyGridData).toBe('function');
    expect(typeof hooks.useAssetsData).toBe('function');
    expect(typeof hooks.resolveDailyBillsTotal).toBe('function');
  });
});
