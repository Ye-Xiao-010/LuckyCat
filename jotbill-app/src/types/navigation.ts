/**
 * 全局导航类型定义
 * 统一管理所有页面的路由参数，支持类型安全的导航
 *
 * 仅声明 AppNavigator 中真实注册的 Stack.Screen；
 * 未注册的幽灵路由（Profile / BillStatistics / CategoryManagement /
 * CreateAccount / EditAccount / CreateBudget / EditBudget / About /
 * UserProfile / WebView 等）已清理，避免 navigate 到空页面。
 */

import type { Bill } from '../native';

// React Navigation 全局类型扩展
declare global {
  namespace ReactNavigation {
    interface RootParamList {
      // 主要导航
      Main: undefined;
      Settings: undefined;
      GeneralSettings: undefined;

      // 记账功能
      CreateBill: {
        bill?: Bill;
        initialType?: 'income' | 'expense';
      };
      EditBill: {
        billId: string;
      };
      AllBills:
        | {
            initialFilter?: 'all' | 'income' | 'expense';
          }
        | undefined;
      Categories: undefined;

      // 统计报表
      Reports: undefined;

      // 账单详情
      BillDetail: {
        billId: string;
      };

      // AI 助手
      AIChat: { sessionId?: string } | undefined;
      AIChatSessions: undefined;

      // 账户与设置
      Accounts: undefined;
      AiProviders: undefined;
      RuntimeStatus: undefined;
      DataManagement: undefined;
      Import: undefined;
      Rules: undefined;
      AutoBookkeeping: undefined;

      // 识别链路（阶段三）
      Review: undefined;
      AccessibilityPermission: undefined;

      // 通知权限引导（阶段四）
      NotificationPermission: undefined;

      // 预算管理
      Budgets: undefined;

      // 财务目标
      FinancialGoals: undefined;
    }
  }
}
