import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import XlogChart from './XlogChart';
import { setTheme } from '../../theme';

const { setOption, resize, dispose, on, getOption } = vi.hoisted(() => ({
  setOption: vi.fn(),
  resize: vi.fn(),
  dispose: vi.fn(),
  on: vi.fn(),
  getOption: vi.fn(),
}));
vi.mock('echarts', () => ({
  init: () => ({ setOption, resize, dispose, on, getOption, dispatchAction: vi.fn() }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  setTheme('dark');
});

test('dense error plots retain every request and restore normal marker size when the window shrinks', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const now = Date.now();
  const items = Array.from({ length: 10_001 }, (_, index) => ({
    id: index + 1,
    project_id: 'sample',
    instance_id: 'prod',
    project_name: 'Sample',
    instance_name: 'Prod',
    received_at: new Date(now).toISOString(),
    payload: { started_at: now - index, duration_ms: 0, method: 'GET', path: '/', status: 500 },
  }));
  const choose = () => {};
  const view = render(<XlogChart items={items} onSelect={choose} />);
  await waitFor(() => expect(setOption.mock.calls.some(([value]) => value.baseOption)).toBe(true));
  const initial = setOption.mock.calls.find(([value]) => value.baseOption)![0].baseOption;
  expect(initial.series[1]).toMatchObject({ large: true, progressive: 0, symbolSize: 3 });
  expect(initial.series[1].data).toHaveLength(items.length);
  expect(initial.series[1].data[0].value).toEqual([now, 1]);
  view.rerender(<XlogChart items={items.slice(0, 3001)} onSelect={choose} />);
  expect(setOption.mock.calls.at(-1)![0].series[1].symbolSize).toBe(4);
  view.rerender(<XlogChart items={items.slice(0, 1)} onSelect={choose} />);
  expect(setOption.mock.calls.at(-1)![0].series[1].symbolSize).toBe(6);
  expect(setOption.mock.calls.at(-1)![0].series[1].data[0].item.id).toBe(1);
  expect(dispose).not.toHaveBeenCalled();
  view.rerender(<XlogChart compact items={items.slice(0, 1)} onSelect={choose} />);
  await waitFor(() =>
    expect(setOption.mock.calls.at(-1)?.[0].baseOption?.series[1].symbolSize).toBe(6),
  );
  view.rerender(<XlogChart compact items={items.slice(0, 100)} onSelect={choose} />);
  expect(setOption.mock.calls.at(-1)![0].series[1].symbolSize).toBe(5);
});

test('zoom sizes markers by visible requests and restores the dense plot on reset', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const now = Date.now();
  const items = Array.from({ length: 12_000 }, (_, id) => ({
    id,
    payload: { started_at: now - id * 1000, duration_ms: 0, status: 404 },
  }));
  const props = { items, compact: true, onSelect: vi.fn() };
  const view = render(<XlogChart {...props} />);
  await waitFor(() => expect(setOption).toHaveBeenCalled());
  const initial = setOption.mock.calls.find(([value]) => value.baseOption)![0].baseOption;
  const label = initial.xAxis.axisLabel.formatter;
  expect(initial.series[1].symbolSize).toBe(3);
  for (const [seconds, size] of [
    [10500, 3],
    [4000, 4],
    [500, 6],
    [100, 8],
    [5, 10],
  ]) {
    view.rerender(<XlogChart {...props} zoom={{ start: now - seconds * 1000, end: now }} />);
    const errors = setOption.mock.calls.at(-1)![0].series[1];
    expect(errors.symbolSize).toBe(size);
    expect(errors.data).toHaveLength(items.length);
  }
  expect(label(now)).toMatch(/^\d\d:\d\d:\d\d$/);
  expect(label(now)).not.toBe(label(now - 1000));
  view.rerender(<XlogChart {...props} zoom={{ start: now - 1000, end: now }} />);
  expect(label(now)).not.toBe(label(now - 100));
  view.rerender(<XlogChart {...props} />);
  expect(setOption.mock.calls.at(-1)![0].series[1].symbolSize).toBe(3);
  expect(label(now)).toMatch(/^\d\d:\d\d$/);
});

