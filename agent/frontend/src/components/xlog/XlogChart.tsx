import { chartBlue } from '../ui/chartPalette';
// 수집된 요청을 시간·응답시간 좌표에 표시하고 선택 요청 반환
import { useEffect, useRef } from 'react';
import { useTheme } from '../../theme';
import type { XlogPage } from '../../generated';
import { observeChartResize } from '../charts/observeChartResize';

export type XlogItem = XlogPage['items'][number];
export type XlogZoom = { start: number; end: number };

function scatterData(items: XlogItem[], errors: boolean, compact: boolean, log = false) {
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
  // ECharts 대량 렌더링은 4px 미만의 기호를 사각형으로 대체한다.
  if (data.length > 3000) return { data, symbolSize: 4 };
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
  items: XlogItem[];
  onSelect: (item: XlogItem) => void;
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
      const escaped = (value: string) =>
        value
          .replaceAll('&', '&amp;')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;')
          .replaceAll('"', '&quot;');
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
              const point = (value as { data: { item: XlogItem } }).data.item;
              return `${escaped(point.instance_name)}<br/>${escaped(point.payload.method)} ${escaped(point.payload.path)}<br/>${point.payload.duration_ms} ms · HTTP ${point.payload.status}`;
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
            ...scatterData(currentItems.current, series.errors, compact, log),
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
        const item = (event.data as { item?: XlogItem })?.item;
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
      series: [false, true].map((errors) => scatterData(items, errors, compact, log)),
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
