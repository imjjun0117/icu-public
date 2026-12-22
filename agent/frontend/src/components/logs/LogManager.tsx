// 로그 선택과 설정은 관리 창에서 처리하고 원문 조회 상태는 유지
import type { LogSource } from '../../api';
import { Button, Dialog } from '../ui';

export default function LogManager({
  sources,
  selectedId,
  instanceName,
  onClose,
  onSelect,
  onEdit,
  onRegister,
}: {
  sources: LogSource[];
  selectedId?: number;
  instanceName: string;
  onClose: () => void;
  onSelect: (id: number) => void;
  onEdit: (source: LogSource) => void;
  onRegister: () => void;
}) {
  const empty = sources.length === 0;
  return (
    <Dialog
      open
      compact
      title="로그 관리"
      width={empty ? 480 : 820}
      rootClassName="live-log-dialog"
      className="live-log-manager"
      onCancel={onClose}
      footer={null}
    >
      <div className="live-log-manager-toolbar">
        <div>
          <strong>{instanceName}</strong>
          {empty ? <p>등록된 로그 파일이 없습니다.</p> : <span>{sources.length}개</span>}
        </div>
        <Button intent="primary" onClick={onRegister}>
          로그 파일 등록
        </Button>
      </div>
      {!empty && (
        <div className="live-log-manager-table-scroll">
          <table className="live-log-manager-table" aria-label="로그 소스 목록">
            <thead>
              <tr>
                <th scope="col">로그 이름</th>
                <th scope="col">파일 경로</th>
                <th scope="col">상태</th>
                <th scope="col">작업</th>
              </tr>
            </thead>
            <tbody>
              {sources.map((source) => (
                <tr key={source.log_id} aria-current={source.log_id === selectedId}>
                  <th scope="row">{source.name}</th>
                  <td className="live-log-path">{source.path}</td>
                  <td>
                    <span className="live-log-state" data-enabled={source.enabled}>
                      {source.enabled ? '사용' : '미사용'}
                    </span>
                  </td>
                  <td>
                    <div className="live-log-manager-actions">
                      <Button
                        aria-label={`${source.name} 선택`}
                        disabled={!source.enabled}
                        onClick={() => onSelect(source.log_id)}
                      >
                        {source.log_id === selectedId ? '선택됨' : '선택'}
                      </Button>
                      <Button aria-label={`${source.name} 설정`} onClick={() => onEdit(source)}>
                        설정
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Dialog>
  );
}
