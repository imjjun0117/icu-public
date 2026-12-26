import { Button, Form, Input, Select } from '../../components/ui';
// 장애 처리와 같은 시간대의 자원·점검·보관 로그·설정 변경 이력 조사
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { actOnIncident, getIncident, getIncidentEvidence } from '../../api';
import { ApiError, IncidentAction } from '../../generated';
import type { Incident, IncidentDetail, IncidentEvidence } from '../../generated';
import { usePermissions } from '../../components/PermissionContext';
import MetricChart from '../../components/charts/MetricChart';
import StatusLabel from '../../components/StatusLabel';
import { Empty, Failure, Loading, RefreshFailure } from '../../components/QueryState';
import { ProTable } from '@ant-design/pro-components';
import { Alert, Card, Collapse, Descriptions, Flex, Space, Tabs, Tag, Timeline } from 'antd';
import { checkFailure } from '../../utils/checkPresentation';
import {
  incidentDuration,
  incidentStates,
  incidentTime,
  incidentTitle,
  observationValue,
  observationSummary,
} from './presentation';
import './incidents.css';

export default function IncidentDetailPage() {
  const id = Number(useParams().incidentId);
  const [at, setAt] = useState<string>();
  const query = useQuery({
    queryKey: ['incident', id],
    queryFn: () => getIncident(id),
    enabled: Number.isSafeInteger(id) && id > 0,
    refetchInterval: 15_000,
  });
  const evidence = useQuery({
    queryKey: ['incident-evidence', id, at],
    queryFn: () => getIncidentEvidence(id, at),
    refetchInterval: (query) => (query.state.data?.logs_pending ? 15_000 : false),
    enabled: Boolean(query.data),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === id ? previous : undefined,
  });
  if (!Number.isSafeInteger(id) || id <= 0) {
    return <Failure retryable={false} message="올바른 장애 번호가 아닙니다." />;
  }
  if (!query.data) {
    return query.isPending ? (
      <Loading />
    ) : (
      <Failure message="장애가 없거나 조회할 권한이 없습니다." />
    );
  }
  const incident = query.data.incident;
  return (
    <Flex vertical gap="middle">
      <Link
        to={`/incidents?${new URLSearchParams({ project: incident.project_id, instance: incident.instance_id ?? '', id: String(incident.incident_id) })}`}
      >
        ← 장애 관리대장
      </Link>
      <div className="incident-detail-heading">
        <h1>{incidentTitle(incident)}</h1>
        <p>
          장애 #{id} · {incident.project_name} · {incident.instance_name ?? '프로젝트 공통'}
        </p>
      </div>
      <Card title="장애 요약" aria-label="장애 요약" size="small">
        <Flex justify="space-between" align="center" wrap>
          <Space wrap>
            <StatusLabel
              status={incident.latest_observation.status}
              context={
                incident.kind === 'COLLECTION'
                  ? 'collection'
                  : incident.kind === 'METRIC'
                    ? undefined
                    : 'check'
              }
            />
            <strong>{observationSummary(incident.latest_observation)}</strong>
          </Space>
          <Tag>{incidentStates[incident.state]}</Tag>
        </Flex>
        <RefreshFailure
          visible={query.isError}
          updatedAt={query.dataUpdatedAt}
          retry={() => void query.refetch()}
        />
        <Descriptions
          className="incident-detail-facts"
          column={{ xs: 1, sm: 2, lg: 3, xl: 5 }}
          size="small"
        >
          <Descriptions.Item label="최초 감지">
            {incidentTime(incident.opened_at)}
          </Descriptions.Item>
          <Descriptions.Item label="최근 이상 확인">
            {incidentTime(incident.last_detected_at)}
          </Descriptions.Item>
          <Descriptions.Item
            label={incident.state === 'MONITORING_STOPPED' ? '감시 중지 시각' : '복구 시각'}
          >
            {incidentTime(incident.closed_at)}
          </Descriptions.Item>
          <Descriptions.Item label="감지 후 지속 시간">
            {incidentDuration(incident)}
          </Descriptions.Item>
          <Descriptions.Item label="담당자">{incident.assignee ?? '미지정'}</Descriptions.Item>
          <Descriptions.Item label="최고 위험도">
            {incident.severity === 'DOWN' ? '위험' : '경고'}
          </Descriptions.Item>
        </Descriptions>
        {incident.state === 'MONITORING_STOPPED' && (
          <Alert
            title="감시 중지로 종료된 기록입니다."
            type="warning"
            description="정상 복구가 확인된 기록과 구분합니다."
          />
        )}

        <Collapse
          size="small"
          items={[
            {
              key: 'comparison',
              label: '최초·최근 감지값 비교',
              children: (
                <>
                  <Space wrap align="start">
                    <Observation title="최초 판정" observation={incident.first_observation} />
                    <Observation title="최근 판정" observation={incident.latest_observation} />
                  </Space>
                  <p>
                    최초 감지는 이 기능이 이상을 처음 확인한 시각입니다. 실제 장애 시작 시각과 다를
                    수 있습니다.
                  </p>
                </>
              ),
            },
          ]}
        />
      </Card>
      <div className="incident-workspace">
        <Card
          title={<h2 className="incident-section-heading">원인 조사</h2>}
          aria-label="장애 조사"
          role="region"
        >
          <p className="field-help">확인할 시점을 선택하고, 당시의 자원·점검·로그를 살펴보세요.</p>
          <Space wrap className="incident-periods" role="group" aria-label="조사 기준 시점">
            <Button
              aria-pressed={at === undefined || at === incident.opened_at}
              onClick={() => setAt(incident.opened_at)}
            >
              발생 전후
            </Button>
            <Button
              aria-pressed={at === incident.last_detected_at}
              onClick={() => setAt(incident.last_detected_at)}
            >
              최근 이상 전후
            </Button>
            {incident.closed_at && (
              <Button
                aria-pressed={at === incident.closed_at}
                onClick={() => setAt(incident.closed_at!)}
              >
                {incident.state === 'RECOVERED' ? '복구 전후' : '감시 중지 전후'}
              </Button>
            )}
            <Button type="link" onClick={() => void evidence.refetch()}>
              조사 자료 새로고침
            </Button>
          </Space>
          <RefreshFailure
            visible={evidence.isError && Boolean(evidence.data)}
            updatedAt={evidence.dataUpdatedAt}
            retry={() => void evidence.refetch()}
          />
          {evidence.isFetching && evidence.data && (
            <p role="status">선택한 시점의 자료를 불러오는 중입니다.</p>
          )}
          {evidence.isPending ? (
            <Loading />
          ) : !evidence.data ? (
            <Failure message="조사 자료를 불러오지 못했습니다." />
          ) : (
            <Evidence key={id} data={evidence.data} incident={incident} />
          )}
        </Card>
        <aside className="incident-side" aria-label="담당자와 조치 기록">
          <IncidentActions key={id} detail={query.data} />
          <Card title={`조치 이력 ${query.data.events.length}건`} aria-label="조치 이력">
            <Collapse
              defaultActiveKey={query.data.events.length <= 3 ? ['history'] : []}
              items={[
                {
                  key: 'history',
                  label: '조치 기록',
                  children: (
                    <>
                      <p className="field-help">최근 100건 · 최신순</p>
                      {!query.data.events.length ? (
                        <p>아직 기록된 조치가 없습니다.</p>
                      ) : (
                        <Timeline
                          items={query.data.events.map((event) => ({
                            key: event.event_id,
                            children: (
                              <div>
                                <div className="incident-event-heading">
                                  <strong>
                                    {eventLabels[event.event_type] ?? event.event_type}
                                  </strong>
                                  <span>
                                    <time dateTime={event.occurred_at}>
                                      {incidentTime(event.occurred_at)}
                                    </time>{' '}
                                    · {event.actor === 'SYSTEM' ? '자동 판정' : event.actor}
                                  </span>
                                </div>
                                {event.event_type === 'ASSIGNED' && (
                                  <p>담당자: {event.assignee ?? '미지정'}</p>
                                )}
                                {event.note && <p className="incident-note">{event.note}</p>}
                              </div>
                            ),
                          }))}
                        />
                      )}
                    </>
                  ),
                },
              ]}
            />
          </Card>
        </aside>
      </div>
    </Flex>
  );
}

