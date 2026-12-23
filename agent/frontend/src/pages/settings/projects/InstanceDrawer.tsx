import { CollectorFields } from './CollectorFields';
import { Button, Dialog, Input } from '../../../components/ui';
import { Alert, Drawer, Space } from 'antd';
import { useState } from 'react';
import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import type { Instance, InstanceUpdate } from '../../../generated';
import { deleteInstancePermanently, testInstance, updateInstance } from '../../../api';
import {
  BooleanSelect,
  LabeledField,
  MutationError,
  NumberInput,
  SecretInput,
  ValidationAlert,
} from '../forms';
import { useInvalidateMutation } from '../useInvalidateMutation';
import { MAX_POLL_INTERVAL_SECONDS, validateInstance } from '../validation';
import TransportPanel from '../../../components/TransportPanel';
import { usePermissions } from '../../../components/PermissionContext';

function currentDraft(instance: Instance): InstanceUpdate {
  return {
    instanceId: instance.instance_id,
    displayName: instance.display_name,
    environment: instance.environment,
    agentBaseUrl: instance.agent_base_url ?? '',
    token: '',
    collectorRuntime: instance.collector_runtime,
    dbCheckEnabled: instance.db_check_enabled,
    dbCheckMinutes: instance.db_check_minutes,
    dbTimeoutSeconds: instance.db_timeout_seconds,
    apiChecksEnabled: instance.api_checks_enabled ?? false,
    pollIntervalSeconds: instance.poll_interval_seconds ?? 5,
    enabled: instance.enabled ?? true,
  };
}

