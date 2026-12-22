// 공통 헤더의 조회 대상이 바뀌면 기존 로그와 수신 위치를 함께 초기화
import { useSearchParams } from 'react-router-dom';
import { useProjectScope } from '../../components/ProjectScope';
import LogPanel from '../../components/logs/LogPanel';
import { DashboardFrame } from '../../components/DashboardFrame';

export default function LiveLogsPage() {
  const { project } = useProjectScope();
  const [params, setParams] = useSearchParams();
  const instance = params.get('instance') ?? '';
  const changeInstance = (value: string) => {
    const next = new URLSearchParams(params);
    next.set('project', project);
    next.set('instance', value);
    setParams(next);
  };
  return (
    <DashboardFrame className="live-logs-page" title="실시간 로그" scopeLabel="로그 조회 대상">
      <LogPanel
        key={`${project}/${instance}`}
        projectId={project}
        instanceId={instance}
        onInstanceChange={changeInstance}
      />
    </DashboardFrame>
  );
}
