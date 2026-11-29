/**
 * 柔光主题悬浮胶囊底栏
 *
 * 自 AppNavigator 拆分而来，路由、Tab 顺序、样式与交互行为保持不变。
 */
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Animated, Keyboard, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Home, BarChart3, Sparkles, User, Plus } from 'lucide-react-native';
import { SoftGradient } from '../components/ui';
import { triggerSoftHaptic } from '../utils/haptics';
import type { ThemeColors } from '../theme/colors';
import type { ThemeShape } from '../theme/shape';
import type { TabBarProps, TabItem } from './tabTypes';

// 柔光单 Tab 项：切换选中态时轻缓弹入，提升柔和细腻感
function SoftTabButton({
  label,
  Icon,
  isActive,
  onPress,
  colors,
  shape,
  softStyles,
}: {
  label: string;
  Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
  isActive: boolean;
  onPress: () => void;
  colors: ThemeColors;
  shape: ThemeShape;
  softStyles: {
    tab: object;
    tabPill: object;
    tabPillActive: object;
    tabLabel: object;
    tabLabelActive: object;
  };
}) {
  const pillScale = useRef(new Animated.Value(isActive ? 1 : 0.92)).current;

  useEffect(() => {
    Animated.spring(pillScale, {
      toValue: isActive ? 1 : 0.94,
      useNativeDriver: true,
      speed: 22,
      bounciness: isActive ? 8 : 0,
    }).start();
  }, [isActive, pillScale]);

  const iconColor = isActive ? colors.primary : colors.textTertiary;

  return (
    <TouchableOpacity
      onPress={() => {
        if (!isActive) {
          triggerSoftHaptic('light');
        }
        onPress();
      }}
      style={softStyles.tab}
      activeOpacity={0.75}
      accessibilityRole="tab"
      accessibilityState={{ selected: isActive }}
    >
      <Animated.View
        style={[
          softStyles.tabPill,
          isActive && softStyles.tabPillActive,
          { transform: [{ scale: pillScale }] },
        ]}
      >
        <Icon
          size={21}
          color={iconColor}
          strokeWidth={isActive ? shape.iconStrokeWidth.active : shape.iconStrokeWidth.regular}
        />
      </Animated.View>
      <Text style={[softStyles.tabLabel, isActive && softStyles.tabLabelActive]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

interface SoftTabItem extends TabItem {
  Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
}

const softTabs: SoftTabItem[] = [
  { key: 'dashboard', label: '首页', Icon: Home },
  { key: 'reports', label: '统计', Icon: BarChart3 },
  { key: 'add', label: '记账', Icon: Plus },
  { key: 'ai', label: 'AI 助手', Icon: Sparkles },
  { key: 'settings', label: '我的', Icon: User },
];

export interface SoftBottomTabBarProps extends TabBarProps {
  isDark: boolean;
}

// 柔光主题悬浮胶囊底栏：纯色不透明底避免 Android elevation 透灰 + 浅底药丸活跃态 + 圆形渐变 FAB
export function SoftBottomTabBar({
  activeTab,
  onTabPress,
  colors,
  shape,
  isDark,
}: SoftBottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const softStyles = useMemo(() => StyleSheet.create({
    wrapper: {
      position: 'absolute',
      left: 12,
      right: 12,
      bottom: Math.max(insets.bottom, 12),
      height: 68,
      borderRadius: 26,
      // Android 上对带 alpha 的 View 加 elevation 会导致阴影轮廓透出并整体发灰，故使用纯不透明 surface
      backgroundColor: colors.surface,
      borderWidth: isDark ? 1 : StyleSheet.hairlineWidth,
      borderColor: isDark ? colors.cardBorder : 'rgba(18, 20, 26, 0.08)',
      flexDirection: 'row',
      alignItems: 'center',
      ...shape.elevation.floating,
    },
    tab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      height: '100%',
    },
    tabPill: {
      width: 52,
      height: 30,
      borderRadius: 999,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tabPillActive: {
      backgroundColor: colors.primaryLight,
    },
    tabLabel: {
      fontSize: 11,
      fontWeight: '500',
      color: colors.textTertiary,
    },
    tabLabelActive: {
      color: colors.primary,
      fontWeight: '600',
    },
    fabSlot: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    fabRing: {
      marginTop: -28,
      width: 60,
      height: 60,
      borderRadius: 30,
      backgroundColor: colors.background,
      alignItems: 'center',
      justifyContent: 'center',
      ...shape.elevation.hero,
    },
    fabGradient: {
      width: 52,
      height: 52,
      borderRadius: 26,
      alignItems: 'center',
      justifyContent: 'center',
    },
  }), [colors, shape, isDark, insets.bottom]);

  if (keyboardVisible) {
    return null;
  }

  return (
    <View style={softStyles.wrapper}>
      {softTabs.map((tab) => {
        if (tab.key === 'add') {
          return (
            <TouchableOpacity
              key={tab.key}
              onPress={() => {
                triggerSoftHaptic('medium');
                onTabPress('add');
              }}
              style={softStyles.fabSlot}
              activeOpacity={0.85}
              accessibilityLabel="记一笔"
              accessibilityRole="button"
            >
              <View style={softStyles.fabRing}>
                <SoftGradient
                  colors={[colors.gradientPrimaryStart, colors.primary, colors.gradientPrimaryEnd]}
                  style={softStyles.fabGradient}
                >
                  <Plus size={26} color="#FFFFFF" strokeWidth={2.5} />
                </SoftGradient>
              </View>
            </TouchableOpacity>
          );
        }

        return (
          <SoftTabButton
            key={tab.key}
            label={tab.label}
            Icon={tab.Icon}
            isActive={activeTab === tab.key}
            onPress={() => onTabPress(tab.key)}
            colors={colors}
            shape={shape}
            softStyles={softStyles}
          />
        );
      })}
    </View>
  );
}
