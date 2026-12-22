import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DefaultService, type XlogPage, type XlogRequest } from '../generated';
import type { XlogZoom } from '../components/xlog/XlogChart';

export type XlogPoint = {
  id: number;
  payload: Pick<XlogRequest['payload'], 'started_at' | 'duration_ms' | 'status'>;
};
export type XlogChartData = Omit<XlogPage, 'items' | 'points'> & {
  items: XlogPoint[];
  maxId: number;
  timedAt: number;
};

function unpack(page: XlogPage) {
  const { points, items, ...meta } = page;
  // 구버전 서버와 함께 배포되는 동안에도 기존 응답을 읽을 수 있다.
  const rows: XlogPoint[] =
    points?.map(([id, started_at, duration_ms, status]) => ({
      id,
      payload: { started_at, duration_ms, status },
    })) ?? items;
  return { ...meta, items: rows };
}

export function useXlog(
  project: string,
  instance: string,
  minutes: number,
  path = '',
  errorsOnly = false,
  zoom?: XlogZoom,
  search = '',
) {
  const client = useQueryClient();
  const live = minutes <= 60;
  const forceTimings = useRef(false);
  const queryKey = ['xlog', project, instance, minutes, path, errorsOnly, search || 0];
  const query = useQuery({
    queryKey,
    queryFn: async ({ queryKey, signal }): Promise<XlogChartData> => {
      const previous = client.getQueryData<XlogChartData>(queryKey);
      const afterId = previous?.maxId ?? 0;
      const now = Date.now();
      const includeTimings =
        !previous?.summary.count ||
        !live ||
        forceTimings.current ||
        now - previous.timedAt >= 30_000;
      const filters = { project, instance, minutes, path, search, errorsOnly, chart: true };
      const read = async (cursor?: number) => {
        const request = DefaultService.getXlog({ ...filters, includeTimings, afterId: cursor });
        const abort = () => request.cancel?.();
        signal.addEventListener('abort', abort);
        try {
          return unpack(await request);
        } finally {
          signal.removeEventListener('abort', abort);
        }
      };
      let next = await read(afterId);
      if (previous && afterId && next.window_start != null) {
        const start = next.window_start;
        const merged = new Map(next.items.map((point) => [point.id, point]));
        for (const point of previous.items) {
          if (point.payload.started_at >= start && !merged.has(point.id))
            merged.set(point.id, point);
        }
        // 늦게 커밋된 기록·삭제·권한 변경으로 개수가 어긋나면 전체 구간 재동기화
        if (merged.size === next.summary.count) next.items = Array.from(merged.values());
        else next = await read();
      }
      if (!includeTimings && previous) {
        next.summary = {
          ...next.summary,
          average_ms: previous.summary.average_ms,
          p95_ms: previous.summary.p95_ms,
        };
      }
      return {
        ...next,
        maxId: next.items.reduce((latest, item) => Math.max(latest, item.id), 0),
        timedAt: includeTimings || !previous ? now : previous.timedAt,
      };
    },
    refetchInterval: live && !zoom ? 5000 : false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: live && !zoom,
    structuralSharing: false,
    gcTime: 0,
    retry: false,
  });
  const paused = !!zoom;
  const wasPaused = useRef(paused);
  useEffect(() => {
    if (paused && !wasPaused.current) {
      void client.cancelQueries({ queryKey, exact: true });
    } else if (wasPaused.current && !paused && live) {
      void query.refetch({ cancelRefetch: false });
    }
    wasPaused.current = paused;
  }, [paused, live]);
  return {
    ...query,
    refresh: async () => {
      forceTimings.current = true;
      try {
        await query.refetch({ cancelRefetch: false });
      } finally {
        forceTimings.current = false;
      }
    },
  };
}

type PageFilters = Pick<
  Parameters<typeof DefaultService.getXlogRows>[0],
  'project' | 'instance' | 'search' | 'path' | 'errorsOnly' | 'slow' | 'sort' | 'asc'
>;

export function useXlogPage(
  filters: PageFilters,
  data: XlogChartData | undefined,
  total: number,
  page: number,
  size: number,
  zoom?: XlogZoom,
) {
  const live = data && {
    fromMs: Math.max(data.window_start ?? 1, Math.ceil(zoom?.start ?? 0)),
    toMs: zoom ? Math.floor(zoom.end) : undefined,
    maxId: data.maxId,
    total,
  };
  // 첫 페이지에서 벗어난 동안에는 차트가 갱신돼도 조회 기준을 바꾸지 않는다.
  const scope = JSON.stringify([filters, size, zoom]);
  const [frozen, freeze] = useState<{ scope: string; range: typeof live }>();
  const fixed = page > 1 && frozen?.scope === scope ? frozen.range : undefined;
  useEffect(() => {
    if (page === 1 && frozen) freeze(undefined);
    else if (page > 1 && live && !fixed) freeze({ scope, range: live });
  }, [page, frozen, fixed, live, scope]);
  const range = fixed ?? live;
  const count = range?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(count / size));
  const current = Math.min(page, pageCount);
  const args = {
    ...filters,
    fromMs: range?.fromMs,
    toMs: range?.toMs,
    maxId: range?.maxId,
    page: current - 1,
    size: size === 50 || size === 100 ? size : 20,
  } as const;
  const list = useQuery({
    queryKey: ['xlog-list', scope, args],
    queryFn: () => DefaultService.getXlogRows(args),
    enabled: !!range && count > 0,
    placeholderData: (old, previous) => (previous?.queryKey[1] === scope ? old : undefined),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    retry: false,
  });
  return {
    ...list,
    rows: count ? (list.data ?? []) : [],
    total: count,
    pageCount,
    current,
    loading: count > 0 && list.isPending,
  };
}
