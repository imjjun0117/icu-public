// 로그 선택과 설정은 관리 창에서 처리하고 원문 조회 상태는 유지
import type { LogSource } from '../../api';
import { Button, Dialog, Toolbar } from '../ui';

export default function LogManager({
  sources,
  instanceName,
  onClose,
  onSelect,
  onEdit,
  onRegister,
}: {
  sources: LogSource[];
  instanceName: string;
  onClose: () => void;
  onSelect: (id: number) => void;
  onEdit: (source: LogSource) => void;
  onRegister: () => void;
}) {
  return (
    <Dialog
      open
      title="로그 관리"
      closeIcon="닫기"
      width={960}
      className="live-log-manager"
      onCancel={onClose}
      footer={<Button onClick={onClose}>닫기</Button>}
    >
      <Toolbar className="live-log-manager-toolbar">
        <strong>{instanceName}</strong>
        <Button intent="primary" onClick={onRegister}>
          로그 파일 등록
        </Button>
      </Toolbar>
      <div className="live-log-manager-table-scroll">
        <table className="live-log-manager-table" aria-label="로그 소스 목록">
          <colgroup>
            <col />
            <col />
            <col />
            <col />
          </colgroup>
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
              <tr key={source.log_id}>
                <td>{source.name}</td>
                <td>{source.path}</td>
                <td
                  className={
                    source.enabled ? 'live-log-source-enabled' : 'live-log-source-disabled'
                  }
                >
                  {source.enabled ? '사용' : '미사용'}
                </td>
                <td>
                  <div className="live-log-manager-actions">
                    <Button
                      intent="soft"
                      aria-label={`${source.name} 선택`}
                      disabled={!source.enabled}
                      onClick={() => onSelect(source.log_id)}
                    >
                      선택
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
        {!sources.length && <p className="live-log-manager-empty">등록된 로그 파일이 없습니다.</p>}
      </div>
      <p className="live-log-manager-note">미사용 로그는 조회할 수 없습니다.</p>
    </Dialog>
  );
}
