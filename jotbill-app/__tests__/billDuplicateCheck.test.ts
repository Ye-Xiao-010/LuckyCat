/**
 * 共享查重（findDuplicateBills）测试
 *
 * 覆盖：同日同额同向命中、超出当日时间窗口不命中、方向不同不命中、
 * 金额不同不命中，以及同一天命中多条时的提示上限。
 */
import type { Bill, BillFilter, PaginatedResponse } from '../src/native';

const mockGetBills = jest.fn();

jest.mock('../src/native', () => ({
  nativeData: {
    getBills: (...args: unknown[]) => mockGetBills(...args),
  },
}));

import { findDuplicateBills } from '../src/lib/billDuplicateCheck';

function makeBill(
  id: string,
  occurredAt: string,
  amountMinor: number,
  type: Bill['type'],
): Bill {
  return {
    id,
    amountMinor,
    type,
    occurredAt,
    sourceType: 'manual',
    createdAt: occurredAt,
    updatedAt: occurredAt,
    version: 1,
  };
}

/** 模拟原生按 startDate/endDate 时间窗口过滤（窗口外账单不会被返回）。 */
function mockExistingBills(bills: Bill[]) {
  mockGetBills.mockImplementation(
    async (filter: BillFilter): Promise<PaginatedResponse<Bill>> => {
      const start = filter.startDate ? new Date(filter.startDate).getTime() : -Infinity;
      const end = filter.endDate ? new Date(filter.endDate).getTime() : Infinity;
      const items = bills.filter(bill => {
        const at = new Date(bill.occurredAt).getTime();
        return at >= start && at <= end;
      });
      return {
        items,
        total: items.length,
        page: 1,
        limit: filter.limit ?? 500,
        hasMore: false,
      };
    },
  );
}

const SAME_DAY_ISO = new Date(2026, 10, 13, 12, 0, 0).toISOString();
const PREV_DAY_ISO = new Date(2026, 10, 12, 12, 0, 0).toISOString();

describe('findDuplicateBills', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('同日 + 同额 + 同向命中，返回含描述的提示文案', async () => {
    mockExistingBills([makeBill('existing', SAME_DAY_ISO, 3800, 'expense')]);

    const hits = await findDuplicateBills([
      { amount: 38, type: 'expense', date: '2026-11-13', description: '牛肉面' },
    ]);

    expect(hits).toEqual(['牛肉面 ¥38.00']);
    expect(mockGetBills).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 500 }),
    );
  });

  it('超出当日时间窗口不命中（昨日同额同向不算重复）', async () => {
    mockExistingBills([makeBill('yesterday', PREV_DAY_ISO, 3800, 'expense')]);

    const hits = await findDuplicateBills([
      { amount: 38, type: 'expense', date: '2026-11-13', description: '牛肉面' },
    ]);

    expect(hits).toEqual([]);
  });

  it('同额但收支方向不同不命中', async () => {
    mockExistingBills([makeBill('existing', SAME_DAY_ISO, 3800, 'income')]);

    const hits = await findDuplicateBills([
      { amount: 38, type: 'expense', date: '2026-11-13', description: '牛肉面' },
    ]);

    expect(hits).toEqual([]);
  });

  it('同日同向但金额不同不命中', async () => {
    mockExistingBills([makeBill('existing', SAME_DAY_ISO, 3900, 'expense')]);

    const hits = await findDuplicateBills([
      { amount: 38, type: 'expense', date: '2026-11-13', description: '牛肉面' },
    ]);

    expect(hits).toEqual([]);
  });

  it('元转分四舍五入后再比对（38.00 元 = 3800 分）', async () => {
    mockExistingBills([makeBill('existing', SAME_DAY_ISO, 3800, 'expense')]);

    const hits = await findDuplicateBills([
      { amount: 38.0, type: 'expense', date: '2026-11-13' },
    ]);

    expect(hits).toEqual(['未命名 ¥38.00']);
  });

  it('命中提示最多 5 条，避免弹窗文案无限增长', async () => {
    mockExistingBills([makeBill('existing', SAME_DAY_ISO, 1000, 'expense')]);

    const hits = await findDuplicateBills(
      Array.from({ length: 8 }, (_, index) => ({
        amount: 10,
        type: 'expense' as const,
        date: '2026-11-13',
        description: `条目${index + 1}`,
      })),
    );

    expect(hits).toHaveLength(5);
    expect(mockGetBills).toHaveBeenCalledTimes(5);
  });
});
