import { PageTitle } from '../../components/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { LogRegistrationButton } from '../../components/logs/LogPanel';
import { getInstances, getProjects } from '../../api';

export default function InstanceHeading({
  projectId,
  instanceId,
}: {
  projectId: string;
  instanceId: string;
}) {
  const [params] = useSearchParams();
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: getProjects,
    enabled: Boolean(projectId),
    staleTime: 15_000,
  });
  const instances = useQuery({
    queryKey: ['instances', projectId],
    queryFn: () => getInstances(projectId),
    enabled: Boolean(projectId),
    staleTime: 15_000,
  });
  const projectName =
    projects.data?.items.find((item) => item.project_id === projectId)?.display_name ?? projectId;
  const instanceName =
    instances.data?.items.find((item) => item.instance_id === instanceId)?.display_name ??
    instanceId;
  return (
    <PageTitle
      as="div"
      className="monitor-page-heading"
      breadcrumb={`자원 / ${projectName} / ${instanceId}`}
      title={instanceName}
      description="CPU·메모리·디스크 사용률과 JVM 실행 정보를 조사합니다."
    >
      <Link className="monitor-page-shortcut" to="/instances">
        서버 수집 현황 →
      </Link>
      {params.get('tab') === 'log-history' && (
        <div className="monitor-page-register">
          <LogRegistrationButton projectId={projectId} instanceId={instanceId} />
        </div>
      )}
    </PageTitle>
  );
}
