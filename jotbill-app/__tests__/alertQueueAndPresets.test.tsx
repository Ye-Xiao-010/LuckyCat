/**
 * AlertProvider FIFO 队列 / AI 供应商预设单源 / 查询键契约 测试
 *
 * 覆盖：
 * 1. 并发 alert() 排队顺序与逐条出队；
 * 2. 按钮回调中开启新弹窗不会被 onClose 误关（AlertModal 先 onClose 再 onPress）；
 * 3. AI_PROVIDER_PRESETS 契约完整性（qwen-max、GLM 模型列表、自定义服务商）；
 * 4. QUERY_KEYS 关键前缀与历史缓存键 100% 一致。
 */
import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import ReactTestRenderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AlertProvider, ThemeProvider, useAlert } from '../src/providers';
import {
  AI_PROVIDER_PRESETS,
  GLM_MODEL_OPTIONS,
  type AIProvider,
} from '../src/types/ai';
import { QUERY_KEYS } from '../src/lib/queryClient';

let alertApi: ReturnType<typeof useAlert> | null = null;

function Probe() {
  alertApi = useAlert();
  return null;
}

async function mountAlertProvider() {
  await AsyncStorage.clear();
  let renderer!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = ReactTestRenderer.create(
      <ThemeProvider>
        <AlertProvider>
          <Probe />
        </AlertProvider>
      </ThemeProvider>,
    );
  });
  if (!alertApi) {
    throw new Error('useAlert 未挂载');
  }
  return { renderer, api: alertApi };
}

function collectText(renderer: ReactTestRenderer.ReactTestRenderer): string {
  return renderer.root
    .findAllByType(Text)
    .map(node => {
      const children = node.props.children;
      if (Array.isArray(children)) {
        return children.filter(c => typeof c === 'string' || typeof c === 'number').join('');
      }
      return typeof children === 'string' || typeof children === 'number'
        ? String(children)
        : '';
    })
    .join(' ');
}

function findButtonByText(
  renderer: ReactTestRenderer.ReactTestRenderer,
  label: string,
) {
  return renderer.root.findAllByType(TouchableOpacity).find(btn => {
    const texts = btn.findAllByType(Text);
    return texts.some(t => {
      const c = t.props.children;
      const joined = Array.isArray(c) ? c.join('') : String(c ?? '');
      return joined === label;
    });
  });
}

describe('AlertProvider FIFO 队列', () => {
  test('连续两次 alert 依次展示，关闭后出队，队空后隐藏', async () => {
    const { renderer, api } = await mountAlertProvider();

    act(() => {
      api.alert('第一条');
      api.alert('第二条');
    });

    let text = collectText(renderer);
    expect(text).toContain('第一条');
    expect(text).not.toContain('第二条');

    const firstOk = findButtonByText(renderer, '确定');
    expect(firstOk).toBeDefined();
    act(() => {
      firstOk!.props.onPress();
    });

    text = collectText(renderer);
    expect(text).toContain('第二条');
    expect(text).not.toContain('第一条');

    const secondOk = findButtonByText(renderer, '确定');
    expect(secondOk).toBeDefined();
    act(() => {
      secondOk!.props.onPress();
    });

    text = collectText(renderer);
    expect(text).not.toContain('第一条');
    expect(text).not.toContain('第二条');

    await act(async () => {
      renderer.unmount();
    });
  });

  test('确认回调中开启新弹窗时，新弹窗不被先行的 onClose 关掉', async () => {
    const { renderer, api } = await mountAlertProvider();

    const onConfirm = jest.fn(() => {
      api.alert('后续提示');
    });

    act(() => {
      api.confirm('删除确认', '确认删除这条记录？', onConfirm);
    });
    expect(collectText(renderer)).toContain('删除确认');

    const confirmBtn = findButtonByText(renderer, '确定');
    expect(confirmBtn).toBeDefined();
    act(() => {
      confirmBtn!.props.onPress();
    });

    expect(onConfirm).toHaveBeenCalledTimes(1);
    const text = collectText(renderer);
    expect(text).toContain('后续提示');
    expect(text).not.toContain('删除确认');

    await act(async () => {
      renderer.unmount();
    });
  });
});

