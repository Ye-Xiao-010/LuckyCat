/**
 * 第二档 · 轨道 A（性能热点）回归测试
 *
 * 覆盖：
 * 1. AllBillsScreen 首屏只发第 1 页请求（不再 while(hasMore) 连续拉全量），
 *    onEndReached 才追加第 2 页，并按 bill.id 去重合并；
 * 2. DailyView 使用单个虚拟化 FlatList 渲染明细；截断提示按钮跳转「全部账单」；
 *    无收支明细时展示「当天无收支记录」；
 * 3. BillItem 与列表使用的 AccountBadge 均已由 React.memo 包裹。
 */
import React from 'react';
import { FlatList, SectionList, Text, TouchableOpacity } from 'react-native';
import ReactTestRenderer from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AlertProvider,
  DisplayPreferencesProvider,
  ThemeProvider,
  ToastProvider,
} from '../src/providers';
import AllBillsScreen, { PAGE_SIZE } from '../src/screens/finance/AllBillsScreen';
import DailyView from '../src/screens/reports/DailyView';
import BillItem from '../src/components/business/BillItem';
import AccountBadge, {
  MemoizedAccountBadge,
} from '../src/components/business/AccountBadge';
import type { Account, Bill, Category } from '../src/native';

const mockNavigate = jest.fn();
const mockUseFocusEffect = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
  useRoute: () => ({ params: {} }),
  useFocusEffect: (...args: unknown[]) => mockUseFocusEffect(...args),
  useIsFocused: () => false,
}));

const mockGetBills = jest.fn();
const mockGetBillStatistics = jest.fn();
const mockGetCategories = jest.fn();
const mockGetAccounts = jest.fn();

jest.mock('../src/native', () => ({
  nativeData: {
    getBills: (...args: unknown[]) => mockGetBills(...args),
    getBillStatistics: (...args: unknown[]) => mockGetBillStatistics(...args),
    getCategories: (...args: unknown[]) => mockGetCategories(...args),
    getAccounts: (...args: unknown[]) => mockGetAccounts(...args),
  },
}));

/** React.memo 的默认导出是 memo 对象；fiber.type 指向内层组件，这里取出用于查找。 */
const BillItemInner = (BillItem as unknown as {
  type: React.ComponentType<any>;
}).type;

const SAMPLE_CATEGORIES: Category[] = [
  {
    id: 'cat-food',
    name: '餐饮',
    type: 'expense',
    icon: 'utensils',
    color: '#FF6B6B',
    isDefault: true,
    sortOrder: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  },
];

const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: 'acc-wechat',
    name: '微信零钱',
    subtype: 'e_wallet',
    kind: 'asset',
    initialBalanceMinor: 0,
    currentBalanceMinor: 82000,
    currency: 'CNY',
    icon: 'brand:wechat',
    color: '#00A67E',
    sortOrder: 0,
    isActive: true,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  },
];

function makeBill(id: string, amountMinor = 2850): Bill {
  const iso = '2026-11-24T04:32:00.000Z';
  return {
    id,
    amountMinor,
    type: 'expense',
    categoryId: 'cat-food',
    accountId: 'acc-wechat',
    description: `账单 ${id}`,
    sourceType: 'manual',
    occurredAt: iso,
    version: 1,
    createdAt: iso,
    updatedAt: iso,
  };
}

function collectTexts(node: ReactTestRenderer.ReactTestInstance): string[] {
  return node.findAllByType(Text).map(t => {
    const children = t.props.children;
    if (Array.isArray(children)) {
      return children.map(c => (c == null ? '' : String(c))).join('');
    }
    return children == null ? '' : String(children);
  });
}

async function flushMicrotasks() {
  for (let i = 0; i < 4; i += 1) {
    await ReactTestRenderer.act(async () => {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    });
  }
}

async function renderWithProviders(node: React.ReactElement) {
  await AsyncStorage.clear();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    renderer = ReactTestRenderer.create(
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <DisplayPreferencesProvider>
            <ToastProvider>
              <AlertProvider>{node}</AlertProvider>
            </ToastProvider>
          </DisplayPreferencesProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    );
  });
  await flushMicrotasks();
  const unmount = async () => {
    await ReactTestRenderer.act(async () => {
      renderer.unmount();
    });
    client.clear();
  };
  return { renderer, unmount };
}

function readSectionRows(
  renderer: ReactTestRenderer.ReactTestRenderer,
): Bill[] {
  const sectionList = renderer.root.findByType(SectionList);
  return (sectionList.props.sections as Array<{ data: Array<{ bill: Bill }> }>)
    .flatMap(section => section.data.map(row => row.bill));
}

