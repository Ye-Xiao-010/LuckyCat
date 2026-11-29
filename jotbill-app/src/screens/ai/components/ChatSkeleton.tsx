/**
 * 会话加载骨架屏（从 AIChatScreen 拆出）。
 * 渲染与样式保持 100% 等价。
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Skeleton, SkeletonCircle } from '../../../components/skeleton/Skeleton';
import { borderRadius, spacing } from '../../../theme/spacing';

// 聊天骨架屏组件
export function ChatSkeleton() {
  return (
    <View style={chatSkeletonStyles.container}>
      {/* AI 消息骨架 */}
      <View style={chatSkeletonStyles.aiBubble}>
        <SkeletonCircle size={28} />
        <View style={chatSkeletonStyles.aiContent}>
          <Skeleton width="90%" height={14} />
          <Skeleton width="70%" height={14} style={{ marginTop: 8 }} />
          <Skeleton width="40%" height={14} style={{ marginTop: 8 }} />
        </View>
      </View>
      {/* 用户消息骨架 */}
      <View style={chatSkeletonStyles.userBubble}>
        <View style={chatSkeletonStyles.userContent}>
          <Skeleton width={120} height={14} />
        </View>
      </View>
      {/* AI 消息骨架 */}
      <View style={chatSkeletonStyles.aiBubble}>
        <SkeletonCircle size={28} />
        <View style={chatSkeletonStyles.aiContent}>
          <Skeleton width="80%" height={14} />
          <Skeleton width="60%" height={14} style={{ marginTop: 8 }} />
        </View>
      </View>
      {/* 用户消息骨架 */}
      <View style={chatSkeletonStyles.userBubble}>
        <View style={chatSkeletonStyles.userContent}>
          <Skeleton width={160} height={14} />
        </View>
      </View>
      {/* AI 消息骨架 */}
      <View style={chatSkeletonStyles.aiBubble}>
        <SkeletonCircle size={28} />
        <View style={chatSkeletonStyles.aiContent}>
          <Skeleton width="85%" height={14} />
          <Skeleton width="50%" height={14} style={{ marginTop: 8 }} />
          <Skeleton width="70%" height={14} style={{ marginTop: 8 }} />
        </View>
      </View>
    </View>
  );
}

const chatSkeletonStyles = StyleSheet.create({
  container: {
    flex: 1,
    padding: spacing.lg,
  },
  aiBubble: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  aiContent: {
    flex: 1,
    maxWidth: '75%',
    backgroundColor: 'transparent',
    borderRadius: borderRadius.large,
    padding: spacing.md,
  },
  userBubble: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: spacing.md,
  },
  userContent: {
    padding: spacing.md,
  },
});
