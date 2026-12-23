import { chartBlue } from '../ui/chartPalette';
import { TextButton, Button } from '../ui';

// 시간별 자원 및 응답시간 차트 표시
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Surface from '../ui/Surface';
import { ReloadOutlined } from '@ant-design/icons';
import { Card, theme as antTheme } from 'antd';
import { useTheme, type Theme } from '../../theme';
import { observeChartResize } from './observeChartResize';
import {
  byteUnitFor,
  formatBytes,
  formatCount,
  formatPercent,
  type ByteUnit,
} from '../../utils/format';

type Point = object;
export type MetricSeriesStyle = {
  color: string;
  lineType: 'solid' | 'dashed' | 'dotted';
  borderStyle: 'solid' | 'dashed' | 'dotted';
  symbol: string;
};
export type NamedMetricSeries = {
  id?: string;
  name: string;
  points: Point[];
  styleIndex?: number;
  style?: MetricSeriesStyle;
};
const seriesStyles: readonly MetricSeriesStyle[] = [
  { color: '#4bd9f5', lineType: 'solid', borderStyle: 'solid', symbol: 'circle' },
  { color: '#b49afa', lineType: 'dashed', borderStyle: 'dashed', symbol: 'rect' },
  { color: '#56d9b1', lineType: 'dotted', borderStyle: 'dotted', symbol: 'triangle' },
  { color: '#ffbd70', lineType: 'solid', borderStyle: 'solid', symbol: 'diamond' },
  { color: '#f78fa6', lineType: 'dashed', borderStyle: 'dashed', symbol: 'pin' },
  { color: '#75afff', lineType: 'dotted', borderStyle: 'dotted', symbol: 'arrow' },
  { color: '#d0b0ff', lineType: 'solid', borderStyle: 'solid', symbol: 'rect' },
  { color: '#ff936b', lineType: 'dashed', borderStyle: 'dashed', symbol: 'triangle' },
  { color: '#85d7a3', lineType: 'dotted', borderStyle: 'dotted', symbol: 'diamond' },
  { color: '#e7c777', lineType: 'solid', borderStyle: 'solid', symbol: 'pin' },
  { color: '#69bfc8', lineType: 'dashed', borderStyle: 'dashed', symbol: 'arrow' },
  { color: '#cba4c7', lineType: 'dotted', borderStyle: 'dotted', symbol: 'circle' },
];
const lightColors = [
  '#0072b2',
  '#7553a6',
  '#00845f',
  '#d55e00',
  '#a64d79',
  '#3578a8',
  '#946200',
  '#b54450',
  '#457539',
  '#956142',
  '#3f6d80',
  '#765765',
];
export function metricSeriesStyle(index: number, theme: Theme = 'dark'): MetricSeriesStyle {
  const position = ((index % seriesStyles.length) + seriesStyles.length) % seriesStyles.length;
  const style = seriesStyles[position];
  return theme === 'light' ? { ...style, color: lightColors[position] } : style;
}

