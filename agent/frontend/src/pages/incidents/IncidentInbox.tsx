import { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { actOnIncident, getIncidentEvidence, getIncidentInbox } from '../../api';
import { IncidentAction, ApiError, type Incident, type IncidentResource } from '../../generated';
import { DashboardFrame, DashboardScopeState } from '../../components/DashboardFrame';
import { useProjectScope } from '../../components/ProjectScope';
import { usePermissions } from '../../components/PermissionContext';
import MetricChart from '../../components/charts/MetricChart';
import { TabButton, Button, Pagination, Select } from '../../components/ui';
import { Empty, Failure, Loading, RefreshFailure } from '../../components/QueryState';
import {
  incidentTitle,
  incidentTime,
  isApiCheckFailure,
  observationSummary,
  observationValue,
  incidentStates,
} from './presentation';
import './incident-inbox.css';

const tabs = { ALL: '전체', PENDING: '미처리', RESOLVED: '처리 완료', FALSE_POSITIVE: '오탐' };
type Tab = keyof typeof tabs;
const metrics: Record<string, [string, keyof Omit<IncidentResource, 'sampled_at'>]> = {
  SYSTEM_CPU: ['CPU 사용률', 'system_cpu_ratio'],
  PHYSICAL_MEMORY: ['RAM 사용률', 'memory_ratio'],
  JVM_HEAP: ['JVM Heap 사용률', 'heap_ratio'],
  DISK: ['디스크 사용률', 'disk_ratio'],
  DB_POOL: ['DB 연결 풀', 'db_pool_ratio'],
};
const title = (item: Incident) =>
  item.kind === 'COLLECTION'
    ? '수집 중단'
    : (metrics[item.metric_key ?? '']?.[0] ?? incidentTitle(item));
const outcome = (item: Incident) =>
  item.resolution === 'RESOLVED'
    ? tabs.RESOLVED
    : item.resolution === 'FALSE_POSITIVE'
      ? tabs.FALSE_POSITIVE
      : tabs.PENDING;
const threshold = (item: Incident) =>
  item.first_observation.status === 'WARN'
    ? item.first_observation.warning_value
    : item.first_observation.critical_value;
function criteria(item: Incident) {
  if (item.first_observation.rule_reason) return item.first_observation.rule_reason;
  const value = threshold(item),
    minutes = item.first_observation.duration_minutes;
  if (item.kind === 'COLLECTION') return minutes ? '미수신 ' + minutes + '분' : '수집 상태';
  if (isApiCheckFailure(item.first_observation))
    return item.first_observation.result_code === 'HTTP_STATUS_MISMATCH'
      ? 'HTTP 응답 코드 불일치'
      : 'API 점검 실패';
  if (value == null || !item.metric_key)
    return item.kind === 'CERTIFICATE' ? '인증서 점검' : '점검 결과';
  return (
    observationValue(item.metric_key, value) +
    (item.kind === 'CERTIFICATE' ? ' 이하' : ' 이상') +
    (minutes ? ' · ' + minutes + '분' : '')
  );
}
const shortDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: '2-digit',
  day: '2-digit',
});
const clock = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export default function IncidentInbox() {
  const { project } = useProjectScope();
  const [params] = useSearchParams();
  const instance = params.get('instance') ?? '';
  return (
    <DashboardFrame className="inbox-frame" title="장애 관리" scopeLabel="장애 조회 대상">
      {project && instance ? (
        <Inbox
          key={JSON.stringify([project, instance])}
          project={project}
          instance={instance}
          initial={Number(params.get('id'))}
        />
      ) : (
        <DashboardScopeState project={project} />
      )}
    </DashboardFrame>
  );
}

