/**
 * 经典底栏（积木风 / 魔法羊皮纸双态自适应）
 *
 * 自 AppNavigator 拆分而来，路由、Tab 顺序、样式与交互行为保持不变。
 */
import React, { useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Home, BarChart3, MessageCircle, User } from 'lucide-react-native';
import { spacing, borderRadius, borderWidth } from '../theme/spacing';
import HogwartsIcon from '../components/icons/HogwartsIcon';
import { HOGWARTS_FONTS } from '../constants/hogwartsAssets';
import type { TabBarProps, TabItem, TabKey } from './tabTypes';

// 使用 lucide-react-native 图标 - Neo-Brutalism 加粗描边
const HomeIcon = ({ color, size = 24 }: { color: string; size?: number }) => (
  <Home size={size} color={color} strokeWidth={2.5} />
);

const ChartIcon = ({ color, size = 24 }: { color: string; size?: number }) => (
  <BarChart3 size={size} color={color} strokeWidth={2.5} />
);

const ChatIcon = ({ color, size = 24 }: { color: string; size?: number }) => (
  <MessageCircle size={size} color={color} strokeWidth={2.5} />
);

const UserIcon = ({ color, size = 24 }: { color: string; size?: number }) => (
  <User size={size} color={color} strokeWidth={2.5} />
);

// 底部导航标签配置
interface TabConfig extends TabItem {
  IconComponent: React.FC<{ color: string; size?: number }>;
}

const tabs: TabConfig[] = [
  { key: 'dashboard', label: '首页', IconComponent: HomeIcon },
  { key: 'reports', label: '统计', IconComponent: ChartIcon },
  { key: 'add', label: '记账', IconComponent: () => null },
  { key: 'ai', label: 'AI助手', IconComponent: ChatIcon },
  { key: 'settings', label: '我的', IconComponent: UserIcon },
];

const HOGWARTS_TAB_ICONS: Record<TabKey, string> = {
  dashboard: 'nav-dashboard',
  reports: 'nav-reports',
  add: 'nav-add',
  ai: 'nav-ai',
  settings: 'nav-settings',
};

export interface BottomTabBarProps extends TabBarProps {
  isHogwarts: boolean;
}

export function BottomTabBar({ activeTab, onTabPress, colors, shape, isHogwarts }: BottomTabBarProps) {
  const dynamicStyles = useMemo(() => StyleSheet.create({
    container: {
      flexDirection: 'row',
      backgroundColor: colors.surface,
      borderTopWidth: shape.borderWidth.navTop,
      borderTopColor: isHogwarts ? colors.cardBorder : colors.stroke,
      paddingBottom: spacing.sm,
      paddingTop: spacing.sm,
    },
    tabLabel: {
      fontSize: 10,
      color: colors.textTertiary,
      fontWeight: isHogwarts ? undefined : '600',
      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
      marginTop: 3,
    },
    tabLabelActive: {
      color: isHogwarts ? colors.primary : colors.textPrimary,
      fontWeight: isHogwarts ? undefined : '700',
      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
    },
    // 活跃 tab 的背景块 — 始终保留 border 占位，避免切换时 borderRadius 表现不一致
    tabIconBlock: {
      width: 36,
      height: 36,
      borderRadius: isHogwarts ? 12 : borderRadius.small,
      borderWidth: isHogwarts ? 1 : borderWidth.thin,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
    },
    tabIconBlockActive: {
      backgroundColor: colors.primaryLight,
      borderColor: isHogwarts ? colors.accent : colors.stroke,
    },
    // 中央"+"按钮 - 积木风方圆角硬阴影 / 魔法羊皮纸鎏金魔杖圆形 FAB
    addButtonOuter: {
      marginTop: -22,
    },
    addButtonShadow: {
      position: 'absolute',
      width: 52,
      height: 52,
      borderRadius: borderRadius.medium,
      backgroundColor: colors.stroke,
      top: 3,
      left: 3,
    },
    addButton: {
      width: 52,
      height: 52,
      borderRadius: isHogwarts ? 26 : borderRadius.medium,
      backgroundColor: isHogwarts ? colors.primary : colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: isHogwarts ? 2 : borderWidth.thick,
      borderColor: isHogwarts ? colors.accent : colors.stroke,
      ...(isHogwarts ? shape.elevation.floating : {}),
    },
    addButtonLabel: {
      fontSize: 10,
      color: colors.textTertiary,
      fontWeight: isHogwarts ? undefined : '600',
      fontFamily: isHogwarts ? HOGWARTS_FONTS.body : undefined,
      marginTop: 6,
    },
  }), [colors, shape, isHogwarts]);

  return (
    <View style={dynamicStyles.container}>
      {tabs.map((tab) => {
        const isActive = activeTab === tab.key;
        const isAddButton = tab.key === 'add';

        if (isAddButton) {
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => onTabPress(tab.key)}
              style={tabStyles.addButtonContainer}
              activeOpacity={0.8}
            >
              <View style={dynamicStyles.addButtonOuter}>
                {!isHogwarts ? <View style={dynamicStyles.addButtonShadow} /> : null}
                <View style={dynamicStyles.addButton}>
                  {isHogwarts ? (
                    <HogwartsIcon name="nav-add" size={24} color={colors.onPrimary} />
                  ) : (
                    <Text style={tabStyles.addButtonIcon}>+</Text>
                  )}
                </View>
              </View>
              <Text style={dynamicStyles.addButtonLabel}>{tab.label}</Text>
            </TouchableOpacity>
          );
        }

        const IconComponent = tab.IconComponent;
        const iconColor = isActive ? colors.primary : colors.textTertiary;
        const hpIconKey = HOGWARTS_TAB_ICONS[tab.key];

        return (
          <TouchableOpacity
            key={tab.key}
            onPress={() => onTabPress(tab.key)}
            style={tabStyles.tab}
            activeOpacity={0.7}
          >
            <View style={[
              dynamicStyles.tabIconBlock,
              isActive && dynamicStyles.tabIconBlockActive,
            ]}>
              {isHogwarts && hpIconKey ? (
                <HogwartsIcon name={hpIconKey} size={22} color={iconColor} />
              ) : (
                <IconComponent color={iconColor} size={22} />
              )}
            </View>
            <Text style={[dynamicStyles.tabLabel, isActive && dynamicStyles.tabLabelActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const tabStyles = StyleSheet.create({
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xs,
  },
  addButtonContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  addButtonIcon: {
    fontSize: 28,
    fontWeight: '800',
    color: '#1A1A1A',
    marginTop: -2,
  },
});
