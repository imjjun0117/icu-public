import { useQuery } from '@tanstack/react-query';
import { getDbPools, getResources } from '../api';
import { chartRefreshMs, type ChartPeriod } from '../utils/chartPeriod';

export function useDashboardResources({
  project,
  instance,
  period,
  enabled,
  includePools = true,
}: {
  project: string;
  instance: string;
  period: ChartPeriod;
  enabled: boolean;
  includePools?: boolean;
}) {
  const refetchInterval = chartRefreshMs(period);
  const resources = useQuery({
    queryKey: ['resources', project, instance, period],
    queryFn: () => getResources(project, instance, period),
    enabled,
    refetchInterval,
    retry: false,
  });
  const pools = useQuery({
    queryKey: ['pools', project, instance, period],
    queryFn: () => getDbPools(project, instance, period),
    enabled: enabled && includePools,
    refetchInterval,
    retry: false,
  });
  return { resources, pools };
}
