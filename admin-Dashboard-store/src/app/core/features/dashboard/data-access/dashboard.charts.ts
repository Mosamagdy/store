import type { EChartsCoreOption } from 'echarts/core';
import type { DashboardTrend, HeatmapCell, TrendPoint } from './dashboard.service';

/** `EXTRACT(DOW …)` is 0 = Sunday, so the index is the PostgreSQL weekday. */
export const WEEKDAYS_AR = [
  'الأحد',
  'الاثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
] as const;

/** Brand palette (`styles/_variables.css`), inlined because ECharts paints to canvas. */
const COLOR_REVENUE = '#123e2f';
const COLOR_ORDERS = '#0369a1';
const COLOR_GRID = '#eeebe3';
const COLOR_TEXT = '#58665d';

/** `2026-11-09` → `9/11`, the Egyptian reading order the admin expects. */
export function dayLabel(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return `${Number(day)}/${Number(month)}`;
}

export function hourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

/**
 * Daily revenue and order volume, one chart with two axes.
 *
 * Revenue is converted from piastres to EGP here and only here: the series
 * arrives in integer minor units and a chart that plots cents is a chart whose
 * tooltip nobody can read.
 */
export function buildTrendOption(series: TrendPoint[]): EChartsCoreOption {
  const revenueEgp = series.map((p) => Math.round(p.revenueCents / 100));
  const orders = series.map((p) => p.orders);

  return {
    animationDuration: 350,
    animationEasing: 'cubicOut',
    color: [COLOR_REVENUE, COLOR_ORDERS],
    grid: { left: 8, right: 8, top: 42, bottom: 4, containLabel: true },
    legend: {
      data: ['الإيراد (ج.م)', 'عدد الطلبات'],
      top: 4,
      textStyle: { color: COLOR_TEXT, fontSize: 11 },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: any) => {
        const items = Array.isArray(params) ? params : [params];
        const head = items[0]?.axisValue ?? '';
        const lines = items.map((item: any) => {
          const value =
            item.seriesName === 'الإيراد (ج.م)'
              ? `${Number(item.value).toLocaleString('en-US')} ج.م`
              : `${item.value} طلب`;
          return `${item.marker} ${item.seriesName}: ${value}`;
        });
        return [head, ...lines].join('<br/>');
      },
    },
    xAxis: {
      type: 'category',
      data: series.map((p) => dayLabel(p.date)),
      axisLine: { lineStyle: { color: COLOR_GRID } },
      axisTick: { show: false },
      axisLabel: { color: COLOR_TEXT, fontSize: 10, hideOverlap: true },
    },
    yAxis: [
      {
        type: 'value',
        name: 'ج.م',
        position: 'left',
        nameTextStyle: { color: COLOR_TEXT, fontSize: 10 },
        axisLabel: {
          color: COLOR_TEXT,
          fontSize: 10,
          formatter: (value: number) => value.toLocaleString('en-US'),
        },
        splitLine: { lineStyle: { color: COLOR_GRID } },
      },
      {
        type: 'value',
        name: 'طلبات',
        position: 'right',
        minInterval: 1,
        nameTextStyle: { color: COLOR_TEXT, fontSize: 10 },
        axisLabel: { color: COLOR_TEXT, fontSize: 10 },
        splitLine: { show: false },
      },
    ],
    series: [
      {
        name: 'الإيراد (ج.م)',
        type: 'bar',
        data: revenueEgp,
        yAxisIndex: 0,
        barMaxWidth: 22,
        itemStyle: { borderRadius: [4, 4, 0, 0] },
      },
      {
        name: 'عدد الطلبات',
        type: 'line',
        data: orders,
        yAxisIndex: 1,
        smooth: true,
        symbolSize: 5,
        lineStyle: { width: 2 },
      },
    ],
  };
}

/**
 * Weekday × hour order density.
 *
 * The API returns only non-empty cells; the grid needs all 168 so that an empty
 * Tuesday afternoon reads as quiet rather than as missing data.
 */
export function buildHeatmapOption(heatmap: HeatmapCell[]): EChartsCoreOption {
  // The API returns only busy cells. The grid is built whole and then patched,
  // so a quiet Tuesday afternoon is painted as zero activity instead of being
  // indistinguishable from a hole in the data.
  const byCell = new Map<number, number>();
  for (const cell of heatmap) {
    byCell.set(cell.weekday * 24 + cell.hour, cell.orders);
  }

  const cells: [number, number, number][] = [];
  let max = 0;
  for (let weekday = 0; weekday < 7; weekday++) {
    for (let hour = 0; hour < 24; hour++) {
      const orders = byCell.get(weekday * 24 + hour) ?? 0;
      max = Math.max(max, orders);
      cells.push([hour, weekday, orders]);
    }
  }

  return {
    animationDuration: 350,
    grid: { left: 8, right: 8, top: 8, bottom: 8, containLabel: true },
    tooltip: {
      formatter: (params: any) => {
        const [hour, weekday, orders] = params.value as [number, number, number];
        return `${WEEKDAYS_AR[weekday]} ${hourLabel(hour)}<br/>${orders} طلب`;
      },
    },
    xAxis: {
      type: 'category',
      data: Array.from({ length: 24 }, (_, h) => hourLabel(h)),
      axisLabel: { color: COLOR_TEXT, fontSize: 9, interval: 2 },
      axisTick: { show: false },
      splitArea: { show: false },
    },
    yAxis: {
      type: 'category',
      data: [...WEEKDAYS_AR],
      axisLabel: { color: COLOR_TEXT, fontSize: 10 },
      axisTick: { show: false },
      splitArea: { show: false },
    },
    visualMap: {
      min: 0,
      // A single busy hour would otherwise flatten every other cell to zero.
      max: Math.max(1, max),
      calculable: false,
      show: false,
      inRange: { color: ['#e9f3ee', '#b8ded0', '#123e2f'] },
    },
    series: [
      {
        type: 'heatmap',
        data: cells,
        itemStyle: { borderColor: '#ffffff', borderWidth: 1 },
        emphasis: { itemStyle: { shadowBlur: 6, shadowColor: 'rgba(18,62,47,0.35)' } },
      },
    ],
  };
}

/** One readable sentence about the busiest cell, or none when there are no orders. */
export function peakText(peak: DashboardTrend['peak']): string | null {
  if (!peak) return null;
  return `${WEEKDAYS_AR[peak.weekday]} ${hourLabel(peak.hour)} · ${peak.orders} طلب`;
}
