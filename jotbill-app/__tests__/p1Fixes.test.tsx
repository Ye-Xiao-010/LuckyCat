/**
 * P1 修复回归测试（账务口径 / 时区显示 / 缓存同步 / 顺序弹窗）
 *
 * 覆盖：
 * 1. DailyView 报表账单按本地日期映射，不直接截断 UTC ISO；
 * 2. BillItem type="neutral" 金额不带正负号；
 * 3. AlertModal 先 onClose 再 onPress，回调中打开的新弹窗不会被误关；
 * 4. invalidateCache.bills/categories 失效下钻与日账单缓存；
 * 5. App 订阅 onBillDeleted 并触发账单缓存失效；
 * 6. useDailyBills 的 total 扣除被过滤的转账/还款/调整；
 * 7. AllBillsScreen 账单类型三态映射。
 */
import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AlertProvider, ThemeProvider, useAlert } from '../src/providers';
import { AlertModal } from '../src/components/modals/AlertModal';
import BillItem from '../src/components/business/BillItem';
import { toBillItemType } from '../src/screens/finance/AllBillsScreen';
import { toBillItemData } from '../src/screens/reports/DailyView';
import {
  resolveDailyBillsTotal,
  type ReportBill,
} from '../src/hooks/useIncomeExpenseData';
import { invalidateCache, queryClient } from '../src/lib/queryClient';
import {
  BILL_CACHE_INVALIDATION_EVENTS,
  subscribeToBillCacheInvalidation,
} from '../App';
import { formatDate } from '../src/utils/format';

function collectTexts(renderer: ReactTestRenderer.ReactTestRenderer): string[] {
  return renderer.root.findAllByType(Text).map(node => {
    const children = node.props.children;
    if (Array.isArray(children)) {
      return children.map(child => (child == null ? '' : String(child))).join('');
    }
    return children == null ? '' : String(children);
  });
}

async function renderWithTheme(node: React.ReactElement) {
  await AsyncStorage.clear();
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(<ThemeProvider>{node}</ThemeProvider>);
  });
  const unmount = async () => {
    await act(async () => {
      renderer.unmount();
    });
  };
  return { renderer, unmount };
}

describe('DailyView 本地日期映射', () => {
  it('UTC ISO 按本地时区格式化，不再直接 split("T")[0] 误判为前一天', () => {
    const iso = '2026-10-10T17:30:00.000Z';
    const bill: ReportBill = {
      id: 'bill-utc',
      amount: 12.5,
      type: 'expense',
      date: iso,
      description: '夜宵',
      category: { name: '餐饮', icon: 'utensils' },
    };

    const mapped = toBillItemData(bill);

    expect(mapped.date).toBe(formatDate(new Date(iso)));
    // 东八区等 UTC 东侧时区：2026-10-10T17:30Z 已是本地 10-11 凌晨
    if (new Date(iso).getTimezoneOffset() < 0) {
      expect(mapped.date).toBe('2026-10-11');
      expect(mapped.date).not.toBe(iso.split('T')[0]);
    }
    expect(mapped.category).toBe('餐饮');
    expect(mapped.icon).toBe('utensils');
  });

  it('无法解析的日期回退到原字符串截断，不丢数据', () => {
    const mapped = toBillItemData({
      id: 'bill-bad',
      amount: 1,
      type: 'income',
      date: 'not-a-date',
    });

    expect(mapped.date).toBe('not-a-date');
    expect(mapped.category).toBe('未分类');
  });
});

describe('BillItem neutral 类型', () => {
  it('转账/还款等 neutral 金额不带 + / - 前缀，收入/支出保持符号', async () => {
    const { renderer, unmount } = await renderWithTheme(
      <>
        <BillItem
          bill={{
            id: 'neutral',
            category: '转账',
            amount: 500,
            type: 'neutral',
            date: '11月13日',
            icon: '',
          }}
        />
        <BillItem
          bill={{
            id: 'income',
            category: '工资',
            amount: 500,
            type: 'income',
            date: '11月13日',
            icon: 'banknote',
          }}
        />
        <BillItem
          bill={{
            id: 'expense',
            category: '餐饮',
            amount: 500,
            type: 'expense',
            date: '11月13日',
            icon: 'utensils',
          }}
        />
      </>,
    );

    const texts = collectTexts(renderer);

    expect(texts).toContain('¥500.00');
    expect(texts).toContain('+¥500.00');
    expect(texts).toContain('-¥500.00');
    // 只有 neutral 行渲染出不带符号的 ¥500.00
    expect(texts.filter(text => text === '¥500.00')).toHaveLength(1);

    await unmount();
  });
});