export function InstanceDrawer({
  projectId,
  instance,
  onClose,
}: {
  projectId: string;
  instance: Instance;
  onClose: () => void;
}) {
  const download =
    '/api/v1/projects/' +
    encodeURIComponent(projectId) +
    '/instances/' +
    encodeURIComponent(instance.instance_id) +
    '/collector-package';
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { isAdmin, canWrite } = usePermissions();
  const client = useQueryClient();
  const [draft, setDraft] = useState<InstanceUpdate>(() => currentDraft(instance));
  const [validation, setValidation] = useState<string>();
  // 연결 제어와 설정 저장이 겹치지 않도록 TransportPanel과 같은 작업 키를 사용한다.
  const connectionChanging =
    useIsMutating({
      mutationKey: ['connection-change', projectId, instance.instance_id],
    }) > 0;
  const collectionChanged = JSON.stringify(draft) !== JSON.stringify(currentDraft(instance));
  const save = useMutation({
    mutationKey: ['connection-change', projectId, instance.instance_id],
    mutationFn: async () => {
      await updateInstance(projectId, instance.instance_id, {
        ...draft,
        token: draft.token || null,
      });
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['instances', projectId] }),
        client.invalidateQueries({ queryKey: ['connection', projectId] }),
        client.invalidateQueries({ queryKey: ['audit'] }),
      ]);
      setDraft((current) => ({ ...current, token: '' }));
      onClose();
    },
  });

  const connectionTest = useMutation({
    mutationFn: () => testInstance(projectId, instance.instance_id),
  });
  const connectionError = connectionErrorMessage(connectionTest.data, connectionTest.error);

  const permanentDelete = useInvalidateMutation(
    () => deleteInstancePermanently(projectId, instance.instance_id),
    ['instances', projectId],
    () => {
      void client.invalidateQueries({ queryKey: ['projects'] });
      void client.invalidateQueries({ queryKey: ['audit'] });
      onClose();
    },
  );

  function saveCurrent() {
    const error = validateInstance(draft, false);
    setValidation(error);
    if (!error) {
      save.mutate();
    }
  }

  const busy = connectionChanging || connectionTest.isPending || permanentDelete.isPending;
  return (
    <Drawer
      title="인스턴스 수정"
      open
      size="min(600px, 100vw)"
      rootClassName="project-drawer"
      mask={{ closable: !busy && !collectionChanged }}
      keyboard={!busy}
      closable={!busy}
      onClose={onClose}
      footer={
        <div className="project-actions" data-density="compact">
          {isAdmin && (
            <Button
              danger
              aria-label={'인스턴스 ' + instance.instance_id + ' 삭제'}
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              삭제
            </Button>
          )}
          <Button disabled={busy} onClick={onClose}>
            취소
          </Button>
          <Button
            type="primary"
            disabled={busy || !canWrite}
            loading={save.isPending}
            aria-label={'인스턴스 ' + instance.instance_id + ' 저장'}
            onClick={saveCurrent}
          >
            저장
          </Button>
        </div>
      }
    >
      <div data-density="compact" className="project-drawer-body">
        {instance.enabled && (
          <section className="project-connection">
            <strong>{instance.display_name} · 수집 연결</strong>
            <TransportPanel
              projectId={projectId}
              instanceId={instance.instance_id}
              compact
              embedded
              isDisabled={busy || collectionChanged}
            >
              <Button
                loading={connectionTest.isPending}
                disabled={!canWrite || busy || collectionChanged}
                onClick={() => connectionTest.mutate()}
              >
                접속 진단
              </Button>
            </TransportPanel>
            {collectionChanged && <small>변경 내용을 저장한 뒤 연결을 제어할 수 있습니다.</small>}
            {!connectionTest.isPending &&
              (connectionTest.data || connectionTest.error) &&
              (connectionError ? (
                <Alert type="error" showIcon title="접속 진단 실패" description={connectionError} />
              ) : (
                <Alert type="success" showIcon title="Collector가 정상 응답했습니다." />
              ))}
          </section>
        )}
        <div className="project-fields">
          <LabeledField
            className="instance-edit-id"
            id={`instance-${instance.instance_id}-id`}
            label="인스턴스 ID"
            help="수정할 수 없는 고유 ID입니다."
          >
            <Input
              id={`instance-${instance.instance_id}-id`}
              aria-label="인스턴스 ID"
              value={instance.instance_id}
              readOnly
            />
          </LabeledField>
          <LabeledField
            className="instance-edit-name"
            id={`instance-${instance.instance_id}-display-name`}
            label="표시명"
          >
            <Input
              id={`instance-${instance.instance_id}-display-name`}
              aria-label={`인스턴스 ${instance.instance_id} 표시명`}
              placeholder="앞뒤 공백 없이 1~120자"
              value={draft.displayName}
              onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
            />
          </LabeledField>
          <LabeledField
            className="instance-edit-environment"
            id={`instance-${instance.instance_id}-environment`}
            label="환경"
          >
            <Input
              id={`instance-${instance.instance_id}-environment`}
              aria-label={`인스턴스 ${instance.instance_id} 환경`}
              placeholder="예: production (최대 40자)"
              value={draft.environment ?? ''}
              onChange={(event) => setDraft({ ...draft, environment: event.target.value })}
            />
          </LabeledField>
          <div className="instance-edit-poll">
            <NumberInput
              id={`instance-${instance.instance_id}-poll-interval`}
              label="수집 간격(초)"
              ariaLabel={`인스턴스 ${instance.instance_id} 폴링 간격`}
              placeholder="5초 이상"
              help="5초 이상"
              min={5}
              max={MAX_POLL_INTERVAL_SECONDS}
              value={draft.pollIntervalSeconds}
              onChange={(pollIntervalSeconds) => setDraft({ ...draft, pollIntervalSeconds })}
            />
          </div>
          <LabeledField
            className="instance-edit-url"
            id={`instance-${instance.instance_id}-agent-url`}
            label="Collector 접속 주소"
          >
            <Input
              id={`instance-${instance.instance_id}-agent-url`}
              aria-label={`인스턴스 ${instance.instance_id} Base URL`}
              placeholder="예: https://agent.example.com (최대 500자)"
              value={draft.agentBaseUrl}
              onChange={(event) => setDraft({ ...draft, agentBaseUrl: event.target.value })}
            />
          </LabeledField>
          <div className="instance-edit-token">
            <SecretInput
              id={`instance-${instance.instance_id}-token`}
              value={draft.token ?? ''}
              onChange={(token) => setDraft({ ...draft, token })}
              label="새 토큰"
              placeholder="비워 두면 기존 토큰 유지 (32 UTF-8 bytes 이상)"
              required={false}
              help="기존 토큰은 표시하지 않습니다. 변경 시 32 UTF-8 bytes 이상 입력하세요."
            />
          </div>
          <div className="instance-edit-api">
            <BooleanSelect
              id={`instance-${instance.instance_id}-api-checks`}
              label="API 자동 점검"
              ariaLabel={`인스턴스 ${instance.instance_id} API 자동 점검`}
              value={draft.apiChecksEnabled}
              falseLabel="사용 안 함"
              trueLabel="사용"
              falseFirst
              help="개별 주기는 점검 현황에서 설정합니다."
              onChange={(apiChecksEnabled) => setDraft({ ...draft, apiChecksEnabled })}
            />
          </div>
          <div className="instance-edit-enabled">
            <BooleanSelect
              id={`instance-${instance.instance_id}-enabled`}
              label="인스턴스 사용 여부"
              ariaLabel={`인스턴스 ${instance.instance_id} 사용 여부`}
              value={draft.enabled}
              trueLabel="사용"
              falseLabel="중지"
              help="중지 시 연결은 종료되고 수집 기록은 유지됩니다."
              onChange={(enabled) => setDraft({ ...draft, enabled })}
            />
          </div>
          <CollectorFields
            value={draft}
            version={instance.collector_version}
            onChange={(patch) => setDraft({ ...draft, ...patch })}
          />
        </div>
        <div className="collector-downloads">
          <strong>Collector</strong>
          <Button href={download} download disabled={busy || collectionChanged}>
            신규 설치
          </Button>
          <Button href={download + '?update=true'} download disabled={busy || collectionChanged}>
            업데이트
          </Button>
        </div>
        <ValidationAlert message={validation} />
        <MutationError failed={save.isError} error={save.error} />
      </div>
      <Dialog
        className="settings-delete-dialog instance-delete-dialog"
        width={530}
        busy={permanentDelete.isPending}
        title={`인스턴스 ${instance.instance_id} 영구 삭제`}
        open={confirmDelete}
        destroyOnHidden
        transitionName=""
        maskTransitionName=""
        mask={{ closable: false }}
        closable={false}
        keyboard={!permanentDelete.isPending}
        onCancel={() => {
          if (!permanentDelete.isPending) {
            setConfirmDelete(false);
          }
        }}
        footer={
          <Space>
            <Button disabled={permanentDelete.isPending} onClick={() => setConfirmDelete(false)}>
              취소
            </Button>
            {isAdmin && (
              <Button
                danger
                type="primary"
                aria-label={`인스턴스 ${instance.instance_id} 영구 삭제 확인`}
                loading={permanentDelete.isPending}
                disabled={permanentDelete.isPending}
                onClick={() => permanentDelete.mutate(undefined)}
              >
                영구 삭제
              </Button>
            )}
          </Space>
        }
      >
        <div className="settings-delete-content">
          <strong>이 작업은 되돌릴 수 없습니다.</strong>
          <p className="settings-delete-target">
            대상: {projectId} / {instance.instance_id}
          </p>
          <p>이 인스턴스의 모든 기록과 설정이 삭제되며 복구할 수 없습니다.</p>
          <div className="settings-delete-warning">
            <p>삭제 전에 연결을 종료하고 관련 대상을 확인하세요.</p>
            <p>사용 중인 관련 데이터가 있으면 삭제가 거부될 수 있습니다.</p>
          </div>
        </div>
        <MutationError failed={permanentDelete.isError} error={permanentDelete.error} />
      </Dialog>
    </Drawer>
  );
}
const CONNECTION_MESSAGES: Record<string, string> = {
  ALLOWLIST_CONFIG_ERROR:
    '접속 허용 목록 파일을 읽을 수 없습니다. 파일 위치와 JSON 형식을 확인하세요.',
  ADDRESS_NOT_ALLOWED:
    '보안 정책상 허용되지 않은 주소입니다. 허용 도메인 또는 CIDR과 Collector URL을 확인하세요.',
  AUTH_ERROR: '인증에 실패했습니다. Collector 토큰을 다시 확인하세요.',
  REDIRECT_REJECTED: 'Collector가 리디렉션을 반환했습니다. 최종 HTTPS URL을 직접 입력하세요.',
  AGENT_TIMEOUT: 'Collector 응답 시간이 초과되었습니다. 네트워크와 Collector 상태를 확인하세요.',
  AGENT_HTTP_ERROR:
    'Collector가 올바른 HTTP 응답을 반환하지 않았습니다. Collector 로그를 확인하세요.',
  IDENTITY_MISMATCH:
    'Collector 식별자가 등록 정보와 다릅니다. 프로젝트와 인스턴스 설정을 확인하세요.',
  TLS_ERROR: 'TLS 연결에 실패했습니다. 인증서와 호스트 이름을 확인하세요.',
  DNS_ERROR: 'Collector 호스트를 찾을 수 없습니다. DNS와 URL을 확인하세요.',
  CONNECTION_ERROR: 'Collector에 연결할 수 없습니다. 주소, 포트, 방화벽을 확인하세요.',
};

function connectionErrorMessage(data: unknown, error: unknown) {
  const resultCode = (data as { code?: string } | undefined)?.code;
  const responseCode = (error as { body?: { code?: string } } | undefined)?.body?.code;
  const code = resultCode ?? responseCode;
  if (code) {
    return CONNECTION_MESSAGES[code] ?? CONNECTION_MESSAGES.CONNECTION_ERROR;
  }
  return error ? CONNECTION_MESSAGES.CONNECTION_ERROR : undefined;
}
