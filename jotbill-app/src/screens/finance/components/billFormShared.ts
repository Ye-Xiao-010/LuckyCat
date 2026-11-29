/**
 * 创建/编辑账单表单的共享常量与分类工具（供 CreateBillScreen 与柔光布局复用）
 */
import { DEFAULT_CATEGORIES } from '../../../constants/app';
import type { Category } from '../../../native';

/** 固定分类列表（图标统一出自 constants/app.ts 的 DEFAULT_CATEGORIES）。 */
export const FIXED_CATEGORIES = DEFAULT_CATEGORIES.EXPENSE.map(({ icon, name }) => ({
  icon,
  name,
}));

/** 阶段五 T7：手动表单支持的交易类型（转账/还款需要双账户，退款/手续费走待确认链路）。 */
export type BillFormType = 'expense' | 'income' | 'transfer' | 'repayment';

/** 类型选项标签（阶段五 T7 双账户语义）。 */
export const FORM_TYPE_OPTIONS: Array<{ value: BillFormType; label: string }> = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'transfer', label: '转账' },
  { value: 'repayment', label: '还款' },
];

/** 合并预设分类与自定义分类（预设在前并保持固定顺序，自定义按原顺序追加）。 */
export function buildCategoryList(categories: Category[]): Category[] {
  const mergedCategories: Category[] = [];
  FIXED_CATEGORIES.forEach(fixedCat => {
    const matchedCategory = categories.find(cat => cat.name === fixedCat.name);
    if (matchedCategory) {
      mergedCategories.push(matchedCategory);
    }
  });
  const customCategories = categories.filter(
    cat => !FIXED_CATEGORIES.some(fixed => fixed.name === cat.name),
  );
  return [...mergedCategories, ...customCategories];
}

/** 子分类展示排序:预设子分类在前,自定义在后;同组内按 sortOrder 升序 */
export function sortCategoryChildren(children: Category[]): Category[] {
  return [...children].sort(
    (a, b) =>
      Number(b.isDefault) - Number(a.isDefault) || a.sortOrder - b.sortOrder,
  );
}
