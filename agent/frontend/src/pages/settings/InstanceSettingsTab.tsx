import { Button, Dialog, Form, Input, Select } from '../../components/ui';
// 인스턴스 연결 정보와 수집 주기 관리 화면
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { Alert, Card, Flex, Grid, Modal, Space, Tag } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import type { Instance, InstanceUpdate, InstanceWrite } from '../../generated';
import {
  createInstance,
  deleteInstancePermanently,
  getInstances,
  getProjects,
  testInstance,
  updateInstance,
} from '../../api';
import {
  BooleanSelect,
  LabeledField,
  MutationError,
  NumberInput,
  QueryContent,
  SecretInput,
  SettingsDialog,
} from './forms';
import { useInvalidateMutation } from './useInvalidateMutation';
import {
  MAX_POLL_INTERVAL_SECONDS,
  emptyInstance,
  identifier,
  validateInstance,
} from './validation';
import { usePermissions } from '../../components/PermissionContext';
import TransportPanel from '../../components/TransportPanel';
import { DefaultService, TransportMode } from '../../generated';
import { useProjectScope } from '../../components/ProjectScope';
import StatusLabel from '../../components/StatusLabel';

const INSTANCE_FIELDS = [
  { title: '표시명', render: (item: Instance) => item.display_name },
  { title: '환경', render: (item: Instance) => item.environment || '—' },
  {
    title: 'Collector Base URL',
    span: 2,
    render: (item: Instance) => item.agent_base_url || '—',
  },
  { title: '폴링 간격(초)', render: (item: Instance) => item.poll_interval_seconds ?? '—' },
  {
    title: 'API 자동 점검',
    render: (item: Instance) => (
      <Tag color={item.api_checks_enabled ? 'green' : 'default'}>
        {item.api_checks_enabled ? '사용' : '사용 안 함'}
      </Tag>
    ),
  },
  {
    title: '수집 상태',
    render: (item: Instance) => (
      <Tag color={item.enabled ? 'green' : 'default'}>{item.enabled ? '사용' : '중지'}</Tag>
    ),
  },
];

