import { useQueryClient } from '@tanstack/react-query';
import { Button, PanelLoading } from './ui';
import { HistoryOutlined } from '@ant-design/icons';
// 조회 중·실패·빈 결과 상태 표시
import { Alert, Empty as AntEmpty } from 'antd';
import type { ReactNode } from 'react';

export function Loading() {
  return (
    <div className="monitor-query-state" style={{ display: 'grid' }}>
      <PanelLoading label="데이터" />
    </div>
  );
}

export function Failure({
  message = '데이터를 불러오지 못했습니다.',
  retryable = true,
}: {
  message?: string;
  retryable?: boolean;
}) {
  const client = useQueryClient();
  // 페이지와 작성 중인 폼을 유지하면서 현재 화면의 실패한 조회만 다시 요청한다.
  const retry = () =>
    client.refetchQueries({
      type: 'active',
      predicate: (query) => query.state.status === 'error',
    });
  return (
    <Alert
      className="monitor-query-state monitor-query-error"
      type="error"
      showIcon
      message={message}
      description={retryable && '네트워크 연결과 서버 상태를 확인한 뒤 다시 시도해 주세요.'}
      action={
        retryable && (
          <Button type="primary" onClick={retry}>
            다시 시도
          </Button>
        )
      }
    />
  );
}

export function Empty({ children = '표시할 데이터가 없습니다.' }: { children?: ReactNode }) {
  return (
    <div className="monitor-query-state monitor-query-empty">
      <AntEmpty
        description={
          <>
            <strong>데이터 없음</strong>
            <div>{children}</div>
          </>
        }
      />
    </div>
  );
}

export function Stale({
  visible,
  children = '마지막 정상 데이터를 표시합니다.',
}: {
  visible?: boolean;
  children?: ReactNode;
}) {
  return visible ? (
    <span className="monitor-stale" role="alert" title="최근 수집 시각을 확인해 주세요.">
      <HistoryOutlined aria-hidden />
      {children}
    </span>
  ) : null;
}

export function RefreshFailure({
  visible,
  updatedAt,
  retry,
}: {
  visible: boolean;
  updatedAt: number;
  retry: () => void;
}) {
  return visible ? (
    <Alert
      type="warning"
      showIcon
      message="갱신에 실패해 이전 데이터를 표시합니다."
      description={
        updatedAt > 0 ? `마지막 갱신: ${new Date(updatedAt).toLocaleString('ko-KR')}` : undefined
      }
      action={
        <Button type="link" onClick={retry}>
          다시 시도
        </Button>
      }
    />
  ) : null;
}
