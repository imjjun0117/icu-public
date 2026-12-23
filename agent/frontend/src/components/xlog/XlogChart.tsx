import { chartBlue } from '../ui/chartPalette';
// 수집된 요청을 시간·응답시간 좌표에 표시하고 선택 요청 반환
import { useEffect, useRef } from 'react';
import { useTheme } from '../../theme';
import type { XlogRequest } from '../../generated';
import type { XlogPoint } from '../../hooks/useXlog';
import { formatRequestTime } from './xlogTime';
import { observeChartResize } from '../charts/observeChartResize';

export type XlogItem = XlogRequest;
export type XlogZoom = { start: number; end: number };

function scatterData(
  items: XlogPoint[],
  errors: boolean,
  compact: boolean,
  log: boolean,
  zoom?: XlogZoom,
) {
  const data = items
    .filter((item) => item.payload.status >= 400 === errors)
    .map((item) => ({
      name: String(item.id),
      value: [
        item.payload.started_at,
        log ? Math.max(1, item.payload.duration_ms) : item.payload.duration_ms,
      ],
      item,
    }));
  // 확대 해제와 구간 이동을 위해 원본은 유지하고 보이는 점만 센다.
  const count = zoom
    ? data.reduce((n, { value: [time] }) => (time >= zoom.start && time <= zoom.end ? n + 1 : n), 0)
    : data.length;
  // 1ms 이하에 수만 건이 겹치면 하나의 경로를 채우는 데 수 초가 걸린다.
  // ECharts는 4px 미만의 대량 점을 개별 fillRect로 그린다.
  if (count > 10_000) return { data, symbolSize: 3 };
  if (count > 3000) return { data, symbolSize: 4 };
  if (zoom) return { data, symbolSize: count <= 30 ? 10 : count <= 300 ? 8 : 6 };
  if (!compact) return { data, symbolSize: 6 };
  return { data, symbolSize: errors ? (data.length < 100 ? 6 : 5) : 4 };
}

function zoomOptions(zoom?: XlogZoom) {
  return zoom
    ? { startValue: zoom.start, endValue: zoom.end, rangeMode: ['value', 'value'] as const }
    : { start: 0, end: 100, rangeMode: ['percent', 'percent'] as const };
}

