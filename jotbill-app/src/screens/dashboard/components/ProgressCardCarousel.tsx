/**
 * 横向预算/目标进度卡轮播（从 DashboardScreen 拆出）。
 * 分页、页码与圆点逻辑保持 100% 等价。
 */
import React, { useState } from 'react';
import { Dimensions, ScrollView, Text, View } from 'react-native';
import { ProgressBar } from '../../../components/ui';
import { spacing } from '../../../theme/spacing';
import type { ThemeColors } from '../../../theme/colors';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const PROGRESS_CARD_WIDTH = SCREEN_WIDTH - spacing.lg * 2;

export interface ProgressCardItem {
  id: string;
  type: 'budget' | 'goal';
  title: string;
  icon: string;
  progress: number;
  currentAmount: number;
  totalAmount: number;
  color: string;
  labelLeft: string;
  labelRight: string;
  percent?: number;
  periodLabel?: string;
}

/** 横向分页展示预算与目标，页码和圆点明确提示还有更多卡片。 */
export function ProgressCardCarousel({
  cards,
  styles,
  colors,
}: {
  cards: ProgressCardItem[];
  styles: any;
  colors: ThemeColors;
}) {
  const [activeIndex, setActiveIndex] = useState(0);

  if (cards.length === 0) {
    return null;
  }

  return (
    <View style={styles.progressSection}>
      <View style={styles.progressHeading}>
        <Text style={styles.progressSectionTitle}>预算与目标</Text>
        {cards.length > 1 ? (
          <Text style={styles.progressCount}>
            {activeIndex + 1} / {cards.length}
          </Text>
        ) : null}
      </View>
      <ScrollView
        horizontal
        pagingEnabled
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={event => {
          const nextIndex = Math.round(
            event.nativeEvent.contentOffset.x / PROGRESS_CARD_WIDTH,
          );
          setActiveIndex(Math.max(0, Math.min(nextIndex, cards.length - 1)));
        }}
      >
        {cards.map(card => (
          <View
            key={card.id}
            style={[styles.progressCard, { width: PROGRESS_CARD_WIDTH }]}
          >
            <View style={styles.progressCardHeader}>
              <View style={styles.budgetTitleRow}>
                <Text style={styles.sectionSticker}>{card.icon}</Text>
                <View>
                  <Text style={styles.progressCardTitle}>{card.title}</Text>
                  <Text style={styles.progressCardType}>
                    {card.type === 'budget'
                      ? `预算${card.periodLabel ? ` · ${card.periodLabel}` : ''}`
                      : '目标'}
                  </Text>
                </View>
              </View>
              <View
                style={[
                  styles.budgetPercentBadge,
                  card.progress >= 100 && card.type === 'goal'
                    ? { backgroundColor: colors.success }
                    : undefined,
                ]}
              >
                <Text
                  style={[
                    styles.budgetPercentText,
                    card.progress >= 100 && card.type === 'goal'
                      ? { color: colors.onPrimary }
                      : undefined,
                  ]}
                >
                  {card.percent ?? Math.round(card.progress)}%
                </Text>
              </View>
            </View>
            <View style={styles.progressBarContainer}>
              <ProgressBar
                progress={card.progress}
                color={card.color}
                backgroundColor={colors.divider}
                height={12}
                style={styles.budgetProgressBar}
              />
            </View>
            <View style={styles.budgetLabels}>
              <Text style={styles.budgetLabel}>{card.labelLeft}</Text>
              <Text style={styles.budgetLabel}>{card.labelRight}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
      {cards.length > 1 ? (
        <View style={styles.paginationDots}>
          {cards.map((card, index) => (
            <View
              key={card.id}
              style={[
                styles.paginationDot,
                index === activeIndex && styles.paginationDotActive,
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}
