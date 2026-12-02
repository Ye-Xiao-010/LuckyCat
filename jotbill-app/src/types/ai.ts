/**
 * AI 相关类型定义
 */

// 支持的 AI 服务商（与原生 AiModule / AiEndpointResolver 保持一致）
export type AIProvider =
  | 'qwen'
  | 'glm'
  | 'siliconflow'
  | 'deepseek'
  | 'custom';

// AI 模型配置
export interface AIModelConfig {
  id: string;
  name: string;
  provider: AIProvider;
  model: string;
  apiKey?: string;
  apiBaseUrl?: string;
  isDefault: boolean;
  supportsVision: boolean;
  createdAt: string;
  updatedAt: string;
}

// 创建 AI 配置请求
export interface CreateAIConfigDto {
  name: string;
  provider: AIProvider;
  apiKey: string;
  apiBaseUrl?: string;
  model: string;
  supportsVision?: boolean;
  isDefault?: boolean;
}

// 更新 AI 配置请求
export interface UpdateAIConfigDto {
  name?: string;
  provider?: AIProvider;
  apiKey?: string;
  apiBaseUrl?: string;
  model?: string;
  supportsVision?: boolean;
  isDefault?: boolean;
}

export const GLM_DEFAULT_MODEL = 'glm-4v-flash';
// 智谱视觉模型列表，保留新旧配置可选项。
export const GLM_MODEL_OPTIONS = [GLM_DEFAULT_MODEL, 'glm-4.6v-flash'];

// 解析账单请求
export interface ParseBillRequest {
  type: 'image' | 'text';
  content: string;
  configId?: number;
}

// 解析后的账单
export interface ParsedBill {
  amount: number;
  type: 'income' | 'expense';
  categoryName: string;
  accountName?: string;
  description: string;
  date: string;
}

// 测试连接结果
export interface TestConnectionResult {
  success: boolean;
  message: string;
  latencyMs?: number;
}

// ========== 聊天会话相关类型 ==========

// 聊天会话
export interface ChatSession {
  id: string;
  userId?: string;
  title: string | null;
  aiConfigId: string | null;
  isActive: boolean;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: { messages: number };
}

// 聊天消息（服务端）
export interface ChatMessageData {
  id: string;
  sessionId: string;
  seqNum: number;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  toolCalls: ToolCallData[] | null;
  toolCallId: string | null;
  toolName: string | null;
  toolResult: ToolResultData | null;
  imageUrl: string | null;
  createdAt: string;
}

// 工具调用
export interface ToolCallData {
  id: string;
  name: string;
  arguments: Record<string, any>;
}

// 工具执行结果
export interface ToolResultData {
  success: boolean;
  data: any;
  message: string;
}

// 聊天请求
export interface ChatRequest {
  content: string;
  sessionId?: string;
  configId?: string;
  imageBase64List?: string[];
}

// 聊天响应
export interface ChatResponseData {
  sessionId: string;
  content: string;
  toolResults: Array<{
    toolCallId: string;
    toolName: string;
    result: ToolResultData;
  }>;
}

// ========== SSE 流式回调 ==========

export interface StreamCallbacks {
  onSessionCreated?: (data: { sessionId: string }) => void;
  onThinking?: (data: { round: number }) => void;
  onThinkingDelta?: (data: { content: string }) => void;
  onTextDelta?: (data: { content: string }) => void;
  onToolCallStart?: (data: { toolCallId: string; toolName: string }) => void;
  onToolResult?: (data: {
    toolCallId: string;
    toolName: string;
    result: ToolResultData;
  }) => void;
  onDone?: (data: { sessionId: string; thinkingTimeMs: number; cancelled?: boolean }) => void;
  onError?: (data: { message: string }) => void;
}

/** 服务商预设配置：UI 表单与模型列表的唯一真源。 */
export interface AiProviderPreset {
  value: AIProvider;
  /** 展示名称 */
  name: string;
  /** 表单内的一句话说明 */
  description: string;
  /** 默认 API 地址 */
  baseUrl: string;
  /** 切换服务商时优先选中的模型 */
  defaultModel: string;
  /** 可选模型列表；为空时表单允许手填模型名（自定义服务商） */
  models: string[];
  supportsVision: boolean;
  /** API Key 输入框占位文案 */
  apiKeyPlaceholder: string;
}

// 各类服务商预设（与原生 AiModule/AiEndpointResolver 支持的四家保持一致）
export const AI_PROVIDER_PRESETS: Record<AIProvider, AiProviderPreset> = {
  qwen: {
    value: 'qwen',
    name: '通义千问',
    description: '阿里云百炼 DashScope，视觉模型可识别账单截图',
    baseUrl: 'https://dashscope.aliyuncs.com',
    defaultModel: 'qwen-plus',
    models: ['qwen-plus', 'qwen-turbo', 'qwen-max', 'qwen-vl-plus', 'qwen3-omni-flash'],
    supportsVision: true,
    apiKeyPlaceholder: '请输入 DashScope API Key',
  },
  deepseek: {
    value: 'deepseek',
    name: 'DeepSeek',
    description: 'DeepSeek 官方 API，推理与对话模型',
    baseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    supportsVision: false,
    apiKeyPlaceholder: '请输入 DeepSeek API Key',
  },
  glm: {
    value: 'glm',
    name: '智谱 GLM',
    description: '智谱开放平台，GLM 视觉模型可识别账单截图',
    baseUrl: 'https://open.bigmodel.cn',
    defaultModel: GLM_DEFAULT_MODEL,
    models: [...GLM_MODEL_OPTIONS, 'glm-4-flash', 'glm-4-voice'],
    supportsVision: true,
    apiKeyPlaceholder: '请输入智谱 API Key',
  },
  siliconflow: {
    value: 'siliconflow',
    name: 'SiliconFlow',
    description: '硅基流动模型聚合平台，可选开源推理模型',
    baseUrl: 'https://api.siliconflow.cn',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    models: [
      'Qwen/Qwen2.5-7B-Instruct',
      'Qwen/Qwen2.5-VL-72B-Instruct',
      'deepseek-ai/DeepSeek-V3',
      'deepseek-ai/DeepSeek-R1',
    ],
    supportsVision: false,
    apiKeyPlaceholder: '请输入 SiliconFlow API Key',
  },
  custom: {
    value: 'custom',
    name: '自定义服务商',
    description: '兼容 OpenAI 协议的任意服务地址，模型名需手填',
    baseUrl: '',
    defaultModel: '',
    models: [],
    supportsVision: false,
    apiKeyPlaceholder: '请输入服务商 API Key',
  },
};

/** 按记录声明顺序排列的预设列表，供表单选择器直接渲染。 */
export const AI_PROVIDER_PRESET_LIST: AiProviderPreset[] = Object.values(AI_PROVIDER_PRESETS);
