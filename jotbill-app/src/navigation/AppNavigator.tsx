/**
 * 应用导航器 - 路由入口
 *
 * 两套底栏实现已拆分到：
 * - ./BottomTabBar.tsx    经典底栏（积木风 / 魔法羊皮纸双态）
 * - ./SoftBottomTabBar.tsx 柔光主题悬浮胶囊底栏
 */
import React, { useState, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Sentry from '@sentry/react-native';

// 导入屏幕组件
import SettingsScreen from '../screens/settings/SettingsScreen';
import GeneralSettingsScreen from '../screens/settings/GeneralSettingsScreen';
import {
  CreateBillScreen,
  AllBillsScreen,
  CategoryManageScreen,
  BillDetailScreen,
} from '../screens/finance';
import { DashboardScreen } from '../screens/dashboard';
import { ReportsScreen } from '../screens/reports';
import { AIChatScreen, AIChatSessionsScreen } from '../screens/ai';
import FinancialGoalScreen from '../screens/finance/FinancialGoalScreen';
import BudgetScreen from '../screens/finance/BudgetScreen';
import AccountsScreen from '../screens/settings/AccountsScreen';
import AiProviderScreen from '../screens/settings/AiProviderScreen';
import RuntimeStatusScreen from '../screens/settings/RuntimeStatusScreen';
import DataManagementScreen from '../screens/settings/DataManagementScreen';
import ImportScreen from '../screens/settings/ImportScreen';
import RulesScreen from '../screens/settings/RulesScreen';
import AccessibilityPermissionScreen from '../screens/settings/AccessibilityPermissionScreen';
import NotificationPermissionScreen from '../screens/settings/NotificationPermissionScreen';
import AutoBookkeepingScreen from '../screens/settings/AutoBookkeepingScreen';
import ReviewScreen from '../screens/review/ReviewScreen';

import { BottomTabBar } from './BottomTabBar';
import { SoftBottomTabBar } from './SoftBottomTabBar';
import { useTheme } from '../providers';
import { HOGWARTS_FONTS } from '../constants/hogwartsAssets';
import '../types/navigation';

const Stack = createNativeStackNavigator();

// 主导航容器组件
function MainNavigator({ navigation }: { navigation: any }) {
  const [activeTab, setActiveTab] = useState('dashboard');
  const { colors, shape, isSoft, isHogwarts, isDark, playMagicSound } = useTheme();

  const dynamicStyles = useMemo(() => StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
  }), [colors]);

  const handleTabPress = (key: string) => {
    if (key === 'add') {
      playMagicSound('quill');
      try {
        Sentry.captureMessage('用户点击记账按钮', {
          level: 'info',
          tags: {
            action: 'navigation',
            screen: 'create_bill',
          },
        });
      } catch {
        // 离线或 Sentry 未初始化时不得阻塞记账导航
      }
      navigation.navigate('CreateBill');
    } else {
      setActiveTab(key);
    }
  };

  const renderScreen = () => {
    switch (activeTab) {
      case 'dashboard':
        return <DashboardScreen onSelectTab={setActiveTab} />;
      case 'reports':
        return <ReportsScreen />;
      case 'settings':
        return <SettingsScreen navigation={navigation} />;
      case 'ai':
        return <AIChatScreen />;
      default:
        return <DashboardScreen onSelectTab={setActiveTab} />;
    }
  };

  return (
    <SafeAreaView
      style={dynamicStyles.container}
      edges={isSoft ? ['top'] : ['top', 'bottom']}
    >
      <View style={styles.content}>
        {renderScreen()}
      </View>
      {isSoft ? (
        <SoftBottomTabBar
          activeTab={activeTab}
          onTabPress={handleTabPress}
          colors={colors}
          shape={shape}
          isDark={isDark}
        />
      ) : (
        <BottomTabBar
          activeTab={activeTab}
          onTabPress={handleTabPress}
          colors={colors}
          shape={shape}
          isHogwarts={isHogwarts}
        />
      )}
    </SafeAreaView>
  );
}

