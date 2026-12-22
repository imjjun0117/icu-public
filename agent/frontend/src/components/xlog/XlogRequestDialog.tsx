import { useState } from 'react';
import { Modal } from 'antd';
import { Button, FactList } from '../ui';
import type { XlogItem } from './XlogChart';
import { formatRequestDateTime } from './xlogTime';
import './XlogRequestDialog.css';

export default function XlogRequestDialog({
  selected,
  onClose,
  onBlock,
  onFilterIp,
}: {
  selected: XlogItem;
  onClose: () => void;
  onBlock?: (item: XlogItem) => void;
  onFilterIp?: (ip: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const ip = selected.payload.client_ip;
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
          {onBlock && ip && <Button onClick={() => onBlock(selected)}>IP 차단 관리</Button>}
          <Button onClick={() => setOpen(false)}>닫기</Button>
        </>
      }
    >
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
    </Modal>
  );
}