describe('AllBillsScreen 增量分页', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCategories.mockResolvedValue(SAMPLE_CATEGORIES);
    mockGetAccounts.mockResolvedValue(SAMPLE_ACCOUNTS);
    mockUseFocusEffect.mockImplementation(
      (effect: () => void | (() => void)) => {
        React.useEffect(() => effect(), [effect]);
      },
    );
  });

  afterEach(() => {
    mockUseFocusEffect.mockReset();
  });

  it('首屏只请求第 1 页，滚动到底后才追加第 2 页并按 id 去重', async () => {
    const pageOne = Array.from({ length: PAGE_SIZE }, (_, index) =>
      makeBill(`bill-${index}`),
    );
    // 第 2 页故意包含一条与第 1 页重复的 id（分页边界重叠）
    const pageTwo = [
      makeBill('bill-0'),
      makeBill(`bill-${PAGE_SIZE}`),
      makeBill(`bill-${PAGE_SIZE + 1}`),
    ];

    mockGetBills.mockImplementation((filter: { page?: number }) =>
      Promise.resolve(
        filter.page === 2
          ? {
              items: pageTwo,
              total: PAGE_SIZE + 2,
              page: 2,
              limit: PAGE_SIZE,
              hasMore: false,
            }
          : {
              items: pageOne,
              total: PAGE_SIZE + 2,
              page: 1,
              limit: PAGE_SIZE,
              hasMore: true,
            },
      ),
    );

    const { renderer, unmount } = await renderWithProviders(<AllBillsScreen />);

    // 关键回归：首屏只发一次请求，page=1、limit=PAGE_SIZE，不再 while 循环拉全量
    expect(mockGetBills).toHaveBeenCalledTimes(1);
    expect(mockGetBills).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, limit: PAGE_SIZE }),
    );
    expect(readSectionRows(renderer)).toHaveLength(PAGE_SIZE);

    // 触发触底加载：追加第 2 页
    await ReactTestRenderer.act(async () => {
      await renderer.root.findByType(SectionList).props.onEndReached();
    });
    await flushMicrotasks();

    expect(mockGetBills).toHaveBeenCalledTimes(2);
    expect(mockGetBills.mock.calls[1][0]).toEqual(
      expect.objectContaining({ page: 2, limit: PAGE_SIZE }),
    );

    const rows = readSectionRows(renderer);
    // 第 2 页 3 条中有 1 条与第 1 页重复，去重后只新增 2 条
    expect(rows).toHaveLength(PAGE_SIZE + 2);
    expect(new Set(rows.map(bill => bill.id)).size).toBe(rows.length);

    // hasMore=false 后再次触底不应再发请求
    await ReactTestRenderer.act(async () => {
      await renderer.root.findByType(SectionList).props.onEndReached();
    });
    expect(mockGetBills).toHaveBeenCalledTimes(2);

    await unmount();
  });
});

describe('DailyView 虚拟化列表', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetCategories.mockResolvedValue(SAMPLE_CATEGORIES);
    mockGetAccounts.mockResolvedValue(SAMPLE_ACCOUNTS);
    mockGetBillStatistics.mockResolvedValue({
      totalIncome: 0,
      totalExpense: 10000,
      balance: -10000,
      incomeCount: 0,
      expenseCount: 2,
      expenseCategoryStats: [],
      incomeCategoryStats: [],
      dailyTrends: [{ date: '2026-11-24', income: 0, expense: 10000 }],
      monthlyTrends: [],
    });
  });

  it('用单个 FlatList 渲染明细，截断提示按钮跳转 AllBills', async () => {
    mockGetBills.mockResolvedValue({
      items: [makeBill('daily-1'), makeBill('daily-2')],
      total: 120,
      page: 1,
      limit: 100,
      hasMore: true,
    });

    const { renderer, unmount } = await renderWithProviders(
      <DailyView
        initialYear={2026}
        initialMonth={10}
        initialSelectedDay="2026-11-24"
      />,
    );

    // 外层不再是 ScrollView + map，而是一个虚拟化 FlatList
    expect(renderer.root.findAllByType(FlatList)).toHaveLength(1);
    expect(renderer.root.findAllByType(BillItemInner)).toHaveLength(2);

    const showAllButton = renderer.root
      .findAllByType(TouchableOpacity)
      .find(node =>
        node.findAllByType(Text).some(text => text.props.children === '查看全部账单'),
      );
    expect(showAllButton).toBeTruthy();

    await ReactTestRenderer.act(async () => {
      showAllButton!.props.onPress();
    });

    // 不再无效重拉同 100 条，而是跳到全部账单页
    expect(mockNavigate).toHaveBeenCalledWith('AllBills');

    await unmount();
  });

  it('无收支明细时显示「当天无收支记录」', async () => {
    mockGetBills.mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      limit: 100,
      hasMore: false,
    });

    const { renderer, unmount } = await renderWithProviders(
      <DailyView
        initialYear={2026}
        initialMonth={10}
        initialSelectedDay="2026-11-24"
      />,
    );

    const texts = collectTexts(renderer.root);
    expect(texts).toContain('当天无收支记录');
    expect(texts).not.toContain('当天暂无记录');
    expect(renderer.root.findAllByType(BillItemInner)).toHaveLength(0);

    await unmount();
  });
});

describe('React.memo 包裹', () => {
  it('BillItem 与列表用 AccountBadge 均已 memo 化', () => {
    expect((BillItem as unknown as { $$typeof: symbol }).$$typeof).toBe(
      Symbol.for('react.memo'),
    );
    expect(
      (MemoizedAccountBadge as unknown as { $$typeof: symbol }).$$typeof,
    ).toBe(Symbol.for('react.memo'));
    // memo 版本包裹的正是默认导出的账户微标，行为口径保持一致
    expect((MemoizedAccountBadge as unknown as { type: unknown }).type).toBe(
      AccountBadge,
    );
  });
});