// 根导航器
export default function AppNavigator() {
  const { isDark, isSoft, isHogwarts, colors, shape } = useTheme();

  // 导航主题
  const navigationTheme = useMemo(() => ({
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.primary,
      background: colors.background,
      card: isSoft ? colors.background : colors.surface,
      text: colors.textPrimary,
      border: isSoft ? colors.divider : isHogwarts ? colors.cardBorder : colors.stroke,
    },
  }), [isDark, isSoft, isHogwarts, colors]);

  // Stack Header 样式：柔光去粗黑底边，霍格沃茨古籍细框，积木风保持 3px 描边
  const stackScreenOptions = useMemo(() => ({
    headerShown: false,
    headerStyle: isSoft
      ? ({
          backgroundColor: colors.background,
        } as any)
      : ({
          backgroundColor: colors.surface,
          borderBottomWidth: shape.borderWidth.control,
          borderBottomColor: isHogwarts ? colors.cardBorder : colors.stroke,
        } as any),
    headerTitleStyle: {
      fontSize: 18,
      fontWeight: isHogwarts ? undefined : ((isSoft ? '700' : '800') as '700' | '800'),
      fontFamily: isHogwarts ? HOGWARTS_FONTS.display : undefined,
      color: colors.textPrimary,
    },
    headerTintColor: colors.textPrimary,
    headerShadowVisible: false,
  }), [colors, shape, isSoft, isHogwarts]);

  const billModalOptions = useMemo(
    () => (title: string) =>
      isSoft
        ? {
            headerShown: false,
            presentation: 'transparentModal' as const,
            animation: 'slide_from_bottom' as const,
            contentStyle: { backgroundColor: 'transparent' },
          }
        : {
            headerShown: true,
            title,
          },
    [isSoft],
  );

  return (
    <NavigationContainer theme={navigationTheme}>
      <Stack.Navigator screenOptions={stackScreenOptions}>
        <Stack.Screen name="Main" component={MainNavigator} />
        <Stack.Screen name="Settings" component={SettingsScreen} />
        <Stack.Screen
          name="Reports"
          component={ReportsScreen}
          options={{ headerShown: true, title: '净资产与报表' }}
        />
        <Stack.Screen
          name="GeneralSettings"
          component={GeneralSettingsScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="CreateBill"
          component={CreateBillScreen}
          options={billModalOptions('创建账单')}
        />
        <Stack.Screen
          name="EditBill"
          component={CreateBillScreen}
          options={billModalOptions('编辑账单')}
        />
        <Stack.Screen
          name="AllBills"
          component={AllBillsScreen}
          options={{
            headerShown: true,
            title: '全部账单',
          }}
        />
        <Stack.Screen
          name="Categories"
          component={CategoryManageScreen}
          options={{
            headerShown: true,
            title: '分类管理',
          }}
        />
        <Stack.Screen
          name="BillDetail"
          component={BillDetailScreen}
          options={{
            headerShown: true,
            title: '交易详情',
          }}
        />
        <Stack.Screen
          name="FinancialGoals"
          component={FinancialGoalScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="Budgets"
          component={BudgetScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="Accounts"
          component={AccountsScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="AiProviders"
          component={AiProviderScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="RuntimeStatus"
          component={RuntimeStatusScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="DataManagement"
          component={DataManagementScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="Import"
          component={ImportScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="Rules"
          component={RulesScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="Review"
          component={ReviewScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="AccessibilityPermission"
          component={AccessibilityPermissionScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="NotificationPermission"
          component={NotificationPermissionScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="AutoBookkeeping"
          component={AutoBookkeepingScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="AIChatSessions"
          component={AIChatSessionsScreen}
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="AIChat"
          component={AIChatScreen}
          options={{ headerShown: false }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  content: {
    flex: 1,
  },
});
