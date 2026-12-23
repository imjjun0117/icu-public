import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DefaultService } from '../../generated';
import type { XlogPoint } from '../../hooks/useXlog';
import { Modal } from 'antd';
import { usePermissions } from '../PermissionContext';
import XlogSettingsDialog from './XlogSettingsDialog';
import { Button, FactList } from '../ui';
import type { XlogItem } from './XlogChart';
import { formatRequestDateTime } from './xlogTime';
import './XlogRequestDialog.css';

export default function XlogRequestDialog({
  selected: point,
  project,
  instance,
  onClose,
  onBlock,
  onFilterIp,
}: {
  selected: XlogPoint | XlogItem;
  project: string;
  instance: string;
  onClose: () => void;
  onBlock?: (item: XlogItem) => void;
  onFilterIp?: (ip: string) => void;
}) {
  const { isAdmin, role, menus } = usePermissions();
  const canExclude =
    isAdmin ||
    (role === 'OPERATOR' && menus?.some((m) => m.menuId === 'xlog' && m.canRead && m.canWrite));
  const [exclude, setExclude] = useState(false);
  const [open, setOpen] = useState(true);
  const full = 'project_id' in point ? point : undefined;
  const detail = useQuery({
    queryKey: ['xlog-detail', project, instance, point.id],
    queryFn: () => DefaultService.getXlogRows({ project, instance, ids: String(point.id) }),
    enabled: !full,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const selected = full ?? detail.data?.find((row) => row.id === point.id);
  const ip = selected?.payload.client_ip;
  if (exclude && selected && canExclude)
    return (
      <XlogSettingsDialog
        project={selected.project_id}
        instance={selected.instance_id}
        requestPath={selected.payload.path}
        editable
        onClose={onClose}
      />
    );
  return (
    <Modal
      open={open}
      afterClose={onClose}
      transitionName="xl-dialog"
      maskTransitionName="xl-dialog"
      centered
      data-density="compact"
      rootClassName="xlog-request-dialog"
      width={496}
      title="요청 정보"
      onCancel={() => setOpen(false)}
      footer={
        <>
          {selected && canExclude && <Button onClick={() => setExclude(true)}>수집 제외</Button>}
          {selected && onBlock && ip && (
            <Button onClick={() => onBlock(selected)}>IP 차단 관리</Button>
          )}
          <Button onClick={() => setOpen(false)}>닫기</Button>
        </>
      }
    >
      {!selected ? (
        <p role="status">
          {detail.isPending
            ? '요청 정보를 불러오는 중입니다.'
            : detail.isError
              ? '요청 정보를 불러오지 못했습니다.'
              : '보관 중인 요청이 없습니다.'}
        </p>
      ) : (
        <>
          <div className="xlog-endpoint">
            <strong>{selected.payload.method}</strong> <span>{selected.payload.path}</span>
          </div>
          <dl className="xlog-response">
            <div>
              <dt>HTTP 결과</dt>
              <dd data-error={selected.payload.status >= 400}>{selected.payload.status}</dd>
            </div>
            <div>
              <dt>응답시간</dt>
              <dd>
                {selected.payload.duration_ms.toLocaleString('ko-KR')} <small>ms</small>
              </dd>
            </div>
          </dl>
          <FactList
            items={[
              ['프로젝트 / 인스턴스', `${selected.project_name} / ${selected.instance_name}`],
              ['시각', formatRequestDateTime(selected.payload.started_at)],
              [
                '접근 IP',
                ip && onFilterIp ? (
                  <>
                    {ip}{' '}
                    <Button intent="text" size="small" onClick={() => onFilterIp(ip)}>
                      같은 IP 보기
                    </Button>
                  </>
                ) : (
                  ip || '미수집'
                ),
              ],
            ]}
          />
        </>
      )}
    </Modal>
  );
}