function Inbox({
  project,
  instance,
  initial,
}: {
  project: string;
  instance: string;
  initial: number;
}) {
  const [tab, setTab] = useState<Tab>('ALL');
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [page, setPage] = useState(0);
  const [chosen, setChosen] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState('');
  const panel = useRef<HTMLElement>(null);
  const query = useQuery({
    queryKey: ['incidents', 'inbox', project, instance, days, tab, page],
    queryFn: () => getIncidentInbox(project, instance, days, tab, page),
    refetchInterval: editing ? false : 15000,
    refetchOnWindowFocus: !editing,
  });
  const rows = query.data?.items ?? [];
  const selected = rows.find((x) => x.incident_id === chosen) ?? rows[0];
  const checkFailed = selected && isApiCheckFailure(selected.first_observation);
  useEffect(() => setEditing(false), [selected?.incident_id, selected?.resolution]);
  useEffect(() => {
    if (query.data && !query.data.items.length && page) setPage(page - 1);
  }, [query.data, page]);
  function reset() {
    setEditing(false);
    setChosen(0);
    setPage(0);
    setMessage('');
  }
  return (
    <div className="ui-surface incident-inbox">
      <section className="ledger">
        <div className="bar">
          {(Object.keys(tabs) as Tab[]).map((key) => (
            <TabButton
              count={query.data ? (query.data.counts?.[key] ?? 0) : '–'}
              key={key}
              aria-pressed={key === tab}
              onClick={() => {
                reset();
                setTab(key);
              }}
            >
              {tabs[key]}
            </TabButton>
          ))}
          <Select
            size="small"
            variant="borderless"
            aria-label="조회 기간"
            title="미처리 건은 기간과 관계없이 표시합니다."
            value={days}
            onChange={(value) => {
              reset();
              setDays(value);
            }}
            options={[
              { value: 1, label: '오늘' },
              { value: 7, label: '최근 7일' },
              { value: 30, label: '최근 30일' },
            ]}
          />
        </div>
        <div className="thead">
          <span>상태</span>
          <span>장애 항목</span>
          <span>등록 기준</span>
          <span>발생 시각</span>
          <span>처리자</span>
        </div>
        {query.isPending ? (
          <Loading />
        ) : !query.data ? (
          <Failure />
        ) : !rows.length ? (
          <Empty>해당하는 장애가 없습니다.</Empty>
        ) : (
          rows.map((item) => {
            const at = new Date(item.opened_at);
            return (
              <button
                type="button"
                className="ticket"
                aria-pressed={item === selected}
                key={item.incident_id}
                onClick={() => {
                  if (item.incident_id !== selected?.incident_id) setEditing(false);
                  setChosen(item.incident_id);
                  setMessage('');
                  if (window.matchMedia('(max-width: 980px)').matches)
                    panel.current?.scrollIntoView({ block: 'start' });
                }}
              >
                <span className={item.resolution ? '' : 'pending'}>{outcome(item)}</span>
                <strong title={title(item)}>{title(item)}</strong>
                <span title={criteria(item)}>{criteria(item)}</span>
                <time dateTime={item.opened_at} title={incidentTime(item.opened_at)}>
                  {shortDate.format(at).replaceAll(' ', '').slice(0, -1)} {clock.format(at)}
                </time>
                <span title={item.resolved_by ?? ''}>{item.resolved_by ?? '—'}</span>
              </button>
            );
          })
        )}
        {query.data && (
          <RefreshFailure
            visible={query.isError}
            updatedAt={query.dataUpdatedAt}
            retry={() => void query.refetch()}
          />
        )}
        <div role="status" className="saved">
          {message}
        </div>
        <div className="bottom">
          <Link to={'/incidents?' + new URLSearchParams({ project, instance, state: '' })}>
            전체 관리대장
          </Link>
          <Pagination
            size="small"
            current={page + 1}
            total={query.data?.total ?? 0}
            pageSize={10}
            hideOnSinglePage
            showSizeChanger={false}
            onChange={(p) => {
              setPage(p - 1);
              setChosen(0);
            }}
          />
        </div>
      </section>
      {selected && (
        <section className="detail" ref={panel} onInput={() => setEditing(true)}>
          <div className="bar">
            <h2>{checkFailed ? 'API 점검' : title(selected)}</h2>
            <span className={selected.resolution ? '' : 'pending'}>{outcome(selected)}</span>
            <Link
              to={
                '/incidents/' +
                selected.incident_id +
                '?' +
                new URLSearchParams({ project, instance })
              }
            >
              상세 보기
            </Link>
          </div>
          <dl>
            {selected.subject_name && selected.subject_name !== selected.instance_name && (
              <>
                <dt>대상</dt>
                <dd>{selected.subject_name}</dd>
              </>
            )}
            <dt>발생 시각</dt>
            <dd>{incidentTime(selected.opened_at)}</dd>
            <dt>
              {checkFailed && !selected.first_observation.rule_reason ? '점검 결과' : '등록 기준'}
            </dt>
            <dd>
              {checkFailed && !selected.first_observation.rule_reason
                ? observationSummary(selected.first_observation)
                : criteria(selected)}
            </dd>
            {(!checkFailed || selected.first_observation.value != null) && (
              <>
                <dt>{checkFailed ? '응답시간' : '발생 당시'}</dt>
                <dd>
                  {selected.first_observation.value == null
                    ? observationSummary(selected.first_observation)
                    : observationValue(selected.metric_key, selected.first_observation.value)}
                </dd>
              </>
            )}
            {selected.closed_at && (
              <>
                <dt>{incidentStates[selected.state]}</dt>
                <dd>{incidentTime(selected.closed_at)}</dd>
              </>
            )}
          </dl>
          {metrics[selected.metric_key ?? ''] && (
            <Trend item={selected} field={metrics[selected.metric_key!][1]} />
          )}
          <Result
            key={selected.incident_id}
            item={selected}
            onSaved={(result) => setMessage(title(result) + ' · ' + outcome(result) + ' 저장됨')}
          />
        </section>
      )}
    </div>
  );
}

