import type { ReactNode } from 'react';
import { Button } from './ui';
// 목록·상세·설정에서 동일한 수동 연결 제어 제공
import { Alert, Card, Tag, Typography, Modal } from 'antd';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { DefaultService } from '../generated';
import { usePermissions } from './PermissionContext';
import { Loading } from './QueryState';

export default function TransportPanel({
  projectId,
  instanceId,
  compact = false,
  showSettingsLink = !compact,
  isDisabled = false,
  embedded = false,
  children,
}: {
  projectId: string;
  instanceId: string;
  compact?: boolean;
  showSettingsLink?: boolean;
  isDisabled?: boolean;
  embedded?: boolean;
  children?: ReactNode;
}) {
  const client = useQueryClient();
  const [modal, contextHolder] = Modal.useModal();
  const { canWrite } = usePermissions();
  const args = { projectId, instanceId };
  const changing = useIsMutating({ mutationKey: ['connection-change', projectId, instanceId] });
  const state = useQuery({
    queryKey: ['connection', projectId, instanceId],
    queryFn: () => DefaultService.getConnection(args),
    refetchInterval: 5000,
    retry: false,
  });
  const change = useMutation({
    mutationKey: ['connection-change', projectId, instanceId],
    mutationFn: async (action: 'start' | 'stop') => {
      if (action === 'start') {
        return DefaultService.startConnection(args);
      }
      if (action === 'stop') {
        return DefaultService.stopConnection(args);
      }
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ['audit'] });
      void client.invalidateQueries({ queryKey: ['connection', projectId] });
      void client.invalidateQueries({ queryKey: ['instances', projectId] });
    },
  });
  if (!state.data) {
    const feedback = state.isError ? (
      <Alert type="error" title="연결 상태를 불러오지 못했습니다." />
    ) : (
      <Loading />
    );
    return children ? (
      <div className="transport-panel-heading">
        {feedback}
        {children}
      </div>
    ) : (
      feedback
    );
  }
  const labels: Record<string, string> = {
    IDLE: '연결 대기',
    CONNECTING: '연결 시도 중',
    CONNECTED: '연결됨',
    CLOSED: '연결 종료',
    FAILED: '연결 실패',
  };
  const reasons: Record<string, string> = {
    CONNECTION_LIMIT: '동시 웹소켓 연결 한도(64개)에 도달했습니다. 기존 연결을 확인해 주세요.',
    COLLECTOR_START_FAILED:
      '최초 연결 요청에 실패했습니다. Collector 설정과 접속 상태를 확인해 주세요.',
    AUTH_ERROR: 'Collector 인증 토큰이 일치하지 않습니다.',
    AGENT_TIMEOUT: 'Collector 시작 API의 응답 제한 시간을 초과했습니다.',
    CONNECTION_ERROR: 'Collector 시작 API에 접속하지 못했습니다.',
    TLS_ERROR: 'Collector HTTPS 인증서 검증에 실패했습니다.',
    DNS_ERROR: 'Collector 주소를 찾지 못했습니다.',
    AGENT_HTTP_ERROR: 'Collector 시작 API에서 오류 응답을 받았습니다.',
    ADDRESS_NOT_ALLOWED: 'Collector 주소가 중앙 접속 허용 목록에 없습니다.',
    NO_CONNECTION_RECEIVED:
      '시작 요청 후 연결이 도착하지 않았습니다. 대상의 Agent URL·인증서·아웃바운드·프록시를 확인해 주세요.',
    CONNECTION_CLOSED:
      '수집 연결이 끊겼습니다. 서버가 30분마다 다시 시도하며, 연결 시작으로 즉시 재개할 수 있습니다.',
  };
  function stop() {
    if (!embedded) return change.mutate('stop');
    modal.confirm({
      title: '수집 연결을 종료할까요?',
      content: projectId + ' / ' + instanceId,
      okText: '연결 종료',
      cancelText: '취소',
      okButtonProps: { danger: true },
      onOk: () => change.mutate('stop'),
    });
  }
  const inline = embedded && state.data.state === 'CONNECTED';
  const connectedText = '웹소켓으로 수집 중입니다.';
  const connected = ['CONNECTED', 'CONNECTING'].includes(state.data.state);
  return (
    <Card
      role="region"
      aria-label="Collector 연결 상태"
      size={compact ? 'small' : 'medium'}
      variant={embedded ? 'borderless' : 'outlined'}
      styles={
        embedded
          ? { body: { padding: 0 }, root: { background: 'transparent', boxShadow: 'none' } }
          : undefined
      }
      className={`transport-panel${compact ? ' transport-panel-compact' : ''}${embedded ? ' transport-panel-embedded' : ''}`}
      title={compact ? undefined : '수집 연결'}
    >
      <div className="transport-panel-heading">
        <span role="status">
          {embedded ? (
            <span className="transport-state" data-state={state.data.state}>
              {labels[state.data.state] ?? state.data.state}
            </span>
          ) : (
            <Tag
              color={
                state.data.state === 'CONNECTED'
                  ? 'success'
                  : state.data.state === 'CONNECTING'
                    ? 'processing'
                    : state.data.state === 'FAILED'
                      ? 'error'
                      : 'default'
              }
            >
              {labels[state.data.state] ?? state.data.state}
            </Tag>
          )}
          {inline && <span>{connectedText}</span>}
        </span>
        {children}
        {canWrite && (
          <Button
            type={connected ? 'default' : 'primary'}
            loading={change.isPending}
            disabled={isDisabled || changing > 0}
            onClick={() => (connected ? stop() : change.mutate('start'))}
          >
            {connected ? '연결 종료' : '연결 시작'}
          </Button>
        )}
        {canWrite && state.data.connection_enabled && !connected && (
          <Button disabled={isDisabled || changing > 0} onClick={stop}>
            연결 종료
          </Button>
        )}
        {showSettingsLink && (
          <Link to={'/settings/instances?' + new URLSearchParams({ project: projectId })}>
            인스턴스 설정 →
          </Link>
        )}
      </div>
      {!inline && (
        <Typography.Paragraph type="secondary">
          {state.data.state === 'CONNECTED'
            ? connectedText
            : state.data.state === 'CONNECTING'
              ? 'Collector의 연결을 기다리고 있습니다.'
              : state.data.reason === 'MANUAL_STOP'
                ? '직접 종료한 연결입니다. 연결 시작을 누르면 수집을 재개합니다.'
                : '연결 시작을 누르면 Collector에 연결을 요청하고 실시간 수집을 시작합니다.'}
        </Typography.Paragraph>
      )}
      {(state.data.dropped ?? 0) > 0 && (
        <Alert
          type="warning"
          showIcon
          message={`전송 대기열 초과로 제외된 요청: ${state.data.dropped}건`}
        />
      )}
      {state.data.reason && reasons[state.data.reason] && (
        <Alert type="warning" showIcon message={reasons[state.data.reason]} />
      )}
      {change.isError && (
        <Alert
          type="error"
          showIcon
          message="연결 요청에 실패했습니다. Collector 설정과 접속 가능 여부를 확인하세요."
        />
      )}
      {embedded && contextHolder}
    </Card>
  );
}