describe('AI_PROVIDER_PRESETS 单一真源', () => {
  test('qwen 提供 qwen-max，glm 复用 GLM_MODEL_OPTIONS', () => {
    expect(AI_PROVIDER_PRESETS.qwen.models).toContain('qwen-max');
    // glm 在 GLM_MODEL_OPTIONS 基础上扩展了对话模型（glm-4-flash / glm-4-voice）
    for (const m of GLM_MODEL_OPTIONS) {
      expect(AI_PROVIDER_PRESETS.glm.models).toContain(m);
    }
    expect(AI_PROVIDER_PRESETS.glm.defaultModel).toBe(GLM_MODEL_OPTIONS[0]);
    expect(
      AI_PROVIDER_PRESETS.siliconflow.models.some(m => m.includes('DeepSeek')),
    ).toBe(true);
    expect(AI_PROVIDER_PRESETS.custom.models).toEqual([]);
    expect(AI_PROVIDER_PRESETS.custom.baseUrl).toBe('');
  });

  test('预设结构契约一致且与 AIProvider 联合类型对齐', () => {
    const providerKeys: AIProvider[] = ['qwen', 'deepseek', 'glm', 'siliconflow', 'custom'];
    expect(Object.keys(AI_PROVIDER_PRESETS).sort()).toEqual([...providerKeys].sort());

    for (const key of providerKeys) {
      const preset = AI_PROVIDER_PRESETS[key];
      expect(preset.value).toBe(key);
      expect(preset.name.length).toBeGreaterThan(0);
      expect(preset.description.length).toBeGreaterThan(0);
      expect(preset.apiKeyPlaceholder.length).toBeGreaterThan(0);
      expect(typeof preset.baseUrl).toBe('string');
      expect(typeof preset.supportsVision).toBe('boolean');
      if (preset.models.length > 0) {
        expect(preset.models).toContain(preset.defaultModel);
      }
    }
  });
});

describe('QUERY_KEYS 与历史缓存键一致', () => {
  test('新增的批量前缀键保持原有裸字符串键值', () => {
    expect(QUERY_KEYS.accounts).toEqual(['accounts']);
    expect(QUERY_KEYS.netWorth).toEqual(['net-worth']);
    expect(QUERY_KEYS.balanceReconcileWarnings).toEqual(['balance-reconcile-warnings']);
    expect(QUERY_KEYS.rules).toEqual(['rules']);
    expect(QUERY_KEYS.aiProviders).toEqual(['ai-providers']);
    expect(QUERY_KEYS.runtimeStatus).toEqual(['runtime-status']);
    expect(QUERY_KEYS.softReportCategoryDrill).toEqual(['soft-report-category-drill']);
    expect(QUERY_KEYS.dailyBillsAll).toEqual(['daily-bills']);
    expect(QUERY_KEYS.dailyGridAll).toEqual(['daily-grid']);
    expect(QUERY_KEYS.monthlyGridAll).toEqual(['monthly-grid']);
    expect(QUERY_KEYS.yearlyGridAll).toEqual(['yearly-grid']);
    expect(QUERY_KEYS.assetTrendAll).toEqual(['asset-trend']);
    expect(QUERY_KEYS.totalAssetsAll).toEqual(['total-assets']);
    expect(QUERY_KEYS.dashboardAll).toEqual(['dashboard']);
  });

  test('参数化查询键仍以原前缀开头，且旧 statistics 入口已移除', () => {
    expect(QUERY_KEYS.dashboard('2026-11')).toEqual(['dashboard', '2026-11']);
    expect(QUERY_KEYS.assetTrend(2026)).toEqual(['asset-trend', 2026]);
    expect(QUERY_KEYS.dailyBills('2026-11-29')).toEqual(['daily-bills', '2026-11-29']);
    expect(QUERY_KEYS.dailyGrid(2026, 11)).toEqual(['daily-grid', 2026, 11]);
    expect(QUERY_KEYS.monthlyGrid(2026)).toEqual(['monthly-grid', 2026]);
    expect(QUERY_KEYS.yearlyGrid(2025, 2026)).toEqual(['yearly-grid', 2025, 2026]);
    expect(QUERY_KEYS.accountsList).toEqual(['accounts', 'list']);
    expect(QUERY_KEYS.accountsBalance).toEqual(['accounts', 'balance']);
    expect('statistics' in QUERY_KEYS).toBe(false);
  });
});
