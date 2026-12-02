/**
 * AIChatScreen 内部共享的展示类型。
 * 从 AIChatScreen.tsx 原样抽出，供屏幕与子组件共用，避免循环依赖。
 */
import type { ParsedBill } from '../../types/ai';

// 账单数据类型（带临时 ID 用于编辑）
export interface BillItem extends ParsedBill {
  id: string;
  categoryIcon?: string;
  categoryId?: string;
  /**
   * 记账账户。
   *
   * `LedgerRepository.validateBillAccounts` 无条件要求 accountId
   * （缺失即抛 LedgerValidationException），而本路径此前**根本没传** ——
   * 导致 AI 对话提出的每一笔账单保存时都被原生拒绝，入口三 100% 不可用。
   * 用户可选；未选时由 [handleSaveAllBills] 回落到默认账户（与其他入口同口径）。
   */
  accountId?: string;
}

// 流式步骤类型
export interface StreamStep {
  id: string;
  type: 'thinking' | 'tool_call';
  label: string;
  startTime: number;
  endTime?: number;
  isActive: boolean;
  thinkingContent?: string;
}

// 消息类型
export interface Message {
  id: string;
  type: 'text' | 'bills' | 'bill_list' | 'statistics' | 'accounts' | 'budgets' | 'goals' | 'loading' | 'error' | 'streaming';
  content?: string;
  imageUrls?: string[];
  bills?: BillItem[];
  billListData?: any;
  statisticsData?: any;
  accountsData?: any;
  budgetsData?: any;
  goalsData?: any;
  isUser: boolean;
  isHistorical?: boolean;
  timestamp: Date;
  streamSteps?: StreamStep[];
  streamingText?: string;
  isStreamComplete?: boolean;
  totalThinkingMs?: number;
}
