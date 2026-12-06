import {
  WEEKDAYS_AR,
  buildHeatmapOption,
  buildTrendOption,
  dayLabel,
  hourLabel,
  peakText,
} from './dashboard.charts';
import type { HeatmapCell, TrendPoint } from './dashboard.service';

/** ECharts types the option as a bag; the tests need the concrete shapes. */
interface TrendSeriesItem {
  name: string;
  type: string;
  data: number[];
  yAxisIndex: number;
}

function trendOption(series: TrendPoint[]) {
  return buildTrendOption(series) as any;
}

function heatmapOption(cells: HeatmapCell[]) {
  return buildHeatmapOption(cells) as any;
}

describe('dashboard chart builders', () => {
  describe('dayLabel / hourLabel', () => {
    it('reads an ISO date the Egyptian way, without leading zeros', () => {
      expect(dayLabel('2026-11-09')).toBe('9/11');
      expect(dayLabel('2026-01-05')).toBe('5/1');
    });

    it('pads the hour to two digits', () => {
      expect(hourLabel(0)).toBe('00:00');
      expect(hourLabel(9)).toBe('09:00');
      expect(hourLabel(23)).toBe('23:00');
    });
  });

  describe('buildTrendOption', () => {
    const series: TrendPoint[] = [
      { date: '2026-11-01', revenueCents: 123_456, orders: 3 },
      { date: '2026-11-02', revenueCents: 0, orders: 0 },
      { date: '2026-11-03', revenueCents: 1_000_000, orders: 12 },
    ];

    it('plots whole pounds, never piastres', () => {
      const bars = trendOption(series).series[0] as TrendSeriesItem;
      // 123456 cents = 1234.56 EGP, rounded to the nearest pound for the axis.
      expect(bars.data).toEqual([1235, 0, 10000]);
    });

    it('keeps revenue and order volume on their own axes', () => {
      const [bars, line] = trendOption(series).series as TrendSeriesItem[];
      expect(bars.type).toBe('bar');
      expect(bars.yAxisIndex).toBe(0);
      expect(line.type).toBe('line');
      expect(line.yAxisIndex).toBe(1);
      expect(line.data).toEqual([3, 0, 12]);
    });

    it('never puts half an order on the count axis', () => {
      const axes = trendOption(series).yAxis as any[];
      expect(axes[0].position).toBe('left');
      expect(axes[1].position).toBe('right');
      expect(axes[1].minInterval).toBe(1);
    });

    it('labels the days in the order the server sent them', () => {
      expect(trendOption(series).xAxis.data).toEqual(['1/11', '2/11', '3/11']);
    });

    it('draws an empty window as an empty chart, not as a made-up day', () => {
      const option = trendOption([]);
      expect((option.series as TrendSeriesItem[])[0].data).toEqual([]);
      expect(option.xAxis.data).toEqual([]);
    });

    it('formats the tooltip in the units a human reads', () => {
      const formatter = trendOption(series).tooltip.formatter;
      const html = formatter([
        { axisValue: '3/11', seriesName: 'الإيراد (ج.م)', value: 10000, marker: '●' },
        { axisValue: '3/11', seriesName: 'عدد الطلبات', value: 12, marker: '●' },
      ]);
      expect(html).toContain('3/11');
      expect(html).toContain('10,000 ج.م');
      expect(html).toContain('12 طلب');
      expect(html).not.toContain('1000000');
    });

    it('animates briefly and stops', () => {
      expect(trendOption(series).animationDuration).toBeLessThanOrEqual(400);
    });
  });

  describe('buildHeatmapOption', () => {
    it('paints all 168 hour×weekday cells, zero-filling the quiet ones', () => {
      const cells = heatmapOption([{ weekday: 3, hour: 14, orders: 5 }]).series[0]
        .data as [number, number, number][];
      expect(cells).toHaveLength(7 * 24);
      expect(cells.filter((c) => c[2] === 0)).toHaveLength(167);
    });

    it('orders each cell as [hour, weekday, count] against its axis', () => {
      const cells = heatmapOption([{ weekday: 0, hour: 13, orders: 2 }]).series[0]
        .data as [number, number, number][];
      expect(cells[13]).toEqual([13, 0, 2]);
      // Index 0 of the weekday axis is Sunday, the value Postgres EXTRACT(DOW) gives.
      expect(heatmapOption([]).yAxis.data[0]).toBe('الأحد');
      expect(heatmapOption([]).xAxis.data[0]).toBe('00:00');
      expect(heatmapOption([]).xAxis.data).toHaveLength(24);
    });

    it('scales the colour ramp to the busiest real cell, with a floor of 1', () => {
      expect(heatmapOption([{ weekday: 1, hour: 1, orders: 40 }]).visualMap.max).toBe(40);
      // An all-zero window must not divide by zero or collapse the ramp.
      expect(heatmapOption([]).visualMap.max).toBe(1);
    });

    it('names the cell in the tooltip in Arabic', () => {
      const formatter = heatmapOption([]).tooltip.formatter;
      expect(formatter({ value: [9, 2, 4] })).toBe('الثلاثاء 09:00<br/>4 طلب');
    });

    it('uses the brand ramp, not a library default', () => {
      expect(heatmapOption([]).visualMap.inRange.color).toEqual(['#e9f3ee', '#b8ded0', '#123e2f']);
    });
  });

  describe('peakText', () => {
    it('says nothing when the window held no orders', () => {
      expect(peakText(null)).toBeNull();
    });

    it('names weekday, hour and volume', () => {
      expect(peakText({ weekday: 5, hour: 21, orders: 18 })).toBe('الجمعة 21:00 · 18 طلب');
    });

    it('keeps the weekday table aligned with the API index', () => {
      expect(WEEKDAYS_AR).toHaveLength(7);
      expect(WEEKDAYS_AR[6]).toBe('السبت');
    });
  });
});