function Observation({
  title,
  observation,
}: {
  title: string;
  observation: Incident['first_observation'];
}) {
  return (
    <Card title={title} size="small">
      <StatusLabel
        status={observation.status}
        context={
          observation.kind === 'COLLECTION'
            ? 'collection'
            : observation.kind === 'METRIC'
              ? undefined
              : 'check'
        }
      />
      <p>원본 관측 시각: {incidentTime(observation.observed_at)}</p>
      {observation.metric_key && (
        <p>
          측정값: {observationValue(observation.metric_key, observation.value)} · 경고{' '}
          {observationValue(observation.metric_key, observation.warning_value)} / 위험{' '}
          {observationValue(observation.metric_key, observation.critical_value)}
        </p>
      )}
      {observation.result_code && (
        <p>
          결과 코드: <code>{observation.result_code}</code>
        </p>
      )}
      {observation.kind === 'CHECK' && observation.result_code && (
        <p>{checkFailure(observation.result_code, observation.subject_id ?? '')}</p>
      )}
      {observation.kind === 'COLLECTION' &&
        !observation.result_code &&
        observation.status !== 'UP' && <p>수집 시각과 연결 상태를 확인하세요.</p>}
    </Card>
  );
}

function IncidentActions({ detail }: { detail: IncidentDetail }) {
  const { canWrite } = usePermissions();
  const client = useQueryClient();
  const [version, setVersion] = useState(detail.incident.version);
  const [assignee, setAssignee] = useState(detail.incident.assignee ?? '');
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const mutation = useMutation({
    mutationFn: (action: IncidentAction) => actOnIncident(detail.incident.incident_id, action),
    onSuccess: (incident, action) => {
      setVersion(incident.version);
      client.setQueryData<IncidentDetail>(['incident', incident.incident_id], (previous) =>
        previous ? { ...previous, incident } : previous,
      );
      if (action.action === IncidentAction.action.COMMENT) {
        setNote('');
      }
      setSaved(true);
      void client.invalidateQueries({ queryKey: ['incident', incident.incident_id] });
      void client.invalidateQueries({ queryKey: ['incidents'] });
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: ['incident', detail.incident.incident_id] });
    },
  });
  if (!canWrite) {
    return <Alert type="info" showIcon title="읽기 전용입니다. 장애 조치 권한이 없습니다." />;
  }
  if (detail.incident.resolution)
    return (
      <Card title="처리 결과">
        <strong>
          {detail.incident.resolution === 'RESOLVED' ? '처리 완료' : '오탐'} ·{' '}
          {detail.incident.resolved_by}
        </strong>
        <p>{detail.incident.resolution_note}</p>
      </Card>
    );
  const changed = version !== detail.incident.version && !mutation.isPending;
  const submit = (action: IncidentAction.action) => {
    setSaved(false);
    mutation.mutate({
      version,
      action,
      ...(action === IncidentAction.action.ASSIGN ? { assignee: assignee || null } : {}),
      ...(action === IncidentAction.action.COMMENT ? { note } : {}),
    });
  };
  return (
    <Card title="장애 처리" className="incident-actions" aria-label="장애 처리">
      <p className="field-help">정상 상태가 확인되면 자동으로 복구 처리됩니다.</p>
      <div className="incident-toolbar incident-action-buttons">
        <Button
          intent="soft"
          disabled={detail.incident.state !== 'OPEN' || mutation.isPending}
          onClick={() => submit(IncidentAction.action.ACKNOWLEDGE)}
        >
          확인 처리
        </Button>
        <Button
          disabled={!['OPEN', 'ACKNOWLEDGED'].includes(detail.incident.state) || mutation.isPending}
          type="primary"
          onClick={() => submit(IncidentAction.action.START)}
        >
          {detail.incident.state === 'IN_PROGRESS' ? '조치 중' : '조치 시작'}
        </Button>
      </div>
      <Form layout="vertical" className="incident-action-form">
        <div className="incident-toolbar incident-assignee-row">
          <Form.Item label="담당자" htmlFor="incident-assignee">
            <Select
              id="incident-assignee"
              value={assignee}
              disabled={mutation.isPending}
              onChange={setAssignee}
              options={[
                { value: '', label: '미지정' },
                ...(assignee && !detail.assignees.includes(assignee)
                  ? [{ value: assignee, label: `${assignee} (현재 배정 불가)`, disabled: true }]
                  : []),
                ...detail.assignees.map((username) => ({ value: username, label: username })),
              ]}
            />
          </Form.Item>
          <Button
            intent="soft"
            aria-label="담당자 저장"
            disabled={mutation.isPending}
            onClick={() => submit(IncidentAction.action.ASSIGN)}
          >
            저장
          </Button>
        </div>
        <Form.Item
          label="조치 메모"
          htmlFor="incident-note"
          extra="최대 2,000자. 비밀번호·토큰·개인정보는 입력하지 마세요."
        >
          <div className="incident-note-row">
            <Input.TextArea
              id="incident-note"
              value={note}
              maxLength={2000}
              rows={1}
              placeholder="원인·확인 결과 입력"
              disabled={mutation.isPending}
              onChange={(event) => setNote(event.target.value)}
            />
            <Button
              intent="primary"
              disabled={!note.trim() || mutation.isPending}
              onClick={() => submit(IncidentAction.action.COMMENT)}
            >
              메모 등록
            </Button>
          </div>
        </Form.Item>
      </Form>
      {saved && <p role="status">조치 기록을 저장했습니다.</p>}
      {(changed || (mutation.error instanceof ApiError && mutation.error.status === 409)) && (
        <Alert
          type="warning"
          title="장애 상태나 다른 담당자의 기록이 변경되었습니다."
          action={
            <Button
              type="link"
              onClick={() => {
                setVersion(detail.incident.version);
                setSaved(false);
                mutation.reset();
              }}
            >
              최신 상태로 계속 작성
            </Button>
          }
          description="입력한 메모는 유지됩니다. 현재 상태와 담당자를 확인한 뒤 저장하세요."
        />
      )}
      {mutation.isError &&
        !(mutation.error instanceof ApiError && mutation.error.status === 409) && (
          <Alert
            type="error"
            title={
              mutation.error instanceof ApiError && mutation.error.status === 403
                ? '조치 권한이 없습니다. 관리자에게 권한을 확인하세요.'
                : '조치 기록을 저장하지 못했습니다.'
            }
          />
        )}
    </Card>
  );
}