test('user zoom keeps absolute start and end across new records and polling, without feedback', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const item = {
    id: 1,
    project_id: 'p',
    instance_id: 'i',
    project_name: 'Project',
    instance_name: 'Instance',
    received_at: '2026-01-01T00:00:00Z',
    payload: { started_at: 5_500_000, duration_ms: 80, method: 'GET', path: '/', status: 200 },
  };
  const choose = () => {};
  const selected = vi.fn();
  const view = render(
    <XlogChart
      items={[item]}
      onSelect={choose}
      onZoomChange={selected}
      rangeMinutes={15}
      rangeEnd={6_000_000}
    />,
  );
  await waitFor(() => expect(on).toHaveBeenCalledWith('datazoom', expect.any(Function)));
  const initial = setOption.mock.calls.find(([value]) => value.baseOption)![0].baseOption;
  expect(initial).toMatchObject({
    animation: false,
  });
  expect(initial.series[1]).toMatchObject({ progressive: 0, large: true });
  expect(initial.series[0].data[0].name).toBe('1');
  expect(initial.tooltip.formatter({ data: initial.series[0].data[0] })).toMatch(
    /^\d\d:\d\d:\d\d<br\/>80 ms · HTTP 200$/,
  );
  getOption.mockReturnValue({
    xAxis: [{ min: 5_100_000, max: 6_000_000 }],
    dataZoom: [{ startValue: 5_400_000, endValue: 5_700_000, start: 10, end: 90 }],
  });
  act(() => on.mock.calls.find(([event]) => event === 'datazoom')?.[1]());
  expect(selected).toHaveBeenCalledWith({ start: 5_400_000, end: 5_700_000 });
  const nextItem = { ...item, id: 2, payload: { ...item.payload, started_at: 6_050_000 } };
  view.rerender(
    <XlogChart
      items={[item, nextItem]}
      onSelect={choose}
      onZoomChange={selected}
      rangeMinutes={15}
      rangeEnd={6_100_000}
    />,
  );
  expect(setOption.mock.calls.at(-1)?.[0].dataZoom).toEqual([
    expect.objectContaining({
      startValue: 5_400_000,
      endValue: 5_700_000,
      rangeMode: ['value', 'value'],
    }),
    expect.objectContaining({
      startValue: 5_400_000,
      endValue: 5_700_000,
      rangeMode: ['value', 'value'],
    }),
  ]);
  expect(setOption.mock.calls.at(-1)?.[0].series[0].data).toHaveLength(2);
  act(() => on.mock.calls.find(([event]) => event === 'datazoom')?.[1]());
  expect(selected).toHaveBeenCalledTimes(1);
});