export default function MetricChart({
  title,
  points,
  xKey,
  yKey,
  unit = '',
  series,
  summary,
  capacity,
  context,
  showLegend = false,
  liveWindow,
  reference,
  dense = !!reference,
  comparison,
  presentation = 'line',
  headingAction,
  headingIcon,
  className = '',
  emptyValue = '미수집',
}: {
  title: string;
  points: Point[];
  xKey: string;
  yKey: string;
  unit?: string;
  series?: NamedMetricSeries[];
  summary?: ReactNode;
  capacity?: number | null;
  context?: string;
  showLegend?: boolean;
  liveWindow?: number;
  // 고정 구간의 기준선과 강조 구간만 표시하는 내장 차트
  reference?: {
    from: number;
    to: number;
    limit: number | null;
    intervals: [number, number][];
    at?: number;
    failures?: number[];
  };
  dense?: boolean;
  comparison?: {
    last: boolean;
    probe: { current: ((time: number | null) => void) | null };
    range?: { min: number; max: number };
  };
  presentation?: 'line' | 'bar';
  headingAction?: ReactNode;
  headingIcon?: ReactNode;
  className?: string;
  emptyValue?: string;
}) {
  const { token } = antTheme.useToken();
  const theme = useTheme();
  const shared = Boolean(comparison);
  const fixed = shared || !!reference;
  const probe = comparison?.probe;
  const keyIndex = useRef(-1);
  const [following, setFollowing] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  );
  const exploredWindow = useRef<
    { min: number; max: number; start: number; end: number } | undefined
  >(undefined);
  const liveEnabled = useRef(Boolean(liveWindow));
  liveEnabled.current = Boolean(liveWindow);
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) {
      return;
    }
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const container = useRef<HTMLDivElement>(null);
  const currentChart = useRef<import('echarts/core').EChartsType | undefined>(undefined);
  const layoutResizing = useRef(false);
  const inputs = useMemo(
    () => (series?.length ? series : [{ name: '', points }]),
    [points, series],
  );
  const styles = useMemo(
    () =>
      inputs.map((item, index) => {
        const style = item.style ?? metricSeriesStyle(item.styleIndex ?? index, theme);
        return dense ? { ...style, color: chartBlue[theme] } : style;
      }),
    [inputs, theme, dense],
  );
  const timelines = useMemo(
    () => inputs.map((item) => ({ name: item.name, entries: ordered(item.points, xKey, yKey) })),
    [inputs, xKey, yKey],
  );
  const timestamps = useMemo(
    () =>
      [
        ...new Set(
          timelines.flatMap((item) =>
            item.entries
              .map((entry) => entry.timestamp)
              .filter((value): value is number => value != null),
          ),
        ),
      ].sort((a, b) => a - b),
    [timelines],
  );
  const isMulti = Boolean(series?.length);
  const chartSeries = useMemo(
    () =>
      timelines.map((item, index) => {
        const style = styles[index];
        const data = item.entries
          .filter((entry) => entry.timestamp != null)
          .map((entry) => [entry.timestamp!, entry.value]);
        const marker =
          reference?.at != null
            ? item.entries.find((point) => point.timestamp === reference.at)
            : liveWindow
              ? item.entries.at(-1)
              : undefined;
        const failures = new Set(reference?.failures);
        const failedPoints = reference?.failures?.length
          ? item.entries
              .filter((p) => p.timestamp != null && failures.has(p.timestamp) && p.value != null)
              .map((p) => ({
                name: '점검 실패',
                coord: [p.timestamp!, p.value!],
                symbolSize: p === marker ? 10 : 7,
                itemStyle: { color: theme === 'dark' ? '#ffad8b' : '#ad421c' },
              }))
          : [];
        const marked =
          marker?.timestamp != null && marker.value != null && !failures.has(marker.timestamp)
            ? [
                {
                  name: reference ? '발생 시점' : '최신 값',
                  coord: [marker.timestamp, marker.value],
                },
              ]
            : [];
        // 수집 공백 사이에 한 점만 남으면 선으로 표시할 수 없다.
        const isolated =
          reference?.at != null &&
          data.some(
            ([, value], i) => value != null && data[i - 1]?.[1] == null && data[i + 1]?.[1] == null,
          );
        return {
          name: item.name || undefined,
          type: presentation,
          barMaxWidth: 36,
          itemStyle:
            presentation === 'bar'
              ? { color: token.colorPrimary, borderRadius: [3, 3, 0, 0] }
              : undefined,
          color: style.color,
          symbol: style.symbol,
          showSymbol: item.entries.length <= 1 || isolated,
          symbolSize: isolated ? 4 : 6,
          connectNulls: false,
          smooth: false,
          lineStyle: { width: 1.5, type: style.lineType, color: style.color },
          ...(reference && {
            sampling: 'lttb' as const,
            markLine: {
              silent: true,
              symbol: 'none',
              label: { show: false },
              lineStyle: {
                type: 'dashed' as const,
                color: theme === 'dark' ? '#ffad8b' : '#ad421c',
              },
              data: reference.limit == null ? [] : [{ yAxis: reference.limit }],
            },
            markArea: {
              silent: true,
              itemStyle: { color: style.color, opacity: 0.12 },
              data: reference.intervals.map(
                ([a, b]) => [{ xAxis: a }, { xAxis: b }] as [{ xAxis: number }, { xAxis: number }],
              ),
            },
          }),
          markPoint:
            presentation === 'line' && (marked.length || failedPoints.length)
              ? {
                  symbol: dense ? style.symbol : 'circle',
                  symbolSize: dense && !reference ? 5 : 8,
                  silent: true,
                  label: { show: false },
                  itemStyle: {
                    color: style.color,
                    borderColor: theme === 'dark' ? '#e7effa' : '#ffffff',
                    borderWidth: dense ? 1 : 2,
                    shadowBlur: 0,
                    shadowColor: style.color,
                  },
                  data: [...marked, ...failedPoints],
                }
              : undefined,
          emphasis: { focus: 'series' as const, scale: 1.5 },
          areaStyle: dense
            ? {
                opacity: 1,
                color: {
                  type: 'linear' as const,
                  x: 0,
                  y: 0,
                  x2: 0,
                  y2: 1,
                  colorStops: [
                    { offset: 0, color: style.color + '20' },
                    { offset: 1, color: style.color + '02' },
                  ],
                },
              }
            : { opacity: isMulti ? 0.06 : 0.12, color: style.color },
          data,
        };
      }),
    [
      styles,
      isMulti,
      timelines,
      theme,
      liveWindow,
      reference,
      dense,
      presentation,
      token.colorPrimary,
    ],
  );
  const values = useMemo(
    () =>
      timelines.flatMap((item) =>
        item.entries.map(({ value }) => value).filter((value): value is number => value != null),
      ),
    [timelines],
  );
  const maximum = Math.max(0, ...values.map(Math.abs));
  const axisMax =
    typeof capacity === 'number' && Number.isFinite(capacity) && capacity > 0
      ? Math.max(capacity, maximum)
      : unit === 'ratio'
        ? Math.max(1, maximum)
        : undefined;
  const byteUnit = useMemo<ByteUnit>(() => byteUnitFor(axisMax ?? maximum), [axisMax, maximum]);
  const displayUnit = unit === 'bytes' ? byteUnit : unit === 'ratio' ? '%' : unit;
  const formatValue = useMemo(
    () =>
      (value: number, includeUnit = true) => {
        if (unit === 'bytes') {
          const formatted = formatBytes(value, byteUnit);
          return includeUnit ? formatted : formatted.replace(` ${byteUnit}`, '');
        }
        if (unit === 'ratio') {
          return includeUnit ? formatPercent(value) : formatPercent(value).replace('%', '');
        }
        return `${value.toLocaleString('ko-KR')}${includeUnit ? unit : ''}`;
      },
    [byteUnit, unit],
  );
  const summaries = useMemo(
    () =>
      timelines.map((item) => {
        const valid = item.entries.filter(
          (entry) => entry.timestamp != null && entry.value != null,
        );
        const latest = valid.at(-1)?.value;
        return `${item.name ? `${item.name}: ` : ''}${latest == null ? '수집된 지점 없음' : `${formatCount(valid.length)}개 지점, 최근 값 ${formatValue(latest)}`}`;
      }),
    [formatValue, timelines],
  );
  const latestTimestamp = timestamps.at(-1);
  // 유효한 시각의 수집 표본으로 통계 계산. 마지막 미수집 값은 이전 값으로 대체하지 않음
  const statistics = useMemo(
    () =>
      timelines.map((item, index) => {
        const samples = item.entries.filter((entry) => entry.timestamp != null);
        const values = samples
          .map((entry) => entry.value)
          .filter((value): value is number => value != null);
        const style = styles[index];
        return {
          name: item.name || title,
          style,
          min: values.length ? Math.min(...values) : null,
          max: values.length ? Math.max(...values) : null,
          average: values.length
            ? values.reduce((sum, value) => sum + value, 0) / values.length
            : null,
          latest: samples.at(-1)?.value ?? null,
        };
      }),
    [styles, timelines, title],
  );
  const liveEnd =
    liveWindow && latestTimestamp != null ? Math.max(Date.now(), latestTimestamp) : undefined;
  const axisColor = dense
    ? theme === 'dark'
      ? '#aab5c0'
      : '#53667a'
    : theme === 'dark'
      ? '#9fb2cc'
      : '#475467';
  const options = useMemo(
    () => ({
      animation: false,
      backgroundColor: 'transparent',
      color: seriesStyles.map((_, index) => metricSeriesStyle(index, theme).color),
      textStyle: { fontFamily: token.fontFamily, fontSize: 10 },
      grid: dense
        ? {
            left: 36,
            right: reference ? 22 : 15,
            top: showLegend ? 40 : fixed ? 10 : 18,
            bottom: shared && !comparison?.last ? 10 : 31,
          }
        : { left: 4, right: 12, top: showLegend ? 58 : 30, bottom: 8, containLabel: true },
      ...(showLegend
        ? {
            legend: {
              type: 'scroll' as const,
              top: 0,
              left: 0,
              right: 0,
              textStyle: { color: theme === 'dark' ? '#9fb2cc' : '#475467', fontSize: 11 },
            },
          }
        : {}),
      tooltip: {
        trigger: 'axis' as const,
        showContent: !shared,
        confine: true,
        backgroundColor: theme === 'dark' ? '#102239' : '#ffffff',
        borderColor: theme === 'dark' ? '#35516e' : '#dce3ed',
        borderWidth: 1,
        padding: [10, 14],
        textStyle: { color: theme === 'dark' ? '#e7effa' : '#101828', fontSize: 12 },
        extraCssText: 'border-radius:10px;box-shadow:0 8px 24px rgba(16,24,40,.12);',
        axisPointer: {
          type: 'line' as const,
          ...(shared ? { snap: true, animation: false } : {}),
          lineStyle: { color: '#98A2B3', type: 'dashed' as const },
        },
        valueFormatter: (value: unknown) => {
          const numeric = Array.isArray(value) ? value[1] : value;
          return numeric == null ? '미수집' : formatValue(Number(numeric));
        },
      },
      xAxis: {
        type: 'time' as const,
        ...(fixed ? { splitNumber: 4 } : {}),
        min:
          reference?.from ??
          comparison?.range?.min ??
          (liveWindow && liveEnd != null ? liveEnd - liveWindow : undefined),
        max: reference?.to ?? comparison?.range?.max ?? liveEnd,
        boundaryGap: [0, 0] as [number, number],
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: {
          show: !dense || fixed,
          lineStyle: {
            color: theme === 'dark' ? '#2c3038' : '#e2e8f0',
            ...(fixed ? { type: 'dotted' as const, opacity: theme === 'dark' ? 0.95 : 0.6 } : {}),
          },
        },
        axisLabel: {
          color: axisColor,
          show: !shared || comparison?.last,
          fontSize: 11,
          margin: dense ? 9 : 14,
          hideOverlap: true,
          formatter: (value: string | number) => axisTime(Number(value), timestamps),
          ...(dense && !reference ? { showMinLabel: false, showMaxLabel: false } : {}),
        },
      },
      yAxis: {
        type: 'value' as const,
        min: 0,
        max: axisMax,
        splitNumber: unit === 'ratio' || (reference && unit === '%') ? 2 : 4,
        name: dense ? '' : displayUnit,
        nameTextStyle: { color: theme === 'dark' ? '#9fb2cc' : '#475467', fontSize: 11 },
        splitLine: {
          lineStyle: {
            color: dense
              ? theme === 'dark'
                ? '#393f46'
                : '#dce4eb'
              : theme === 'dark'
                ? '#23364c'
                : '#e2e8f0',
            type: fixed ? ('dashed' as const) : ('solid' as const),
          },
        },
        axisLabel: {
          color: axisColor,
          fontSize: 11,
          margin: dense ? 8 : 12,
          formatter: (value: number) => formatValue(value, false),
        },
      },
      dataZoom: [
        {
          type: 'inside' as const,
          ...(fixed ? { disabled: true } : {}),
          xAxisIndex: 0,
          filterMode: 'none' as const,
          ...(liveWindow
            ? { start: 0, end: 100, rangeMode: ['percent', 'percent'] as ['percent', 'percent'] }
            : {}),
        },
      ],
      series: chartSeries,
    }),
    [
      comparison,
      reference,
      fixed,
      shared,
      axisColor,
      dense,
      axisMax,
      liveWindow,
      liveEnd,
      reducedMotion,
      chartSeries,
      displayUnit,
      formatValue,
      isMulti,
      timelines,
      timestamps,
      showLegend,
      theme,
    ],
  );
  const latestOptions = useRef(options);
  latestOptions.current = options;
  useEffect(() => {
    if (!container.current || typeof ResizeObserver === 'undefined') {
      return;
    }
    let disposed = false;
    let disposeChart: (() => void) | undefined;
    void import('./chartEngine').then(({ createMetricChart }) => {
      if (disposed || !container.current) {
        return;
      }
      const chart = createMetricChart(container.current, latestOptions.current, shared);
      if (probe) {
        chart.on('updateAxisPointer', (params) => {
          const point = (params as { axesInfo?: { value: number }[] }).axesInfo?.[0];
          if (point) probe.current?.(point.value);
        });
      }
      currentChart.current = chart;
      // 탐색한 시간 범위를 고정하되 새 수집값은 계속 반영
      chart.on('datazoom', () => {
        if (!liveEnabled.current) {
          return;
        }
        const view = chart.getOption() as {
          xAxis: Array<{ min: number; max: number }>;
          dataZoom: Array<{ startValue?: number; endValue?: number; start: number; end: number }>;
        };
        const axis = view.xAxis[0];
        const zoom = view.dataZoom[0];
        exploredWindow.current = {
          min: axis.min,
          max: axis.max,
          start: zoom.startValue ?? axis.min + ((axis.max - axis.min) * zoom.start) / 100,
          end: zoom.endValue ?? axis.min + ((axis.max - axis.min) * zoom.end) / 100,
        };
        setFollowing(false);
      });
      const stopResize = observeChartResize(
        container.current,
        () => chart.resize(),
        (pending) => {
          layoutResizing.current = pending;
        },
      );
      void document.fonts?.ready.then(() => {
        if (!disposed) {
          chart.resize();
        }
      });
      disposeChart = () => {
        stopResize();
        currentChart.current = undefined;
        chart.dispose();
      };
    });
    return () => {
      disposed = true;
      disposeChart?.();
    };
  }, [probe, shared]);
  // 항상 데이터를 갱신하고 탐색 중에는 시간축·확대 범위만 유지
  useEffect(() => {
    if (!currentChart.current) {
      return;
    }

    const view = !following && liveWindow ? exploredWindow.current : undefined;
    currentChart.current.setOption(
      view
        ? {
            ...options,
            xAxis: { ...options.xAxis, min: view.min, max: view.max },
            dataZoom: [
              {
                ...options.dataZoom[0],
                startValue: view.start,
                endValue: view.end,
                rangeMode: ['value', 'value'],
              },
            ],
          }
        : options,
      { replaceMerge: ['series'] },
    );
  }, [options, following, liveWindow]);
  // 200ms마다 시간축만 이동. 폭 전환 중에는 레이아웃과의 중복 작업을 중단
  // 탐색 중·백그라운드·동작 축소 설정에서는 중단
  useEffect(() => {
    if (shared || !liveWindow || !following || reducedMotion) {
      return;
    }
    const timer = window.setInterval(() => {
      const current = latestOptions.current;
      if (
        document.hidden ||
        layoutResizing.current ||
        !currentChart.current ||
        current.xAxis.max == null
      ) {
        return;
      }
      const end = Math.max(Date.now(), current.xAxis.max);
      currentChart.current.setOption({
        animationDurationUpdate: 0,
        xAxis: { min: end - liveWindow, max: end },
      });
    }, 200);
    return () => window.clearInterval(timer);
  }, [shared, liveWindow, following, reducedMotion]);
  function resetZoom() {
    if (liveWindow) {
      exploredWindow.current = undefined;
      setFollowing(true);
      currentChart.current?.setOption(latestOptions.current, {
        replaceMerge: ['series'],
      });
    } else {
      currentChart.current?.dispatchAction({ type: 'dataZoom', start: 0, end: 100 });
    }
  }
  function inspectAt(index: number) {
    const data = chartSeries[0]?.data;
    if (!data?.length) return;
    keyIndex.current = Math.max(0, Math.min(index, data.length - 1));
    currentChart.current?.dispatchAction({
      type: 'showTip',
      seriesIndex: 0,
      dataIndex: keyIndex.current,
    });
    probe?.current?.(data[keyIndex.current][0]);
  }
  function leaveSample() {
    keyIndex.current = -1;
    probe?.current?.(null);
    currentChart.current?.dispatchAction({ type: 'hideTip' });
  }
  const summaryText = summaries.join('; ');
  const accessibleTitle = context ? `${context} · ${title}` : title;
  const plot = (
    <div
      ref={container}
      className={reference ? className : 'ui-metric__plot'}
      tabIndex={fixed ? 0 : undefined}
      onMouseLeave={fixed ? leaveSample : undefined}
      onBlur={fixed ? leaveSample : undefined}
      onFocus={
        fixed
          ? (e) => {
              if (e.currentTarget.matches(':focus-visible'))
                inspectAt(
                  reference?.at != null ? timestamps.indexOf(reference.at) : timestamps.length - 1,
                );
            }
          : undefined
      }
      onKeyDown={
        fixed
          ? (e) => {
              if (e.key === 'Escape') {
                leaveSample();
                return;
              }
              const index = keyIndex.current < 0 ? timestamps.length - 1 : keyIndex.current;
              const next: Record<string, number> = {
                ArrowLeft: index - 1,
                ArrowRight: index + 1,
                Home: 0,
                End: timestamps.length - 1,
              };
              if (Object.hasOwn(next, e.key)) {
                e.preventDefault();
                inspectAt(next[e.key]);
              }
            }
          : undefined
      }
      role="img"
      aria-label={`${accessibleTitle}: ${summaryText}`}
    />
  );
  if (reference) return plot;
  const statisticsTable = (
    <div
      className={dense ? 'ui-metric__statistics' : 'metric-chart-statistics'}
      role="region"
      tabIndex={0}
      aria-label={`${accessibleTitle} 수집 표본 통계 스크롤`}
    >
      <table
        aria-label={`${accessibleTitle} 수집 표본 통계`}
        style={dense ? undefined : { fontSize: token.fontSizeSM }}
      >
        <caption style={{ color: token.colorTextSecondary }}>
          {dense ? '조회 기간의 수집 표본 기준' : '조회 기간의 수집 표본 기준 · 확대 시에도 동일'}
        </caption>
        {dense && (
          <colgroup>
            <col style={{ width: 0 }} />
            {[0, 1, 2, 3].map((column) => (
              <col key={column} style={{ width: '25%' }} />
            ))}
          </colgroup>
        )}
        <thead>
          <tr>
            <th scope="col">지표</th>
            <th scope="col">최소</th>
            <th scope="col">최대</th>
            <th scope="col">평균</th>
            <th scope="col">최근</th>
          </tr>
        </thead>
        <tbody>
          {statistics.map((item, index) => (
            <tr key={index}>
              <th scope="row">
                <span
                  className="metric-chart-swatch"
                  style={{
                    borderColor: item.style.color,
                    borderTopStyle: item.style.borderStyle,
                  }}
                  aria-hidden="true"
                />
                {item.name}
              </th>
              {[item.min, item.max, item.average, item.latest].map((value, column) => (
                <td key={column}>
                  {value == null
                    ? emptyValue
                    : formatValue(
                        unit === 'ratio' || unit === 'bytes' ? value : Number(value.toFixed(2)),
                      )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  if (dense) {
    return (
      <Surface
        className={`ui-metric metric-chart-card ${className}`}
        bodyClassName="ui-metric__body"
        role="region"
        aria-label={`${accessibleTitle} 그래프`}
      >
        <header className="ui-metric__header">
          <h3 className="ui-icon-title">
            {headingIcon && (
              <span className="ui-title-icon" aria-hidden="true">
                {headingIcon}
              </span>
            )}
            <span className="ui-icon-title__text">{title}</span>
          </h3>
          <div className="ui-metric__actions">
            {headingAction}
            {!shared && (
              <TextButton
                type="button"
                className="ui-metric__reset"
                aria-label={`${title} 확대 초기화`}
                title="확대 초기화"
                onClick={resetZoom}
              >
                <ReloadOutlined aria-hidden="true" />
              </TextButton>
            )}
          </div>
        </header>
        <div className="ui-metric__summary">
          {summary}
          {shared && title === 'CPU' && statistics[0]?.max != null && (
            <span className="cpu-peak">최대 {formatValue(statistics[0].max)}</span>
          )}
        </div>
        {plot}
        {!shared && statisticsTable}
        <p className="visually-hidden">
          {title} 텍스트 요약: {summaryText}
        </p>
      </Surface>
    );
  }
  return (
    <Card
      size="small"
      styles={{
        header: { paddingInline: token.padding },
        body: { padding: token.padding },
      }}
      className={`metric-chart-card${dense ? ' metric-chart-dense' : ''}${presentation === 'bar' ? ' metric-chart-bars' : ''}`}
      role="region"
      aria-label={`${accessibleTitle} 그래프`}
      title={
        <h3 style={{ fontSize: token.fontSizeLG, margin: 0 }}>
          {title}
          {presentation === 'bar' && (
            <>
              {' '}
              · 현재{' '}
              {statistics[0]?.latest == null
                ? '미수집'
                : unit === 'bytes' && capacity
                  ? formatPercent(statistics[0].latest / capacity)
                  : formatValue(statistics[0].latest)}
            </>
          )}
        </h3>
      }
      extra={
        <Button
          type="text"
          aria-label={`${title} 확대 초기화`}
          title="초기화"
          icon={<ReloadOutlined />}
          iconPlacement={dense ? 'end' : 'start'}
          onClick={resetZoom}
        >
          초기화
        </Button>
      }
    >
      {presentation !== 'bar' && summary}
      <div
        ref={container}
        className="chart"
        role="img"
        aria-label={`${accessibleTitle}: ${summaryText}`}
      />
      {presentation === 'bar' ? (
        <details className="metric-chart-details">
          <summary>수집 표본 통계</summary>
          {summary}
          {statisticsTable}
        </details>
      ) : (
        statisticsTable
      )}
      <p className="metric-chart-summary">
        {title} 텍스트 요약: {summaryText}
      </p>
    </Card>
  );
}

function ordered(points: Point[], xKey: string, yKey: string) {
  return points
    .map((point, inputIndex) => ({
      point,
      inputIndex,
      timestamp: timestamp(field(point, xKey)),
      value: numeric(field(point, yKey)),
    }))
    .sort((left, right) =>
      left.timestamp == null
        ? right.timestamp == null
          ? left.inputIndex - right.inputIndex
          : 1
        : right.timestamp == null
          ? -1
          : left.timestamp - right.timestamp || left.inputIndex - right.inputIndex,
    );
}
function timestamp(value: unknown): number | null {
  if (value == null) {
    return null;
  }
  const parsed = new Date(typeof value === 'number' ? value : String(value)).getTime();
  return Number.isNaN(parsed) ? null : parsed;
}
function numeric(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
function axisTime(value: number | null | undefined, times: number[]) {
  if (value == null) {
    return '';
  }
  const date = new Date(value);
  const time = date.toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const multipleDays =
    times.length > 1 &&
    new Date(times[0]).toDateString() !== new Date(times.at(-1)!).toDateString();
  return multipleDays ? `${date.getMonth() + 1}/${date.getDate()} ${time}` : time;
}
function field(point: object, key: string): unknown {
  return (point as { [name: string]: unknown })[key];
}
