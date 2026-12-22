// 사용하는 차트 구성 요소 등록
import { LineChart, BarChart, type BarSeriesOption, type LineSeriesOption } from 'echarts/charts';
import {
  MarkPointComponent,
  MarkAreaComponent,
  MarkLineComponent,
  DataZoomComponent,
  GridComponent,
  TitleComponent,
  TooltipComponent,
  LegendComponent,
  type DataZoomComponentOption,
  type GridComponentOption,
  type TitleComponentOption,
  type TooltipComponentOption,
  type LegendComponentOption,
} from 'echarts/components';
import { init, use, connect, type ComposeOption } from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';

use([
  MarkPointComponent,
  MarkAreaComponent,
  MarkLineComponent,
  DataZoomComponent,
  LineChart,
  BarChart,
  GridComponent,
  TitleComponent,
  TooltipComponent,
  LegendComponent,
  CanvasRenderer,
]);

type MetricChartOption = ComposeOption<
  | DataZoomComponentOption
  | LineSeriesOption
  | BarSeriesOption
  | GridComponentOption
  | TitleComponentOption
  | TooltipComponentOption
  | LegendComponentOption
>;

export function createMetricChart(
  element: HTMLDivElement,
  option: MetricChartOption,
  compare = false,
) {
  const chart = init(element);
  if (compare) {
    chart.group = 'dashboard-resources';
    connect(chart.group);
  }
  chart.setOption(option);
  return chart;
}