test('rolling query keeps an early absolute selection within the full time axis', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const item = {
    id: 1,
    project_id: 'p',
    instance_id: 'i',
    project_name: 'Project',
    instance_name: 'Instance',
    received_at: '2026-01-01T00:00:00Z',
    payload: { started_at: 5_500_000, duration_ms: 80, method: 'GET', path: '/', status: 200 },
  };
  const choose = () => {};
  const selected = vi.fn();
  const view = render(
    <XlogChart
      items={[item]}
      onSelect={choose}
      onZoomChange={selected}
      rangeMinutes={15}
      rangeEnd={6_000_000}
    />,
  );
  await waitFor(() => expect(on).toHaveBeenCalledWith('datazoom', expect.any(Function)));
  getOption.mockReturnValue({
    xAxis: [{ min: 5_100_000, max: 6_000_000 }],
    dataZoom: [{ startValue: 5_200_000, endValue: 5_300_000, start: 11, end: 22 }],
  });
  act(() => on.mock.calls.find(([event]) => event === 'datazoom')?.[1]());
  expect(selected).toHaveBeenCalledWith({ start: 5_200_000, end: 5_300_000 });

  const newItem = { ...item, id: 2, payload: { ...item.payload, started_at: 6_400_000 } };
  view.rerender(
    <XlogChart
      items={[newItem]}
      onSelect={choose}
      onZoomChange={selected}
      rangeMinutes={15}
      rangeEnd={6_500_000}
    />,
  );
  const updated = setOption.mock.calls.at(-1)?.[0];
  expect(updated.xAxis.min).toBeLessThanOrEqual(5_200_000);
  expect(updated.xAxis.max).toBeGreaterThanOrEqual(5_300_000);
  expect(updated.dataZoom[0]).toMatchObject({
    startValue: 5_200_000,
    endValue: 5_300_000,
    rangeMode: ['value', 'value'],
  });
  expect(updated.series[0].data).toEqual([{ name: '2', value: [6_400_000, 80], item: newItem }]);
  expect(selected).toHaveBeenCalledTimes(1);

  act(() => on.mock.calls.find(([event]) => event === 'restore')?.[1]());
  expect(selected).toHaveBeenLastCalledWith(undefined);
  expect(setOption.mock.calls.at(-1)?.[0].xAxis).toEqual({ min: 5_600_000, max: 6_500_000 });
  view.rerender(
    <XlogChart
      items={[]}
      onSelect={choose}
      onZoomChange={selected}
      rangeMinutes={15}
      rangeEnd={6_600_000}
    />,
  );
  expect(setOption.mock.calls.at(-1)?.[0].xAxis).toEqual({ min: 5_700_000, max: 6_600_000 });
});

test('percentage-only zoom resolves against the current axis and toolbox restore clears it', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const selected = vi.fn();
  const choose = () => {};
  const view = render(
    <XlogChart
      items={[]}
      onSelect={choose}
      onZoomChange={selected}
      rangeMinutes={15}
      rangeEnd={6_000_000}
    />,
  );
  await waitFor(() => expect(on).toHaveBeenCalledWith('datazoom', expect.any(Function)));
  getOption.mockReturnValue({
    xAxis: [{ min: 5_100_000, max: 6_000_000 }],
    dataZoom: [{ start: 25, end: 75 }],
  });
  act(() => on.mock.calls.find(([event]) => event === 'datazoom')?.[1]());
  expect(selected).toHaveBeenLastCalledWith({ start: 5_325_000, end: 5_775_000 });
  act(() => on.mock.calls.find(([event]) => event === 'restore')?.[1]());
  expect(selected).toHaveBeenLastCalledWith(undefined);
  getOption.mockReturnValue({
    xAxis: [{ min: 5_100_000, max: 6_000_000 }],
    dataZoom: [{ start: 0, end: 100, startValue: 5_100_000, endValue: 6_000_000 }],
  });
  act(() => on.mock.calls.find(([event]) => event === 'datazoom')?.[1]());
  expect(selected).toHaveBeenLastCalledWith(undefined);
  view.rerender(
    <XlogChart
      items={[]}
      onSelect={choose}
      onZoomChange={selected}
      rangeMinutes={15}
      rangeEnd={6_100_000}
    />,
  );
  expect(setOption.mock.calls.at(-1)?.[0].dataZoom).toEqual([
    expect.objectContaining({ start: 0, end: 100, rangeMode: ['percent', 'percent'] }),
    expect.objectContaining({ start: 0, end: 100, rangeMode: ['percent', 'percent'] }),
  ]);
});

