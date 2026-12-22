// 로그인 세션의 실제 응답으로 중앙 관제 서버 연결 상태 표시
import { useQuery } from '@tanstack/react-query';
import { theme } from 'antd';
import { getSession } from '../api';

export default function WorkspaceConnection({ collapsed }: { collapsed: boolean }) {
  const { token } = theme.useToken();
  const session = useQuery({
    queryKey: ['session'],
    queryFn: getSession,
    staleTime: 5 * 60_000,
    refetchInterval: 30_000,
    retry: false,
  });
  if (session.data && !session.isError) {
    return null;
  }
  const label = session.isPending ? '연결 확인 중' : '관제 연결 끊김';
  const color = session.isPending ? token.colorTextTertiary : token.colorError;
  return (
    <div className="monitor-sidebar-connection" style={{ borderColor: token.colorBorderSecondary }}>
      <div className="monitor-connection-state" role="status" title={label} style={{ color }}>
        <span className="monitor-connection-dot" aria-hidden="true" />
        {!collapsed && <span>{label}</span>}
      </div>
    </div>
  );
}
