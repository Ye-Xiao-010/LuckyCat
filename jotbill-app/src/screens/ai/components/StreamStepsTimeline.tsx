/**
 * 流式思考步骤时间线（含 StreamStepRow），从 AIChatScreen 拆出。
 * 渲染与计时逻辑保持 100% 等价。
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import type { ThemeColors } from '../../../theme/colors';
import type { StreamStep } from '../types';

// 流式步骤行组件
function StreamStepRow({ step, colors }: { step: StreamStep; colors: ThemeColors }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!step.isActive) {
      if (step.endTime) setElapsed(step.endTime - step.startTime);
      return;
    }
    const timer = setInterval(() => setElapsed(Date.now() - step.startTime), 100);
    return () => clearInterval(timer);
  }, [step.isActive, step.startTime, step.endTime]);

  const durationText = elapsed > 100 ? ` ${(elapsed / 1000).toFixed(1)}s` : '';

  return (
    <View>
      <View style={stepStyles.row}>
        {step.isActive ? (
          <View style={stepStyles.spinnerWrap}>
            <ActivityIndicator size="small" color={colors.primary} style={stepStyles.spinner} />
          </View>
        ) : (
          <View style={stepStyles.dotWrap}>
            <View style={[stepStyles.dot, { backgroundColor: colors.textTertiary }]} />
          </View>
        )}
        <Text style={[stepStyles.label, { color: step.isActive ? colors.textSecondary : colors.textTertiary }]}>
          {step.label}{durationText}
        </Text>
      </View>
      {!!step.thinkingContent && (
        <Text
          style={{
            marginLeft: 22,
            fontSize: 13,
            color: colors.textTertiary,
            lineHeight: 18,
            marginTop: 2,
            marginBottom: 4,
          }}
        >
          {step.thinkingContent}
        </Text>
      )}
    </View>
  );
}

// 流式步骤时间线组件
export function StreamStepsTimeline({
  steps,
  isComplete,
  totalMs,
  colors,
}: {
  steps: StreamStep[];
  isComplete: boolean;
  totalMs?: number;
  colors: ThemeColors;
}) {
  const [expanded, setExpanded] = useState(false);

  if (steps.length === 0) return null;

  // 流式进行中：直接展示所有步骤
  if (!isComplete) {
    return (
      <View style={stepStyles.container}>
        {steps.map((step) => (
          <StreamStepRow key={step.id} step={step} colors={colors} />
        ))}
      </View>
    );
  }

  // 流式完成后：可折叠
  const seconds = Math.max(1, Math.round((totalMs || 0) / 1000));

  return (
    <View style={stepStyles.container}>
      <TouchableOpacity
        onPress={() => setExpanded(!expanded)}
        style={stepStyles.collapseHeader}
        activeOpacity={0.6}
      >
        <Text style={[stepStyles.collapseText, { color: colors.textTertiary }]}>
          已深度思考 (用时 {seconds}秒)
        </Text>
        <ChevronDown
          size={14}
          color={colors.textTertiary}
          style={{ marginLeft: 4, transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}
        />
      </TouchableOpacity>
      {expanded && (
        <View style={stepStyles.expandedSteps}>
          {steps.map((step) => (
            <StreamStepRow key={step.id} step={step} colors={colors} />
          ))}
        </View>
      )}
    </View>
  );
}

const stepStyles = StyleSheet.create({
  container: {
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
  },
  spinnerWrap: {
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spinner: {
    transform: [{ scale: 0.6 }],
  },
  dotWrap: {
    width: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  label: {
    fontSize: 13,
    marginLeft: 6,
  },
  collapseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  collapseText: {
    fontSize: 13,
  },
  expandedSteps: {
    paddingTop: 4,
  },
});