export default function InstanceSettingsTab() {
  const compact = Grid.useBreakpoint().md === false;
  const { project: scopedProject } = useProjectScope();
  const { canWrite, isAdmin } = usePermissions();
  const [projectId, setProjectId] = useState(scopedProject);
  const [statusFilter, setStatusFilter] = useState('');
  const [value, setValue] = useState<InstanceWrite>(emptyInstance());
  const [validation, setValidation] = useState<string>();
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const enabledProjects = useMemo(
    () =>
      [...(projects.data?.items ?? [])]
        .filter((project) => project.enabled)
        .sort((left, right) => left.project_id.localeCompare(right.project_id)),
    [projects.data?.items],
  );
  useEffect(() => {
    if (projects.data && !enabledProjects.some((project) => project.project_id === projectId)) {
      setProjectId(enabledProjects[0]?.project_id ?? '');
    }
  }, [enabledProjects, projectId]);
  const query = useQuery({
    queryKey: ['instances', projectId],
    queryFn: () => getInstances(projectId),
    enabled: Boolean(projectId),
  });
  const visibleInstances = useMemo(
    () =>
      (query.data?.items ?? []).filter(
        (item) => !statusFilter || item.enabled === (statusFilter === 'true'),
      ),
    [query.data?.items, statusFilter],
  );
  const [creating, setCreating] = useState(false);
  const create = useInvalidateMutation(
    () => createInstance(projectId, value),
    ['instances', projectId],
    () => setCreating(false),
  );

  function openCreate() {
    create.reset();
    setValue(emptyInstance());
    setValidation(undefined);
    setCreating(true);
  }

  function createCurrent() {
    const error = !identifier(projectId)
      ? '사용할 프로젝트를 선택하세요.'
      : validateInstance(value, true);
    setValidation(error);
    if (!error) {
      create.mutate(undefined);
    }
  }

  return (
    <>
      <Flex
        className="monitor-settings-toolbar"
        wrap
        gap="middle"
        align="end"
        role="group"
        aria-label="인스턴스 등록 작업"
      >
        <Form.Item
          label="소속 프로젝트"
          htmlFor="instance-project-id"
          layout="vertical"
          style={{ width: 240, marginBottom: 0 }}
        >
          <Select
            id="instance-project-id"
            aria-label="소속 프로젝트"
            style={{ width: '100%' }}
            value={projectId || undefined}
            onChange={setProjectId}
            disabled={projects.isPending || projects.isError}
            placeholder={
              projects.isPending
                ? '프로젝트 불러오는 중…'
                : projects.isError
                  ? '프로젝트를 불러오지 못했습니다'
                  : enabledProjects.length === 0
                    ? '사용 가능한 프로젝트가 없습니다'
                    : '프로젝트 선택'
            }
            options={enabledProjects.map((project) => ({
              value: project.project_id,
              label: `${project.display_name} (${project.project_id})`,
            }))}
          />
        </Form.Item>
        <Form.Item label="수집 상태" layout="vertical">
          <Select
            id="settings-instance-status-filter"
            aria-label="인스턴스 수집 상태 필터"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: '', label: '전체 상태' },
              { value: 'true', label: '사용' },
              { value: 'false', label: '중지' },
            ]}
          />
        </Form.Item>
        <Button className="settings-search" onClick={() => void query.refetch()}>
          검색
        </Button>
        <Button
          type="primary"
          icon={<PlusOutlined aria-hidden="true" />}
          onClick={openCreate}
          disabled={!projectId || !canWrite}
        >
          인스턴스 등록
        </Button>
      </Flex>
      <p className="monitor-settings-count">
        {projectId || '프로젝트 선택'} · 인스턴스 {query.data?.items.length ?? 0}개{' · 수집 정상 '}
        {(query.data?.items ?? []).filter((item) => item.enabled && item.status === 'UP').length}개
      </p>
      <SettingsDialog
        wide
        id="create-instance"
        title="인스턴스 등록"
        submitLabel="등록"
        submitAriaLabel="인스턴스 등록 확인"
        isOpen={creating}
        isPending={create.isPending}
        onClose={() => setCreating(false)}
        onSubmit={createCurrent}
        validation={validation}
        failed={create.isError}
        error={create.error}
      >
        <LabeledField id="instance-id" label="인스턴스 ID">
          <Input
            id="instance-id"
            aria-label="인스턴스 ID"
            placeholder="예: live-01"
            value={value.instanceId}
            onChange={(event) => setValue({ ...value, instanceId: event.target.value })}
            minLength={2}
            maxLength={64}
            required
          />
        </LabeledField>
        <LabeledField id="instance-display-name" label="표시명">
          <Input
            id="instance-display-name"
            aria-label="인스턴스 표시명"
            placeholder="앞뒤 공백 없이 1~120자"
            value={value.displayName}
            onChange={(event) => setValue({ ...value, displayName: event.target.value })}
            required
          />
        </LabeledField>
        <LabeledField id="instance-environment" label="환경">
          <Input
            id="instance-environment"
            aria-label="인스턴스 환경"
            placeholder="예: production (최대 40자)"
            value={value.environment ?? ''}
            onChange={(event) => setValue({ ...value, environment: event.target.value })}
          />
        </LabeledField>
        <LabeledField id="instance-agent-url" label="Collector Base URL">
          <Input
            id="instance-agent-url"
            aria-label="Collector Base URL"
            placeholder="예: https://agent.example.com (최대 500자)"
            value={value.agentBaseUrl}
            onChange={(event) => setValue({ ...value, agentBaseUrl: event.target.value })}
            required
          />
        </LabeledField>
        <SecretInput
          id="instance-token"
          label="등록용 토큰"
          value={value.token}
          placeholder="32 UTF-8 bytes 이상의 등록용 토큰"
          onChange={(token) => setValue({ ...value, token })}
        />
        <NumberInput
          id="instance-poll-interval"
          label="폴링 간격(초)"
          ariaLabel="새 인스턴스 폴링 간격"
          placeholder="15초 이상"
          min={15}
          max={MAX_POLL_INTERVAL_SECONDS}
          value={value.pollIntervalSeconds}
          onChange={(pollIntervalSeconds) => setValue({ ...value, pollIntervalSeconds })}
        />
        <BooleanSelect
          id="create-api-enabled"
          label="API 자동 점검"
          value={value.apiChecksEnabled}
          falseLabel="사용 안 함"
          trueLabel="사용"
          falseFirst
          help="이 인스턴스의 API 자동 실행을 허용합니다. 각 API의 사용 여부와 주기는 API 모니터링에서 설정합니다."
          onChange={(apiChecksEnabled) => setValue({ ...value, apiChecksEnabled })}
        />
        <BooleanSelect
          id="create-instance-enabled"
          label="수집 상태"
          value={value.enabled}
          trueLabel="사용"
          falseLabel="중지"
          help="중지하면 폴링을 멈추지만 기존 수집 데이터는 유지합니다."
          onChange={(enabled) => setValue({ ...value, enabled })}
        />
        <p className="monitor-form-note">
          선택 프로젝트에 등록합니다. 토큰은 저장 후 다시 표시하지 않습니다.
        </p>
      </SettingsDialog>
      <QueryContent query={query} empty={(query.data?.items.length ?? 0) === 0}>
        {compact ? (
          <div className="monitor-mobile-instance-list" aria-label="인스턴스 설정">
            {visibleInstances.map((item) => (
              <Card key={item.instance_id} size="small" className="monitor-mobile-instance-card">
                <div className="monitor-mobile-instance-title">
                  <strong>{item.instance_id}</strong>
                  <Tag color={item.enabled ? 'purple' : 'default'}>
                    {item.enabled ? '사용' : '중지'}
                  </Tag>
                </div>
                <p>
                  {item.display_name} · {item.environment || '환경 미지정'}
                </p>
                <p>{item.agent_base_url || 'URL 미지정'}</p>
                <p>
                  폴링 {item.poll_interval_seconds ?? '—'}초 · API 자동 점검{' '}
                  {item.api_checks_enabled ? '사용' : '사용 안 함'}
                </p>
                <div className="monitor-mobile-instance-note">
                  모바일에서는 연결 관리·수정을 할 수 없습니다.
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <ProTable<Instance>
            className="settings-list-table"
            aria-label="인스턴스 설정"
            rowKey="instance_id"
            dataSource={visibleInstances}
            columns={(
              [
                { title: '인스턴스', dataIndex: 'instance_id' },
                ...INSTANCE_FIELDS.filter((field) => field.title !== 'API 자동 점검').map(
                  (field): ProColumns<Instance> => ({
                    title: field.title === '폴링 간격(초)' ? '폴링' : field.title,
                    render: (_, item) =>
                      field.title === '폴링 간격(초)' ? (
                        `${item.poll_interval_seconds}초`
                      ) : field.title === '수집 상태' ? (
                        item.enabled ? (
                          <StatusLabel status={item.status} plain />
                        ) : (
                          <span className="settings-status" data-enabled={false}>
                            중지
                          </span>
                        )
                      ) : (
                        field.render(item)
                      ),
                  }),
                ),
                {
                  title: '작업',
                  valueType: 'option',
                  render: (_, item) => (
                    <InstanceRow
                      key={item.instance_id}
                      projectId={projectId}
                      instance={item}
                      canWrite={canWrite}
                      isAdmin={isAdmin}
                    />
                  ),
                },
              ] as ProColumns<Instance>[]
            ).map((column, index) => ({
              ...column,
              width: `${[145, 176, 102, 268, 75, 110, 276][index] / 11.52}%`,
            }))}
            search={false}
            options={false}
            pagination={false}
            tableLayout="fixed"
            scroll={compact ? undefined : { x: 1152 }}
          />
        )}
      </QueryContent>
      <p className="settings-list-note">
        연결 시작·종료는 즉시 적용 · 설정 변경은 수정 창에서 저장
      </p>
    </>
  );
}

function currentDraft(instance: Instance): InstanceUpdate {
  return {
    instanceId: instance.instance_id,
    displayName: instance.display_name,
    environment: instance.environment,
    agentBaseUrl: instance.agent_base_url ?? '',
    token: '',
    apiChecksEnabled: instance.api_checks_enabled ?? false,
    pollIntervalSeconds: instance.poll_interval_seconds ?? 15,
    enabled: instance.enabled ?? true,
  };
}

function InstanceRow({
  projectId,
  instance,
  canWrite,
  isAdmin,
}: {
  projectId: string;
  instance: Instance;
  canWrite: boolean;
  isAdmin: boolean;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [managingConnection, setManagingConnection] = useState(false);
  const mobileReadonly = Grid.useBreakpoint().md === false;
  const client = useQueryClient();
  const [collectionMode, setCollectionMode] = useState<TransportMode.mode>();
  const [xlogEnabled, setXlogEnabled] = useState<boolean>();
  const connection = useQuery({
    queryKey: ['connection', projectId, instance.instance_id],
    queryFn: () => DefaultService.getConnection({ projectId, instanceId: instance.instance_id }),
    enabled: editing,
    retry: false,
  });
  const xlog = useQuery({
    queryKey: ['xlog-settings', projectId],
    queryFn: () => DefaultService.getXlogSettings({ projectId }),
    enabled: editing,
    retry: false,
  });
  const [draft, setDraft] = useState<InstanceUpdate>(() => currentDraft(instance));
  const [validation, setValidation] = useState<string>();
  const connectionChanging =
    useIsMutating({
      mutationKey: ['connection-change', projectId, instance.instance_id],
    }) > 0;
  const collectionChanged =
    JSON.stringify(draft) !== JSON.stringify(currentDraft(instance)) ||
    (collectionMode !== undefined && collectionMode !== connection.data?.mode) ||
    (xlogEnabled !== undefined && xlogEnabled !== xlog.data?.enabled);
  const selectedMode = collectionMode ?? connection.data?.mode;
  const save = useMutation({
    mutationKey: ['connection-change', projectId, instance.instance_id],
    mutationFn: async () => {
      await updateInstance(projectId, instance.instance_id, {
        ...draft,
        token: draft.token || null,
      });

      if (collectionMode !== undefined && collectionMode !== connection.data?.mode) {
        await DefaultService.saveConnectionMode({
          projectId,
          instanceId: instance.instance_id,
          requestBody: { mode: collectionMode },
        });
      }
      if (xlogEnabled !== undefined && xlogEnabled !== xlog.data?.enabled) {
        await DefaultService.saveXlogSettings({ projectId, requestBody: { enabled: xlogEnabled } });
      }
    },
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['instances', projectId] }),
        client.invalidateQueries({ queryKey: ['connection', projectId] }),
        client.invalidateQueries({ queryKey: ['xlog-settings', projectId] }),
      ]);
      setDraft((current) => ({ ...current, token: '' }));
      setEditing(false);
    },
  });

  function openEdit() {
    setDraft(currentDraft(instance));
    setCollectionMode(undefined);
    setXlogEnabled(undefined);
    setValidation(undefined);
    save.reset();
    setEditing(true);
  }
  const connectionTest = useMutation({
    mutationFn: () => testInstance(projectId, instance.instance_id),
  });
  const connectionError = connectionErrorMessage(connectionTest.data, connectionTest.error);

  const permanentDelete = useInvalidateMutation(
    () => deleteInstancePermanently(projectId, instance.instance_id),
    ['instances', projectId],
    () => setConfirmDelete(false),
  );

  function saveCurrent() {
    const error = validateInstance(draft, false);
    setValidation(error);
    if (!error) {
      save.mutate();
    }
  }

  return (
    <>
      <Space wrap>
        {canWrite && (
          <Button
            aria-label={`인스턴스 ${instance.instance_id} 연결 관리`}
            onClick={() => {
              connectionTest.reset();
              setManagingConnection(true);
            }}
          >
            연결 관리
          </Button>
        )}
        {canWrite && (
          <Button aria-label={`인스턴스 ${instance.instance_id} 수정`} onClick={openEdit}>
            수정
          </Button>
        )}
        {isAdmin && (
          <Button
            danger
            aria-label={`인스턴스 ${instance.instance_id} 삭제`}
            onClick={() => setConfirmDelete(true)}
          >
            삭제
          </Button>
        )}
        <Modal
          title={`인스턴스 ${instance.instance_id} 연결 관리`}
          className="monitor-form-modal connection-management-modal"
          width={560}
          open={managingConnection}
          keyboard={!connectionChanging}
          closable={{ disabled: connectionChanging }}
          destroyOnHidden
          onCancel={() => {
            if (!connectionChanging) {
              setManagingConnection(false);
            }
          }}
          footer={
            <Button
              disabled={connectionChanging}
              aria-label="연결 관리 닫기"
              onClick={() => setManagingConnection(false)}
            >
              닫기
            </Button>
          }
        >
          {managingConnection && (
            <div className="connection-management-body">
              <TransportPanel
                projectId={projectId}
                instanceId={instance.instance_id}
                compact
                embedded
                isDisabled={mobileReadonly}
              />
              <span className="field-help">
                연결 확인은 Collector 접속 상태를 검사하며 수집 설정을 변경하지 않습니다.
              </span>
              <Button
                loading={connectionTest.isPending}
                disabled={
                  mobileReadonly || !canWrite || connectionChanging || connectionTest.isPending
                }
                onClick={() => connectionTest.mutate()}
              >
                연결 확인
              </Button>
              {!connectionTest.isPending &&
                (connectionTest.data || connectionTest.error) &&
                (connectionError ? (
                  <Alert type="error" title="연결 테스트 실패" description={connectionError} />
                ) : (
                  <Alert type="success" title="연결 테스트에 성공했습니다." />
                ))}
            </div>
          )}
        </Modal>
        <SettingsDialog
          wide
          width={944}
          id={`edit-instance-${instance.instance_id}`}
          title="인스턴스 수정"
          submitLabel="저장"
          submitAriaLabel={`인스턴스 ${instance.instance_id} 저장`}
          isOpen={editing}
          isPending={save.isPending || connectionChanging}
          submitDisabled={!connection.data || !xlog.data}
          onClose={() => setEditing(false)}
          onSubmit={saveCurrent}
          validation={validation}
          failed={save.isError}
          error={save.error}
          footerNote={
            <>
              <span className="instance-edit-wide-note">
                수집 중지 시 기존 데이터 유지 · 연결 제어는 즉시 적용
              </span>
              <span className="instance-edit-compact-note">변경 내용은 저장 후 적용됩니다.</span>
            </>
          }
        >
          <h3 className="monitor-form-section instance-edit-basics">01 · 기본 정보</h3>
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
          <LabeledField
            className="instance-edit-url"
            id={`instance-${instance.instance_id}-agent-url`}
            label="Collector Base URL"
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
          <h3 className="monitor-form-section instance-edit-connection">02 · 연결·수집</h3>
          <LabeledField
            className="instance-edit-mode"
            id={`instance-${instance.instance_id}-collection-mode`}
            label="수집 방식"
            help="웹소켓 연결은 설정 저장 후 별도로 시작합니다."
          >
            <Select
              id={`instance-${instance.instance_id}-collection-mode`}
              aria-label="수집 방식"
              value={collectionMode ?? connection.data?.mode ?? 'HTTP'}
              disabled={!connection.data || save.isPending || connectionChanging}
              onChange={(mode) => setCollectionMode(mode as TransportMode.mode)}
              options={[
                { value: 'HTTP', label: 'HTTP 조회' },
                { value: 'WSS', label: '웹소켓 연결' },
              ]}
            />
          </LabeledField>
          <div className="instance-edit-poll">
            <NumberInput
              id={`instance-${instance.instance_id}-poll-interval`}
              label="폴링 간격(초)"
              ariaLabel={`인스턴스 ${instance.instance_id} 폴링 간격`}
              placeholder="15초 이상"
              help="15초 이상"
              min={15}
              max={MAX_POLL_INTERVAL_SECONDS}
              value={draft.pollIntervalSeconds}
              onChange={(pollIntervalSeconds) => setDraft({ ...draft, pollIntervalSeconds })}
            />
          </div>
          {editing && selectedMode === 'WSS' && (
            <div className="instance-edit-transport">
              <span>웹소켓 연결</span>
              {connection.data?.mode === 'WSS' ? (
                <TransportPanel
                  projectId={projectId}
                  instanceId={instance.instance_id}
                  compact
                  embedded
                  isDisabled={save.isPending || collectionChanged}
                />
              ) : (
                <span role="status">연결 대기</span>
              )}
              <span className="field-help">
                {collectionChanged
                  ? '변경 내용을 저장한 뒤 수정 창을 다시 열어 연결을 시작하세요.'
                  : '연결 시작·종료는 설정 저장과 별개로 즉시 적용됩니다.'}
              </span>
            </div>
          )}
          <h3 className="monitor-form-section instance-edit-checks">03 · 수집·자동 점검</h3>
          <LabeledField
            className="instance-edit-xlog"
            id={`instance-${instance.instance_id}-xlog`}
            label="프로젝트 전체 · XLog 수집"
            help={`${projectId}의 연결된 웹소켓 인스턴스 전체에 적용됩니다.`}
          >
            <Select
              id={`instance-${instance.instance_id}-xlog`}
              aria-label="XLog 수집"
              value={(xlogEnabled ?? xlog.data?.enabled) ? 'on' : 'off'}
              disabled={!xlog.data || save.isPending}
              onChange={(value) => setXlogEnabled(value === 'on')}
              options={[
                { value: 'off', label: '사용 안 함' },
                { value: 'on', label: '사용' },
              ]}
            />
          </LabeledField>
          {(connection.isError || xlog.isError) && (
            <p role="alert">수집 설정을 불러오지 못했습니다. 창을 다시 열어 시도하세요.</p>
          )}

          <div className="instance-edit-api">
            <BooleanSelect
              id={`instance-${instance.instance_id}-api-checks`}
              label="이 인스턴스 · API 자동 점검"
              ariaLabel={`인스턴스 ${instance.instance_id} API 자동 점검`}
              value={draft.apiChecksEnabled}
              falseLabel="사용 안 함"
              trueLabel="사용"
              falseFirst
              help="개별 API의 사용 여부와 주기는 API 모니터링에서 설정합니다."
              onChange={(apiChecksEnabled) => setDraft({ ...draft, apiChecksEnabled })}
            />
          </div>
          <div className="instance-edit-enabled">
            <BooleanSelect
              id={`instance-${instance.instance_id}-enabled`}
              label="이 인스턴스 · 수집 상태"
              ariaLabel={`인스턴스 ${instance.instance_id} 수집 상태`}
              value={draft.enabled}
              trueLabel="사용"
              falseLabel="중지"
              help="중지하면 폴링을 멈추지만 기존 수집 데이터는 유지합니다."
              onChange={(enabled) => setDraft({ ...draft, enabled })}
            />
          </div>
          {save.isError && (
            <Alert
              className="instance-edit-error"
              role="alert"
              type="error"
              title="저장 실패 · 일부 설정이 반영됐을 수 있습니다."
              description="현재 값을 확인한 뒤 다시 저장해 주세요."
            />
          )}
        </SettingsDialog>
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
      </Space>
    </>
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
