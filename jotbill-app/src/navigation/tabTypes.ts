/**
 * 底栏共享类型 —— 供 BottomTabBar / SoftBottomTabBar 复用，避免两者相互依赖。
 */
import type { ThemeColors } from '../theme/colors';
import type { ThemeShape } from '../theme/shape';

/** 底栏五个入口的稳定 key。 */
export type TabKey = 'dashboard' | 'reports' | 'add' | 'ai' | 'settings';

/** 单个底栏项的通用描述（不含具体图标实现）。 */
export interface TabItem {
  key: TabKey;
  label: string;
}

/** 两套底栏共享的 props。 */
export interface TabBarProps {
  activeTab: string;
  onTabPress: (key: string) => void;
  colors: ThemeColors;
  shape: ThemeShape;
}
