// 공통 조회 범위·로그 관리·원문 뷰어를 인스턴스별로 조합
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'antd';
import { FileTextOutlined, SettingOutlined } from '@ant-design/icons';
import { getLogs, type LogSource } from '../../api';
import { usePermissions } from '../PermissionContext';
import { Button, Field, Select } from '../ui';
import LogViewer from './LogViewer';
import LogManager from './LogManager';
import LogSettings from './LogSettings';
import './logs.css';

export { appendLogText } from './logEntries';

export default function LogPanel({
  projectId,
  instanceId,
  onInstanceChange,
}: {
  projectId: string;
  instanceId: string;
  onInstanceChange?: (instance: string) => void;
}) {
  const { canWrite, username } = usePermissions();
  const recentKey = JSON.stringify(['recent-logs', username, projectId]);
  const [recent, setRecent] = useState<{ instance: string; id: number }[]>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(recentKey) ?? '[]');
      return Array.isArray(saved)
        ? saved
            .filter((item) => typeof item?.instance === 'string' && Number.isSafeInteger(item.id))
            .slice(0, 3)
        : [];
    } catch {
      return [];
    }
  });
  const cache = useQueryClient();
  const ready = Boolean(projectId && instanceId);
  const query = useQuery({
    queryKey: ['logs', projectId, instanceId],
    queryFn: () => getLogs(projectId, instanceId),
    enabled: ready && canWrite,
    retry: false,
    refetchInterval: ready && canWrite ? 30_000 : false,
  });
  const [terminal, setTerminal] = useState(true);
  const [selected, setSelected] = useState<number>();
  const [managing, setManaging] = useState(false);
  const [editing, setEditing] = useState<LogSource | 'new'>();
  const sources = query.data ?? [];
  const recentSources = recent.flatMap((item) =>
    item.instance === instanceId ? sources.filter((s) => s.enabled && s.log_id === item.id) : [],
  );
  const source =
    selected == null
      ? (recentSources[0] ?? sources.find((log) => log.enabled))
      : sources.find((log) => log.log_id === selected && log.enabled);
  const instances = cache.getQueryData<{
    items: Array<{ instance_id: string; display_name: string }>;
  }>(['instances', projectId]);
  const instanceName =
    instances?.items.find((item) => item.instance_id === instanceId)?.display_name ?? instanceId;
  if (!canWrite) {
    return <Alert type="info" title="로그 조회는 관리자와 담당 운영자에게만 허용됩니다." />;
  }
  const edit = (source: LogSource | 'new') => {
    setManaging(false);
    setEditing(source);
  };
  return (
    <div className="live-log-panel">
      {query.isError && ready && (
        <Alert
          type="error"
          title="로그 목록을 불러오지 못했습니다."
          action={<Button onClick={() => void query.refetch()}>다시 조회</Button>}
        />
      )}
      <LogViewer
        key={JSON.stringify([
          projectId,
          instanceId,
          source?.log_id,
          source?.path,
          source?.encoding,
        ])}
        projectId={projectId}
        instanceId={instanceId}
        instanceName={instanceName}
        terminal={terminal}
        setTerminal={setTerminal}
        source={source}
        onRead={(id) => {
          const items = [
            { instance: instanceId, id },
            ...recent.filter((item) => item.instance !== instanceId || item.id !== id),
          ].slice(0, 3);
          setRecent(items);
          try {
            sessionStorage.setItem(recentKey, JSON.stringify(items));
          } catch {
            /* 저장소가 차단된 경우 화면에서만 유지 */
          }
        }}
        recent={
          ready
            ? recentSources.map((log) => (
                <Button
                  key={log.log_id}
                  aria-pressed={log === source}
                  intent={log === source ? 'soft' : 'secondary'}
                  onClick={() => setSelected(log.log_id)}
                >
                  {log.name}
                </Button>
              ))
            : onInstanceChange &&
              [...new Set(recent.map((item) => item.instance))].map((id) => (
                <Button key={id} onClick={() => onInstanceChange(id)}>
                  {instances?.items.find((item) => item.instance_id === id)?.display_name ?? id}
                </Button>
              ))
        }
      >
        {!onInstanceChange && (
          <div className="live-log-fixed-instance">
            <span>인스턴스</span>
            <strong>{instanceName}</strong>
          </div>
        )}
        <Field id="live-log-source" label="로그 파일">
          <Select
            id="live-log-source"
            aria-label="로그 파일 선택"
            prefix={<FileTextOutlined aria-hidden="true" />}
            value={source?.log_id}
            disabled={!ready || query.isPending || query.isError}
            placeholder={
              !ready
                ? '인스턴스를 먼저 선택하세요'
                : query.isError
                  ? '로그 목록을 불러오지 못했습니다'
                  : query.isPending
                    ? '불러오는 중…'
                    : '사용 중인 로그가 없습니다'
            }
            onChange={setSelected}
            options={sources.map((log) => ({
              value: log.log_id,
              label: `${log.name} · ${log.path.split(/[\\/]/).pop()}${log.enabled ? '' : ' · 미사용'}`,
              disabled: !log.enabled,
            }))}
          />
        </Field>
        <Button
          className="live-log-manage-button"
          icon={<SettingOutlined aria-hidden="true" />}
          disabled={!ready || query.isPending || (query.isError && !query.data)}
          onClick={() => setManaging(true)}
        >
          로그 관리
        </Button>
      </LogViewer>
      {managing && (
        <LogManager
          sources={sources}
          selectedId={source?.log_id}
          instanceName={instanceName}
          onClose={() => setManaging(false)}
          onSelect={(id) => {
            setSelected(id);
            setManaging(false);
          }}
          onEdit={edit}
          onRegister={() => edit('new')}
        />
      )}
      {editing && (
        <LogSettings
          projectId={projectId}
          instanceId={instanceId}
          instanceName={instanceName}
          source={editing === 'new' ? undefined : editing}
          onClose={() => {
            setEditing(undefined);
            setManaging(true);
          }}
          onSaved={() => {
            setEditing(undefined);
            setManaging(true);
            void cache.invalidateQueries({ queryKey: ['logs', projectId, instanceId] });
          }}
        />
      )}
    </div>
  );
}

// 저장된 로그 화면에서도 같은 등록 폼과 검증 사용
export function LogRegistrationButton({
  projectId,
  instanceId,
}: {
  projectId: string;
  instanceId: string;
}) {
  const { canWrite } = usePermissions();
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  if (!canWrite) {
    return null;
  }
  return (
    <>
      <Button intent="primary" onClick={() => setOpen(true)}>
        로그 파일 등록
      </Button>
      {open && (
        <LogSettings
          projectId={projectId}
          instanceId={instanceId}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            void client.invalidateQueries({ queryKey: ['logs', projectId, instanceId] });
          }}
        />
      )}
    </>
  );
}
