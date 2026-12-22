import { Button, Checkbox, Form, Input, Select } from '../../components/ui';
import { SearchOutlined } from '@ant-design/icons';
import './xlog.css';
import XlogWorkspace from './XlogWorkspace';
// 프로젝트·인스턴스·기간별 저장 요청 기록 조회
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useProjectScope } from '../../components/ProjectScope';
import XlogOverview from '../../components/xlog/XlogOverview';
import XlogIpBlocks from '../../components/xlog/XlogIpBlocks';
import { usePermissions } from '../../components/PermissionContext';

export default function XlogPage({
  projectId,
  instanceId,
}: {
  projectId?: string;
  instanceId?: string;
}) {
  const { project } = useProjectScope();
  return instanceId ? (
    <InstanceXlog project={projectId ?? project} instance={instanceId} />
  ) : (
    <XlogWorkspace project={projectId ?? project} />
  );
}

function InstanceXlog({ project, instance }: { project: string; instance: string }) {
  const [params, setParams] = useSearchParams();
  const { isAdmin } = usePermissions();
  const [blockScope, setBlockScope] = useState('');
  const scope = JSON.stringify([project, instance]);
  const blockAction = isAdmin && (
    <Button intent="soft" onClick={() => setBlockScope(scope)}>
      IP 차단 관리
    </Button>
  );
  const requestedMinutes = Number(params.get('minutes') ?? 60);
  const minutes = [5, 15, 60, 360, 1440].includes(requestedMinutes) ? requestedMinutes : 60;
  const setMinutes = (value: number) => {
    params.delete('page');
    params.set('minutes', String(value));
    setParams(params);
  };
  const [path, setPath] = useState(params.get('path') ?? '');
  const [searchPath, setSearchPath] = useState(params.get('path') ?? '');
  useEffect(() => {
    setPath(params.get('path') ?? '');
  }, [params.get('path')]);
  const errorsOnly = params.get('errorsOnly') === 'true';
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchPath(path);
      if (path !== (params.get('path') ?? '')) {
        const next = new URLSearchParams(params);
        if (path) {
          next.set('path', path);
        } else {
          next.delete('path');
        }
        next.delete('page');
        setParams(next, { replace: true });
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [path, params, setParams]);
  const filters = (
    <Form layout="vertical" aria-label="XLog 필터" className="xlog-inline-filters">
      <div className="query-filters">
        <Form.Item label="조회 기간" htmlFor="xlog-period">
          <Select
            id="xlog-period"
            aria-label="XLog 조회 기간"
            value={minutes}
            onChange={setMinutes}
            style={{ minWidth: 130 }}
            options={(
              [
                [5, '5분'],
                [15, '15분'],
                [60, '1시간'],
                [360, '6시간'],
                [1440, '24시간'],
              ] as [number, string][]
            ).map(([value, label]) => ({ value, label }))}
          />
        </Form.Item>
        <Form.Item label="요청 경로" htmlFor="xlog-path">
          <Input
            id="xlog-path"
            aria-label="요청 경로 검색"
            placeholder="요청 경로 검색"
            value={path}
            maxLength={200}
            suffix={<SearchOutlined aria-hidden="true" />}
            onChange={(event) => {
              setPath(event.target.value);
            }}
          />
        </Form.Item>
        {blockAction && <Form.Item label="인스턴스 제어">{blockAction}</Form.Item>}
        <Form.Item label="HTTP 결과">
          <Checkbox
            checked={errorsOnly}
            onChange={(event) => {
              const next = new URLSearchParams(params);
              next.delete('page');
              if (event.target.checked) {
                next.set('errorsOnly', 'true');
              } else {
                next.delete('errorsOnly');
              }
              setParams(next);
            }}
          >
            HTTP 오류만
          </Checkbox>
        </Form.Item>
      </div>
    </Form>
  );
  return (
    <div className="xlog-page xlog-page--embedded">
      {filters}
      {isAdmin && blockScope === scope && (
        <XlogIpBlocks
          key={scope}
          target={{ projectId: project, instanceId: project ? instance : '' }}
          onClose={() => setBlockScope('')}
        />
      )}
      <XlogOverview
        key={`${project}/${instance}/${minutes}/${searchPath}/${errorsOnly}`}
        project={project}
        instance={instance}
        minutes={minutes}
        path={searchPath}
        errorsOnly={errorsOnly}
        detailed
      />
    </div>
  );
}