export default function XlogChart({
  items,
  onSelect,
  rangeMinutes,
  rangeEnd,
  zoom,
  onZoomChange,
  compact = false,
  externalLegend = false,
  shortOnly = false,
}: {
  compact?: boolean;
  externalLegend?: boolean;
  shortOnly?: boolean;
  items: XlogPoint[];
  onSelect: (item: XlogPoint) => void;
  rangeMinutes?: number;
  rangeEnd?: number;
  zoom?: XlogZoom;
  onZoomChange?: (zoom?: XlogZoom) => void;
}) {
  const log = !shortOnly;
  const element = useRef<HTMLDivElement>(null);
  const currentChart = useRef<import('echarts').ECharts | undefined>(undefined);
  const currentItems = useRef(items);
  currentItems.current = items;
  const savedZoom = useRef(zoom);
  if (compact) savedZoom.current = zoom;
  const zoomChanged = useRef(onZoomChange);
  zoomChanged.current = onZoomChange;
  const updatingZoom = useRef(false);
  const oldestPoint = items.reduce(
    (oldest, item) => Math.min(oldest, item.payload.started_at),
    Infinity,
  );
  const newestPoint = items.reduce(
    (newest, item) => Math.max(newest, item.payload.started_at),
    -Infinity,
  );
  const liveRange = useRef<{ min?: number; max?: number }>({});
  liveRange.current = {
    min:
      rangeMinutes && rangeEnd
        ? Math.min(rangeEnd - rangeMinutes * 60_000, oldestPoint)
        : undefined,
    max: rangeEnd ? Math.max(rangeEnd, newestPoint) : undefined,
  };
  const currentRange = useRef<{ min?: number; max?: number }>({});
  currentRange.current = {
    min: savedZoom.current
      ? Math.min(liveRange.current.min ?? savedZoom.current.start, savedZoom.current.start)
      : liveRange.current.min,
    max: savedZoom.current
      ? Math.max(liveRange.current.max ?? savedZoom.current.end, savedZoom.current.end)
      : liveRange.current.max,
  };
  const theme = useTheme();
  useEffect(() => {
    let disposed = false;
    let chart: import('echarts').ECharts | undefined;
    let stopResize: (() => void) | undefined;
    void import('echarts').then((echarts) => {
      if (disposed || !element.current) {
        return;
      }
      chart = echarts.init(element.current);
      currentChart.current = chart;
      const color = theme === 'dark' ? '#aab5c0' : '#53667a';
      const blue = chartBlue[theme];
      const series = [
        {
          name: 'HTTP 2xx·3xx',
          color: blue,
          symbol: 'circle',
          errors: false,
        },
        {
          name: 'HTTP 4xx·5xx',
          color: theme === 'dark' ? '#eb9f82' : '#d57556',
          symbol: 'diamond',
          errors: true,
        },
      ];
      chart.setOption({
        baseOption: {
          animation: false,
          backgroundColor: 'transparent',
          textStyle: { fontFamily: getComputedStyle(element.current).fontFamily, fontSize: 10 },
          grid: compact
            ? { left: 49, right: 23, top: externalLegend ? 14 : 36, bottom: 32 }
            : { left: 62, right: 20, top: 54, bottom: 70 },
          legend: {
            show: !externalLegend,
            type: 'scroll',
            selectedMode: compact ? false : true,
            formatter: compact ? (name: string) => name.replace('HTTP ', '') : undefined,
            top: compact ? 0 : 8,
            left: 0,
            right: 'auto',
            padding: 0,
            textStyle: { color, fontSize: 11 },
            itemWidth: compact ? 7 : 8,
            itemHeight: compact ? 7 : 8,
            itemGap: 15,
            data: series.map((s) => ({
              name: s.name,
              icon: s.symbol,
            })),
          },
          toolbox: {
            // 도구 모음을 끄면 구간 선택도 해제되므로, 종합 현황에서는 아이콘 크기만 줄인다.
            showTitle: !compact,
            top: compact ? 0 : 8,
            right: 0,
            padding: compact ? 0 : 15,
            itemGap: compact ? 0 : 10,
            itemSize: compact ? 0 : 15,
            feature: { dataZoom: { yAxisIndex: 'none' }, restore: { show: !compact } },
            iconStyle: { borderColor: color },
          },
          tooltip: {
            confine: true,
            backgroundColor: theme === 'dark' ? '#102239' : '#fff',
            borderColor: blue,
            textStyle: { color },
            formatter: (value: unknown) => {
              const point = (value as { data: { item: XlogPoint } }).data.item;
              return `${formatRequestTime(point.payload.started_at)}<br/>${point.payload.duration_ms} ms · HTTP ${point.payload.status}`;
            },
          },
          xAxis: {
            type: 'time',
            min: currentRange.current.min,
            max: currentRange.current.max,
            splitNumber: 4,
            axisTick: { show: !compact },
            axisLabel: {
              color,
              fontSize: compact ? 11 : 10,
              hideOverlap: true,
              ...(compact
                ? {
                    showMinLabel: false,
                    showMaxLabel: false,
                    formatter: (value: number) => {
                      const range = savedZoom.current;
                      if (range && range.end - range.start < 5 * 60_000) {
                        const time = formatRequestTime(value);
                        return range.end - range.start < 5000
                          ? time + '.' + String(new Date(value).getMilliseconds()).padStart(3, '0')
                          : time;
                      }
                      return new Date(value).toLocaleTimeString('en-GB', {
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                    },
                  }
                : {}),
            },
            axisLine: { lineStyle: { color: '#35516e' } },
            splitLine: { show: false },
          },
          yAxis: {
            type: log ? 'log' : 'value',
            min: log ? 1 : 0,
            max: log
              ? ({ max }: { max: number }) => 10 ** Math.ceil(Math.log10(Math.max(10, max || 0)))
              : 1000,
            splitNumber: log ? 6 : 3,
            axisLabel: {
              color,
              fontSize: compact ? 11 : 10,
              hideOverlap: true,
              formatter: (v: number) =>
                v >= 1000 ? v / 1000 + ' s' : v === 1 && log ? '≤1 ms' : v + ' ms',
            },
            splitLine: {
              lineStyle: {
                color: compact
                  ? theme === 'dark'
                    ? '#393f46'
                    : '#dce4eb'
                  : theme === 'dark'
                    ? '#23364c'
                    : '#e9edf4',
                type: 'solid',
              },
            },
          },
          dataZoom: [
            {
              type: 'inside',
              ...(compact ? { zoomOnMouseWheel: false, moveOnMouseMove: false } : {}),
              ...zoomOptions(savedZoom.current),
            },
            {
              type: 'slider',
              show: !compact,
              bottom: 8,
              height: 18,
              left: compact ? 38 : 62,
              right: compact ? 8 : 20,
              showDetail: false,
              showDataShadow: false,
              borderColor: 'transparent',
              fillerColor: blue + '40',
              backgroundColor: theme === 'dark' ? '#2b415b' : '#dce3ed',
              textStyle: { color },
              ...zoomOptions(savedZoom.current),
            },
          ],
          series: series.map((series) => ({
            name: series.name,
            type: 'scatter',
            // 분할 렌더링의 지우기·재등장을 피하고 대량 점은 배치 경로로 표시
            progressive: 0,
            large: true,
            symbol: series.symbol,
            itemStyle: {
              color: series.color,
              opacity: series.errors ? 0.95 : 0.55,
            },
            emphasis: { scale: 2 },
            ...scatterData(currentItems.current, series.errors, compact, log, savedZoom.current),
          })),
        },
        // 좁은 카드에서는 범례와 도구 버튼을 별도 줄에 배치
        media: externalLegend
          ? []
          : compact
            ? [
                {
                  query: { maxHeight: 210 },
                  option: { grid: { top: 28, bottom: 25 }, yAxis: { splitNumber: log ? 6 : 2 } },
                },
                { option: { grid: { top: 36, bottom: 32 }, yAxis: { splitNumber: log ? 6 : 3 } } },
              ]
            : [
                {
                  query: { maxWidth: 440 },
                  option: {
                    legend: { left: 0, right: 'auto', top: 8, itemGap: 24 },
                    toolbox: { top: 38 },
                    grid: { left: 56, right: 16, top: 90 },
                  },
                },
                {
                  option: {
                    legend: { left: 0, right: 'auto', top: 8, itemGap: 90 },
                    toolbox: { top: 8 },
                    grid: { left: 62, right: 20, top: 54 },
                  },
                },
              ],
      });
      chart.on('click', (event) => {
        const item = (event.data as { item?: XlogPoint })?.item;
        if (item) {
          onSelect(item);
        }
      });
      chart.on('datazoom', () => {
        if (updatingZoom.current || !chart) {
          return;
        }
        const view = chart.getOption() as {
          xAxis: Array<{ min?: number; max?: number }>;
          dataZoom: Array<{
            startValue?: number;
            endValue?: number;
            start: number;
            end: number;
          }>;
        };
        const axis = view.xAxis[0];
        const selected = view.dataZoom[0];
        const min = axis?.min ?? currentRange.current.min;
        const max = axis?.max ?? currentRange.current.max;
        if (!selected || min === undefined || max === undefined) {
          return;
        }
        // 사용자 선택을 축의 절대 시각으로 보관하여 조회 시간축 이동과 분리
        const next =
          selected.start === 0 && selected.end === 100
            ? undefined
            : {
                start: selected.startValue ?? min + ((max - min) * selected.start) / 100,
                end: selected.endValue ?? min + ((max - min) * selected.end) / 100,
              };
        if (savedZoom.current?.start === next?.start && savedZoom.current?.end === next?.end) {
          return;
        }
        savedZoom.current = next;
        zoomChanged.current?.(next);
      });
      chart.on('restore', () => {
        savedZoom.current = undefined;
        currentRange.current = liveRange.current;
        updatingZoom.current = true;
        chart?.setOption({
          xAxis: liveRange.current,
          dataZoom: [zoomOptions(), zoomOptions()],
        });
        updatingZoom.current = false;
        zoomChanged.current?.(undefined);
      });
      if (compact)
        chart.dispatchAction({
          type: 'takeGlobalCursor',
          key: 'dataZoomSelect',
          dataZoomSelectActive: true,
        });
      stopResize = observeChartResize(element.current, () => chart?.resize());
    });
    return () => {
      disposed = true;
      stopResize?.();
      chart?.dispose();
      currentChart.current = undefined;
    };
  }, [theme, onSelect, compact, log, shortOnly, externalLegend]);
  useEffect(() => {
    const chart = currentChart.current;
    if (!chart) {
      return;
    }
    // 축 갱신 시 절대 선택값을 재적용하여 새 자료에서도 같은 시각 유지
    updatingZoom.current = true;
    chart.setOption({
      xAxis: currentRange.current,
      dataZoom: [zoomOptions(savedZoom.current), zoomOptions(savedZoom.current)],
      series: [false, true].map((errors) =>
        scatterData(items, errors, compact, log, savedZoom.current),
      ),
    });
    updatingZoom.current = false;
  }, [items, rangeMinutes, rangeEnd, compact, log, zoom]);
  return (
    <div
      ref={element}
      className="xlog-scatter"
      role="img"
      aria-label="XLog 요청 응답시간 분포 차트"
    />
  );
}
