import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { getDashboard } from '../../api';
import { DashboardFrame, DashboardScopeState } from '../../components/DashboardFrame';
import { usePermissions } from '../../components/PermissionContext';
import { useProjectScope } from '../../components/ProjectScope';
import { Empty, Failure, Stale } from '../../components/QueryState';
import { PageLoading } from '../../components/ui';
import { chartRefreshMs, parseChartPeriod } from '../../utils/chartPeriod';
import { formatCount } from '../../utils/format';
import DashboardAlerts from './DashboardAlerts';
import InstanceDashboard from './InstanceDashboard';
import './dashboard.css';

export default function DashboardPage() {
  const { project } = useProjectScope();
  const [params] = useSearchParams();
  const instance = params.get('instance') ?? '';
  const period = parseChartPeriod(params.get('period'));
  const permissions = usePermissions();
  const canRead = (id: string) =>
    permissions.isAdmin ||
    Boolean(permissions.menus?.some((menu) => menu.menuId === id && menu.canRead));
  // 조회 기간만 바꿀 때는 이전 그래프를 유지하고 다른 서버로 바꾸면 바로 비운다.
  const query = useQuery({
    queryKey: ['dashboard', period, project, instance],
    placeholderData: (previous, query) =>
      query?.queryKey[2] === project && query.queryKey[3] === instance ? previous : undefined,
    queryFn: () => getDashboard(period, project, instance),
    enabled: Boolean(project && instance),
    refetchInterval: chartRefreshMs(period),
  });
  const data = query.data;
  const selectedProject = data?.projects.find((item) => item.project_id === project);
  const selectedInstance = selectedProject?.instances.find((item) => item.instance_id === instance);
  const scope = new URLSearchParams({ project, instance });

  return (
    <DashboardFrame
      className="dashboard-page"
      title="종합 현황"
      scopeLabel="대시보드 조회 범위"
      actions={
        data &&
        data.expiring_certificate_count > 0 && (
          <Link
            className="dashboard-expiring"
            aria-label={`만료 예정 인증서 ${data.expiring_certificate_count}개 목록`}
            to={`/certificates?${scope}&expiry=soon`}
          >
            만료 예정 인증서 <b>{formatCount(data.expiring_certificate_count)}</b>
          </Link>
        )
      }
    >
      {!project || !instance ? (
        <DashboardScopeState project={project} />
      ) : query.isPending ? (
        <PageLoading label="종합 현황" />
      ) : !data ? (
        <Failure />
      ) : (
        <>
          <Stale visible={query.isError}>갱신에 실패해 마지막 데이터를 표시합니다.</Stale>
          <DashboardAlerts data={data} project={project} instance={instance} />
          {selectedProject && selectedInstance ? (
            <InstanceDashboard
              key={`${project}/${instance}`}
              project={selectedProject}
              instance={selectedInstance}
              period={period}
              canRead={canRead('projects')}
              showXlog={canRead('xlog')}
            />
          ) : (
            <Empty>선택한 인스턴스의 정보가 없습니다.</Empty>
          )}
        </>
      )}
    </DashboardFrame>
  );
}
