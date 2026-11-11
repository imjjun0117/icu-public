// 프로젝트는 공통 헤더에서 선택하고 인스턴스·로그 선택을 같은 범위 카드에 배치
import { useSearchParams } from 'react-router-dom';
import { useProjectScope } from '../components/ProjectScope';
import InstanceScope from '../components/InstanceScope';
import LogPanel from '../components/LogPanel';

export default function LiveLogsPage() {
  const { project } = useProjectScope();
  const [params, setParams] = useSearchParams();
  const instance = params.get('instance') ?? '';
  return (
    <div className="live-logs-page">
      <LogPanel
        key={`${project}/${instance}`}
        projectId={project}
        instanceId={instance}
        scope={
          <InstanceScope
            project={project}
            instance={instance}
            allowAll={false}
            onChange={(value) => {
              const next = new URLSearchParams(params);
              next.set('project', project);
              next.set('instance', value);
              setParams(next);
            }}
          />
        }
      />
    </div>
  );
}