test('theme recreation reapplies the selected absolute zoom', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const selected = vi.fn();
  const choose = () => {};
  render(
    <XlogChart
      items={[]}
      onSelect={choose}
      onZoomChange={selected}
      rangeMinutes={15}
      rangeEnd={6_000_000}
    />,
  );
  await waitFor(() => expect(on).toHaveBeenCalledWith('datazoom', expect.any(Function)));
  getOption.mockReturnValue({
    xAxis: [{ min: 5_100_000, max: 6_000_000 }],
    dataZoom: [{ startValue: 5_400_000, endValue: 5_700_000, start: 33, end: 67 }],
  });
  act(() => on.mock.calls.find(([event]) => event === 'datazoom')?.[1]());
  act(() => setTheme('light'));
  await waitFor(() => expect(dispose).toHaveBeenCalled());
  await waitFor(() =>
    expect(setOption.mock.calls.filter(([value]) => value.baseOption)).toHaveLength(2),
  );
  const option = setOption.mock.calls.filter(([value]) => value.baseOption).at(-1)?.[0].baseOption;
  expect(option.dataZoom[0]).toMatchObject({
    startValue: 5_400_000,
    endValue: 5_700_000,
    rangeMode: ['value', 'value'],
  });
});
test.each([false, true])('XLog scatter and legend share markers (compact=%s)', async (compact) => {
  setTheme('light');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  render(<XlogChart compact={compact} items={[]} onSelect={() => {}} />);
  await waitFor(() => expect(setOption).toHaveBeenCalled());
  const option = setOption.mock.calls.find(([value]) => value.baseOption)?.[0].baseOption;
  expect(option.series[0]).toMatchObject({ symbol: 'circle', itemStyle: { color: '#407fc1' } });
  expect(option.series[1]).toMatchObject({ symbol: 'diamond', itemStyle: { color: '#d57556' } });
  expect(option.legend.data).toMatchObject([{ icon: 'circle' }, { icon: 'diamond' }]);
  expect(option.yAxis.type).toBe('log');
  expect(option.series[0].symbolSize).toBeGreaterThanOrEqual(4);
  expect(option.dataZoom).toHaveLength(2);
});
test('scatter time axis reflects the selected query interval rather than only recorded points', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  render(<XlogChart items={[]} onSelect={() => {}} rangeMinutes={15} rangeEnd={6000000} />);
  await waitFor(() => expect(setOption).toHaveBeenCalled());
  const axis = setOption.mock.calls.find(([value]) => value.baseOption)?.[0].baseOption.xAxis;
  expect(axis.min).toBe(5100000);
  expect(axis.max).toBe(6000000);
});

test('polling keeps zoom chart alive and includes older returned records in the time axis', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const item = {
    id: 1,
    project_id: 'p',
    instance_id: 'i',
    project_name: 'Project',
    instance_name: 'Instance',
    received_at: '2026-01-01T00:00:00Z',
    payload: { started_at: 5000000, duration_ms: 80, method: 'GET', path: '/', status: 200 },
  };
  const choose = () => {};
  const view = render(
    <XlogChart items={[item]} onSelect={choose} rangeMinutes={15} rangeEnd={6000000} />,
  );
  await waitFor(() => expect(setOption.mock.calls.some(([value]) => value.baseOption)).toBe(true));
  const first = setOption.mock.calls.find(([value]) => value.baseOption)?.[0].baseOption;
  expect(first.xAxis.min).toBe(5000000);
  view.rerender(
    <XlogChart items={[item]} onSelect={choose} rangeMinutes={15} rangeEnd={6100000} />,
  );
  expect(dispose).not.toHaveBeenCalled();
  expect(setOption.mock.calls.at(-1)?.[0].xAxis.min).toBe(5000000);
});

test('narrow charts reserve separate rows for HTTP legend, tools and plot and resize with the card', async () => {
  let resized = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const view = render(<XlogChart items={[]} onSelect={() => {}} />);
  await waitFor(() => expect(setOption).toHaveBeenCalled());
  const option = setOption.mock.calls.find(([value]) => value.baseOption)?.[0];
  expect(option.baseOption.legend.type).toBe('scroll');
  const narrow = option.media.find(
    (item: { query?: { maxWidth: number } }) => item.query?.maxWidth === 440,
  ).option;
  expect(narrow.legend.left).toBe(0);
  expect(narrow.legend.right).toBe('auto');
  expect(option.baseOption.legend.top).toBe(8);
  expect(narrow.toolbox.top).toBeGreaterThan(option.baseOption.legend.top);
  expect(narrow.grid.top).toBeGreaterThan(narrow.toolbox.top + 30);
  resized();
  await waitFor(() => expect(resize).toHaveBeenCalled());
  view.unmount();
  expect(dispose).toHaveBeenCalled();
});
