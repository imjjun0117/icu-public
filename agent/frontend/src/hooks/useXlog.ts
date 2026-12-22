import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DefaultService, type XlogPage } from '../generated';

export function useXlog(
  project: string,
  instance: string,
  minutes: number,
  path = '',
  errorsOnly = false,
  enabled = true,
) {
  const client = useQueryClient();
  const beforeId = 0;
  return useQuery({
    enabled,
    queryKey: ['xlog', project, instance, minutes, path, errorsOnly, beforeId],
    queryFn: async ({ queryKey }) => {
      const previous = client.getQueryData<XlogPage>(queryKey);
      const afterId =
        previous?.window_start == null
          ? 0
          : previous.items.reduce((latest, item) => Math.max(latest, item.id), 0);
      const filters = { project, instance, minutes, path, errorsOnly, beforeId };
      const next = await DefaultService.getXlog({ ...filters, afterId });
      if (!previous || !afterId || next.window_start == null) return next;
      const merged = new Map(previous.items.map((item) => [item.id, item]));
      next.items.forEach((item) => merged.set(item.id, item));
      const items = [...merged.values()]
        .filter((item) => item.payload.started_at >= next.window_start!)
        .sort((a, b) => b.id - a.id);
      // 늦게 커밋된 기록·삭제·권한 변경으로 개수가 어긋나면 전체 구간 재동기화
      if (items.length !== next.summary.count) return DefaultService.getXlog(filters);
      return { ...next, items };
    },
    refetchInterval: 5000,
    retry: false,
  });
}