describe('AlertModal 顺序弹窗', () => {
  it('按钮点击先 onClose 再 onPress', async () => {
    const calls: string[] = [];
    const { renderer, unmount } = await renderWithTheme(
      <AlertModal
        visible
        message="第一弹窗"
        buttons={[{ text: '确定', onPress: () => calls.push('onPress') }]}
        onClose={() => calls.push('onClose')}
      />,
    );

    const button = renderer.root
      .findAllByType(TouchableOpacity)
      .find(node => node.findAllByType(Text).some(text => text.props.children === '确定'));

    await act(async () => {
      button!.props.onPress();
    });

    expect(calls).toEqual(['onClose', 'onPress']);
    await unmount();
  });

  it('确认回调中立即 alert() 的第二个弹窗不会被随后 onClose 误关', async () => {
    let alertApi!: ReturnType<typeof useAlert>;
    function AlertProbe() {
      alertApi = useAlert();
      return null;
    }

    const { renderer, unmount } = await renderWithTheme(
      <AlertProvider>
        <AlertProbe />
      </AlertProvider>,
    );

    await act(async () => {
      alertApi.confirm('提示', '第一弹窗', () => {
        alertApi.alert('第二弹窗');
      });
    });
    expect(collectTexts(renderer)).toContain('第一弹窗');

    const confirmButton = renderer.root
      .findAllByType(TouchableOpacity)
      .find(node => node.findAllByType(Text).some(text => text.props.children === '确定'));
    expect(confirmButton).toBeTruthy();

    await act(async () => {
      confirmButton!.props.onPress();
    });

    const texts = collectTexts(renderer);
    expect(texts).toContain('第二弹窗');
    expect(texts).not.toContain('第一弹窗');

    await unmount();
  });
});

describe('缓存失效补齐', () => {
  it('invalidateCache.bills() 失效报表分类下钻缓存', () => {
    const spy = jest
      .spyOn(queryClient, 'invalidateQueries')
      .mockResolvedValue(undefined);

    invalidateCache.bills();

    expect(spy).toHaveBeenCalledWith({
      queryKey: ['soft-report-category-drill'],
    });
    spy.mockRestore();
  });

  it('invalidateCache.categories() 失效日/月/年网格、首页与分类下钻缓存', () => {
    const spy = jest
      .spyOn(queryClient, 'invalidateQueries')
      .mockResolvedValue(undefined);

    invalidateCache.categories();

    for (const queryKey of [
      ['daily-bills'],
      ['daily-grid'],
      ['monthly-grid'],
      ['yearly-grid'],
      ['dashboard'],
      ['soft-report-category-drill'],
    ]) {
      expect(spy).toHaveBeenCalledWith({ queryKey });
    }
    spy.mockRestore();
  });
});

describe('App 账单事件订阅', () => {
  it('订阅列表包含 onBillDeleted，且删除事件会触发账单缓存失效', () => {
    const invalidateSpy = jest
      .spyOn(invalidateCache, 'bills')
      .mockImplementation(() => undefined);
    const listeners = new Map<string, () => void>();
    const remove = jest.fn();
    const emitter = {
      addListener: jest.fn((event: string, listener: () => void) => {
        listeners.set(event, listener);
        return { remove };
      }),
    };

    const subscriptions = subscribeToBillCacheInvalidation(emitter);

    expect(BILL_CACHE_INVALIDATION_EVENTS).toContain('onBillDeleted');
    expect(Array.from(listeners.keys())).toEqual([
      'onBillCreated',
      'onBillUpdated',
      'onBillDeleted',
    ]);

    listeners.get('onBillDeleted')?.();
    expect(invalidateSpy).toHaveBeenCalledTimes(1);

    subscriptions.forEach(subscription => subscription.remove());
    expect(remove).toHaveBeenCalledTimes(3);
    invalidateSpy.mockRestore();
  });
});

describe('useDailyBills 的 total 口径', () => {
  it('无更多页时 total 等于可见笔数，扣除被过滤的转账/调整', () => {
    expect(
      resolveDailyBillsTotal(
        { items: [{}, {}, {}], total: 3, hasMore: false },
        2,
      ),
    ).toBe(2);
  });

  it('有更多页时扣除本页已过滤条数，保留真正未展示的笔数', () => {
    expect(
      resolveDailyBillsTotal(
        { items: Array.from({ length: 100 }, () => ({})), total: 120, hasMore: true },
        95,
      ),
    ).toBe(115);
  });

  it('有更多页但剩余项全被过滤时，不把隐藏的转账算成更多记录', () => {
    expect(
      resolveDailyBillsTotal(
        { items: Array.from({ length: 100 }, () => ({})), total: 100, hasMore: true },
        97,
      ),
    ).toBe(97);
  });

  it('total 不会低于可见笔数', () => {
    expect(
      resolveDailyBillsTotal(
        { items: Array.from({ length: 5 }, () => ({})), total: 5, hasMore: true },
        2,
      ),
    ).toBe(2);
  });
});

describe('AllBillsScreen 三态类型映射', () => {
  it('income/refund 归收入，expense/fee 归支出，其余归中性', () => {
    expect(toBillItemType('income')).toBe('income');
    expect(toBillItemType('refund')).toBe('income');
    expect(toBillItemType('expense')).toBe('expense');
    expect(toBillItemType('fee')).toBe('expense');
    expect(toBillItemType('transfer')).toBe('neutral');
    expect(toBillItemType('repayment')).toBe('neutral');
    expect(toBillItemType('adjustment')).toBe('neutral');
  });
});