function Trend({
  item,
  field,
}: {
  item: Incident;
  field: keyof Omit<IncidentResource, 'sampled_at'>;
}) {
  const history = useQuery({
    queryKey: ['incident-evidence', item.incident_id, item.opened_at],
    queryFn: () => getIncidentEvidence(item.incident_id, item.opened_at),
    refetchInterval: Date.now() - Date.parse(item.opened_at) < 900000 ? 30000 : false,
  });
  const points = history.data?.resources ?? [];
  const limit = threshold(item);
  const at = Math.floor(Date.parse(item.opened_at) / 60000) * 60000;
  const duration = item.first_observation.duration_minutes;
  const from = at - 15 * 60000;
  return (
    <div>
      <div className="caption">
        <h3>분당 최대 사용률 (%)</h3>
        {limit != null && <small>기준 {observationValue(item.metric_key, limit)}</small>}
      </div>
      {history.isPending ? (
        <Loading />
      ) : history.isError ? (
        <p>수집 이력을 불러오지 못했습니다.</p>
      ) : !points.some((p) => p[field] != null) ? (
        <p>발생 전후 수집 이력이 없습니다.</p>
      ) : (
        <MetricChart
          key={item.incident_id}
          className="plot"
          title={title(item) + ' 발생 전후 15분, 분당 최대 사용률'}
          points={points}
          xKey="sampled_at"
          yKey={field}
          unit="ratio"
          reference={{
            from,
            to: at + 15 * 60000,
            at,
            limit,
            intervals: duration ? [[Math.max(from, at - duration * 60000), at]] : [],
          }}
        />
      )}
    </div>
  );
}

function Result({ item, onSaved }: { item: Incident; onSaved: (item: Incident) => void }) {
  const { canWrite } = usePermissions();
  const client = useQueryClient();
  const [note, setNote] = useState('');
  const [version, setVersion] = useState(item.version);
  const save = useMutation({
    mutationFn: (action: IncidentAction['action']) =>
      actOnIncident(item.incident_id, { version, action, note: note.trim() }),
    onSuccess: async (result) => {
      onSaved(result);
      await Promise.all([
        client.invalidateQueries({ queryKey: ['incidents'] }),
        client.invalidateQueries({ queryKey: ['incident', item.incident_id] }),
      ]);
    },
    onError: () => {
      void client.invalidateQueries({ queryKey: ['incidents'] });
    },
  });
  const conflict =
    version !== item.version || (save.error instanceof ApiError && save.error.status === 409);
  const disabled = !note.trim() || save.isPending || save.isSuccess || conflict;
  return (
    <div className="result">
      <h3>처리 결과</h3>
      {item.resolution ? (
        <>
          <p>{item.resolution_note}</p>
          <small>
            {item.resolved_by} · {outcome(item)} · {incidentTime(item.resolved_at)}
          </small>
        </>
      ) : !canWrite ? (
        <p>조회 전용입니다.</p>
      ) : (
        <>
          <textarea
            aria-label="처리 결과"
            placeholder="조치 내용이나 오탐 사유를 입력하세요."
            value={note}
            rows={3}
            disabled={save.isPending}
            maxLength={2000}
            onChange={(e) => setNote(e.target.value)}
          />
          {conflict ? (
            <p role="alert">
              장애 정보가 변경됐습니다.{' '}
              <button
                type="button"
                onClick={() => {
                  save.reset();
                  setVersion(item.version);
                }}
              >
                변경 확인
              </button>
            </p>
          ) : save.isError ? (
            <p role="alert">저장하지 못했습니다. 다시 시도하세요.</p>
          ) : null}
          <div className="actions">
            <Button
              disabled={disabled}
              onClick={() => save.mutate(IncidentAction.action.FALSE_POSITIVE)}
            >
              오탐 처리
            </Button>
            <Button
              intent="primary"
              disabled={disabled}
              onClick={() => save.mutate(IncidentAction.action.RESOLVE)}
            >
              처리 완료
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