function Evidence({ data, incident }: { data: IncidentEvidence; incident: Incident }) {
  const [tab, setTab] = useState<string>(
    incident.kind === 'CHECK' || !incident.instance_id ? 'checks' : 'resources',
  );
  const [metric, setMetric] = useState(
    resourceMetrics.find((item) => item.key === incident.metric_key) ?? resourceMetrics[0],
  );
  return (
    <>
      <p className="incident-evidence-range">
        <strong>조사 자료 범위</strong>
        <span>
          <time dateTime={data.from}>{incidentTime(data.from)}</time> ~{' '}
          <time dateTime={data.to}>{incidentTime(data.to)}</time>
        </span>
        <span>선택 시각 전후 15분</span>
      </p>
      <Tabs
        activeKey={tab}
        onChange={setTab}
        aria-label="장애 조사 자료"
        items={[
          {
            key: 'resources',
            label: '자원 추이',
            children: (
              <>
                {incident.instance_id ? (
                  <>
                    <Space wrap role="group" aria-label="자원 지표">
                      {resourceMetrics.map((item) => (
                        <Button
                          key={item.key}
                          aria-pressed={metric.key === item.key}
                          onClick={() => setMetric(item)}
                        >
                          {item.label}
                        </Button>
                      ))}
                    </Space>
                    <p className="field-help">
                      1분 단위 최대 사용률입니다. 수집되지 않은 구간은 빈 구간으로 표시합니다.
                    </p>
                    {!data.resources.length ? (
                      <Empty>이 구간에 수집된 자원 데이터가 없습니다.</Empty>
                    ) : (
                      <MetricChart
                        key={metric.key}
                        title={metric.label}
                        points={data.resources}
                        xKey="sampled_at"
                        yKey={metric.field}
                        unit="ratio"
                      />
                    )}
                  </>
                ) : (
                  <p>연결된 인스턴스가 없는 프로젝트 공통 항목입니다.</p>
                )}
              </>
            ),
          },
          {
            key: 'checks',
            label: '점검 결과',
            children: (
              <>
                <h4>
                  API · 내부 점검 <small>수신 시각 기준 최근 100건</small>
                </h4>
                {!data.checks.length ? (
                  <Empty>이 구간에 보관된 점검 결과가 없습니다.</Empty>
                ) : (
                  <ProTable
                    aria-label="장애 시간대 점검 결과"
                    rowKey={(check, index) => `${check.instance_id}/${check.check_id}/${index}`}
                    dataSource={data.checks}
                    search={false}
                    options={false}
                    pagination={false}
                    scroll={{ x: 'max-content' }}
                    columns={[
                      {
                        title: '서버 · 항목',
                        render: (_, check) =>
                          `${check.instance_id} · ${check.name ?? check.check_id}`,
                      },
                      { title: '실행 시각', render: (_, check) => incidentTime(check.checked_at) },
                      {
                        title: '수신 시각',
                        render: (_, check) => incidentTime(check.central_received_at),
                      },
                      {
                        title: '상태',
                        render: (_, check) => <StatusLabel status={check.status} context="check" />,
                      },
                      {
                        title: '응답시간',
                        render: (_, check) =>
                          check.duration_ms == null ? '—' : `${check.duration_ms}ms`,
                      },
                      { title: '결과 코드', render: (_, check) => check.result_code ?? '—' },
                    ]}
                  />
                )}
              </>
            ),
          },
          {
            key: 'logs',
            label: '보관 로그',
            children: (
              <>
                <h4>보관 로그</h4>
                {!data.logs_allowed ? (
                  <p>원문 로그 조회 권한이 없습니다.</p>
                ) : (
                  <>
                    <p className="field-help">
                      장애 발생 시 사용 중인 로그 파일의 마지막 부분을 수집합니다. 연결이 끊겼다면
                      재연결 후 수집하므로 수신 시각과 로그 본문의 시각이 다를 수 있습니다.
                    </p>
                    {!!data.logs_pending && (
                      <p>수집 대기 중인 로그가 {data.logs_pending}개 있습니다.</p>
                    )}
                    {!!data.logs_failed && (
                      <p>
                        로그 {data.logs_failed}개를 읽지 못했습니다. 파일 경로와 권한을 확인하세요.
                      </p>
                    )}
                    {!data.logs.length && !data.logs_pending && !data.logs_failed && (
                      <Empty>
                        보관된 로그가 없습니다. 실시간 로그의 로그 관리에서 파일 등록과 사용 여부를
                        확인하세요.
                      </Empty>
                    )}
                    {data.logs.map((log) => (
                      <details key={log.id}>
                        <summary>
                          {log.source_name ?? '기존 조회 기록'} · {incidentTime(log.received_at)}{' '}
                          수신
                        </summary>
                        <pre className="incident-log">{log.text || '본문 없음'}</pre>
                      </details>
                    ))}
                  </>
                )}
              </>
            ),
          },
          {
            key: 'changes',
            label: '설정 변경',
            children: (
              <>
                <h4>
                  프로젝트 설정 변경 <small>최근 100건</small>
                </h4>
                {!data.changes_allowed ? (
                  <p>설정 변경 이력은 관리자만 조회할 수 있습니다.</p>
                ) : !data.changes.length ? (
                  <Empty>이 구간에 기록된 프로젝트 설정 변경이 없습니다.</Empty>
                ) : (
                  <ProTable
                    aria-label="장애 시간대 설정 변경"
                    rowKey="audit_id"
                    dataSource={data.changes}
                    search={false}
                    options={false}
                    pagination={false}
                    scroll={{ x: 'max-content' }}
                    columns={[
                      { title: '시각', render: (_, change) => incidentTime(change.occurred_at) },
                      { title: '변경자', dataIndex: 'actor' },
                      {
                        title: '대상',
                        render: (_, change) => `${change.entity_type} · ${change.target_id}`,
                      },
                      { title: '작업', dataIndex: 'action' },
                    ]}
                  />
                )}
              </>
            ),
          },
        ]}
      />
    </>
  );
}

const resourceMetrics = [
  { key: 'SYSTEM_CPU', label: '시스템 CPU', field: 'system_cpu_ratio' },
  { key: 'JVM_HEAP', label: 'JVM Heap', field: 'heap_ratio' },
  { key: 'PHYSICAL_MEMORY', label: '물리 메모리', field: 'memory_ratio' },
  { key: 'DISK', label: '디스크', field: 'disk_ratio' },
  { key: 'DB_POOL', label: 'DB 풀', field: 'db_pool_ratio' },
];

const eventLabels: Record<string, string> = {
  OPENED: '장애 감지',
  ACKNOWLEDGED: '확인 완료',
  IN_PROGRESS: '조치 시작',
  ASSIGNED: '담당자 변경',
  COMMENT: '조치 메모',
  RESOLVED: '처리 완료',
  FALSE_POSITIVE: '오탐 처리',
  RECOVERED: '정상 복구 확인',
  MONITORING_STOPPED: '감시 중지',
  STATUS_CHANGED: '판정 상태 변경',
};
