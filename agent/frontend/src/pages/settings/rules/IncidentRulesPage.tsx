import { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getIncidentRules, saveIncidentRules, getRuleWorkspace } from '../../../api';
import { IncidentRule, type IncidentRules, type RuleWorkspace } from '../../../generated';
import { DashboardFrame, DashboardScopeState } from '../../../components/DashboardFrame';
import { usePermissions } from '../../../components/PermissionContext';
import { useProjectScope } from '../../../components/ProjectScope';
import { Failure, Loading } from '../../../components/QueryState';
import { Button, Switch } from '../../../components/ui';
import { RuleTabs, RuleHistory, MailPanel, cleanMail, mailError } from './RuleControls';
import TargetRules from './TargetRules';
import RulePreview from './RulePreview';
import './incident-rules.css';

const labels: Record<IncidentRule['metric'], string> = {
  SYSTEM_CPU: 'CPU',
  PHYSICAL_MEMORY: 'RAM',
  JVM_HEAP: 'JVM Heap',
  DISK: '디스크',
  DB_POOL: 'DB 연결 풀',
  COLLECTION: '수집 중단',
};

const kinds = { RESOURCE: '서버 자원·수집', API: 'API 점검', SSL: 'SSL 인증서' };
export default function IncidentRulesPage({ readOnly }: { readOnly: boolean }) {
  const { project } = useProjectScope();
  const [params] = useSearchParams();
  const instance = params.get('instance') ?? '';
  const { canWrite } = usePermissions();
  const [kind, setKind] = useState<keyof typeof kinds>('RESOURCE');
  const [dirty, setDirty] = useState(false);
  // 인증서는 프로젝트에 속하므로 현재 인스턴스가 바뀌어도 같은 규칙을 조회한다.
  const scope = kind === 'SSL' ? undefined : instance;
  const ready = !!project && (kind === 'SSL' || !!instance);
  const workspace = useQuery({
    queryKey: ['rule-workspace', project, kind, scope],
    queryFn: () => getRuleWorkspace(project, kind, scope),
    enabled: ready,
    retry: false,
  });
  const query = useQuery({
    queryKey: ['incident-rules', project, instance],
    queryFn: () => getIncidentRules(project, instance),
    enabled: ready && kind === 'RESOURCE',
    retry: false,
  });
  return (
    <DashboardFrame
      className="incident-rules"
      title="장애 규칙 등록"
      scopeLabel="장애 규칙 적용 대상"
      scope={kind === 'SSL' ? 'project' : 'instance'}
    >
      <main className="ir-workspace ui-surface">
        <RuleTabs
          label="장애 규칙 유형"
          items={kinds}
          value={kind}
          select={(next) => {
            if (
              next !== kind &&
              (!dirty || window.confirm('저장하지 않은 변경을 취소하고 이동할까요?'))
            )
              setKind(next);
          }}
        />
        {!ready ? (
          <DashboardScopeState project={project} />
        ) : kind !== 'RESOURCE' ? (
          workspace.isPending ? (
            <Loading />
          ) : !workspace.data ? (
            <Failure />
          ) : (
            <TargetRules
              key={JSON.stringify([project, scope, kind])}
              project={project}
              instance={scope}
              kind={kind}
              saved={workspace.data}
              readOnly={readOnly || !canWrite}
              setDirty={setDirty}
            />
          )
        ) : query.isPending ? (
          <Loading />
        ) : !query.data ? (
          <Failure />
        ) : (
          <Editor
            key={JSON.stringify([project, instance])}
            project={project}
            instance={instance}
            saved={query.data}
            workspace={workspace.data}
            setDirty={setDirty}
            readOnly={readOnly || !canWrite}
          />
        )}
      </main>
    </DashboardFrame>
  );
}

function Editor({
  project,
  instance,
  saved,
  workspace,
  setDirty,
  readOnly,
}: {
  project: string;
  instance: string;
  saved: IncidentRules;
  workspace?: RuleWorkspace;
  setDirty: (dirty: boolean) => void;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<IncidentRules>();
  const [panel, setPanel] = useState<'condition' | 'mail'>('condition');
  useEffect(() => {
    setDirty(!!draft);
    return () => setDirty(false);
  }, [draft, setDirty]);
  const [selected, select] = useState(IncidentRule.metric.SYSTEM_CPU);
  const initial = Object.values(IncidentRule.metric).map(
    (metric) =>
      saved.rules.find((item) => item.metric === metric) ?? {
        metric,
        enabled: false,
        percent: metric === 'COLLECTION' ? null : 90,
        minutes: 5,
      },
  );
  const rows = draft?.rules ?? initial;
  const invalidMail = rows.find((row) => mailError(row.mail));
  const firstSave = saved.revision === 0;
  const current = rows.find((row) => row.metric === selected)!;
  const save = useMutation({
    mutationFn: (value: IncidentRules) => saveIncidentRules(project, instance, value),
    onError: () => {
      void client.invalidateQueries({ queryKey: ['incident-rules', project, instance] });
    },
    onSuccess: (data) => {
      client.setQueryData(['incident-rules', project, instance], data);
      setDraft(undefined);
      void client.invalidateQueries({
        queryKey: ['rule-workspace', project, 'RESOURCE', instance],
      });
    },
  });
  const locked = readOnly || save.isPending;
  const stale = draft && draft.revision !== saved.revision;
  function update(metric: IncidentRule['metric'], patch: Partial<IncidentRule>) {
    save.reset();
    const rules = rows.map((row) => (row.metric === metric ? { ...row, ...patch } : row));
    setDraft(
      saved.revision && !stale && JSON.stringify(initial) === JSON.stringify(rules)
        ? undefined
        : { ...(draft ?? saved), rules },
    );
  }
  return (
    <form
      className="ir-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (locked || (!draft && !firstSave) || stale) return;
        if (invalidMail) {
          select(invalidMail.metric);
          setPanel('mail');
          return;
        }
        if (
          saved.rules.some(
            (old) => old.enabled && !rows.find((row) => row.metric === old.metric)?.enabled,
          ) &&
          !window.confirm('끄는 항목의 진행 중 장애는 감시 중지로 종료됩니다. 저장할까요?')
        )
          return;
        if (
          firstSave &&
          !window.confirm(
            '이 인스턴스의 서버 자원과 수집 중단은 지금 켠 규칙으로만 장애를 등록합니다. 끈 항목의 진행 중 장애는 감시 중지로 종료됩니다. 적용할까요?',
          )
        )
          return;
        save.mutate({
          ...(draft ?? saved),
          rules: rows.map((r) => (r.mail ? { ...r, mail: cleanMail(r.mail) } : r)),
        });
      }}
    >
      <section className="ir-editor">
        <div className="ir-heading">
          <h2>서버 자원 및 수집</h2>
          <Link
            to={`?project=${encodeURIComponent(project)}&instance=${encodeURIComponent(instance)}&mode=limits`}
          >
            기존 임계치
          </Link>
        </div>
        <table aria-label="서버 자원 장애 규칙">
          <thead>
            <tr>
              <th>항목</th>
              <th>등록 기준</th>
              <th>지속 시간</th>
              <th>사용</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { metric, enabled } = row;
              const name = labels[metric];
              const field = (key: 'percent' | 'minutes') => {
                const percent = key === 'percent';
                return (
                  <label className="ir-number">
                    <input
                      type="number"
                      required
                      min={percent ? 0.01 : 1}
                      max={percent ? 100 : 1440}
                      step={percent ? 'any' : 1}
                      aria-label={name + (percent ? ' 등록 기준' : ' 지속 시간')}
                      disabled={locked}
                      value={row[key] ?? ''}
                      onChange={(event) =>
                        update(metric, {
                          [key]: event.target.value === '' ? null : event.target.valueAsNumber,
                        })
                      }
                    />
                    {percent ? '% 이상' : '분'}
                  </label>
                );
              };
              return (
                <tr
                  key={metric}
                  data-selected={metric === selected}
                  onClick={() => select(metric)}
                  onFocus={() => select(metric)}
                >
                  <th scope="row">
                    <button type="button" aria-pressed={metric === selected}>
                      {name}
                    </button>
                  </th>
                  <td>
                    {metric === 'COLLECTION' ? '데이터 미수신' : enabled ? field('percent') : '—'}
                  </td>
                  <td>{enabled ? field('minutes') : '—'}</td>
                  <td>
                    <Switch
                      size="small"
                      aria-label={name + ' 사용'}
                      disabled={locked}
                      checked={enabled}
                      onChange={(checked) => {
                        const base = initial.find((item) => item.metric === metric)!;
                        update(
                          metric,
                          checked
                            ? { enabled: true }
                            : {
                                enabled: false,
                                percent:
                                  row.percent != null && row.percent >= 0.01 && row.percent <= 100
                                    ? row.percent
                                    : base.percent,
                                minutes:
                                  Number.isInteger(row.minutes) &&
                                  row.minutes >= 1 &&
                                  row.minutes <= 1440
                                    ? row.minutes
                                    : base.minutes,
                              },
                        );
                      }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <RuleHistory workspace={workspace} names={labels} />
      </section>
      <section className="ir-detail">
        <RuleTabs
          label="규칙 설정"
          items={{ condition: '등록 조건', mail: '메일 발송' }}
          value={panel}
          select={setPanel}
        />
        {panel === 'mail' ? (
          <>
            <div className="ir-heading">
              <h2>{labels[selected]}</h2>
            </div>
            <MailPanel
              workspace={workspace}
              enabled={current.enabled}
              items={current.mail}
              locked={locked}
              change={(mail) => update(selected, { mail })}
            />
          </>
        ) : (
          <RulePreview
            key={selected}
            project={project}
            instance={instance}
            rule={current}
            title={labels[selected]}
            gapSeconds={saved.gapSeconds}
          />
        )}
        <footer aria-live="polite">
          <span>
            {readOnly
              ? '조회 전용'
              : invalidMail
                ? labels[invalidMail.metric] + ' · ' + mailError(invalidMail.mail)
                : stale
                  ? '다른 사용자가 변경했습니다. 취소 후 다시 확인하세요.'
                  : save.isError
                    ? '저장하지 못했습니다. 최신 설정을 확인하세요.'
                    : save.isSuccess
                      ? '저장했습니다.'
                      : firstSave
                        ? '첫 저장 전까지 기존 임계치가 적용됩니다.'
                        : ''}
          </span>
          {!readOnly && (
            <>
              <Button
                disabled={locked || !draft}
                onClick={() => {
                  setDraft(undefined);
                  save.reset();
                }}
              >
                취소
              </Button>
              <Button
                intent="primary"
                htmlType="submit"
                loading={save.isPending}
                disabled={(!draft && !firstSave) || stale}
              >
                저장
              </Button>
            </>
          )}
        </footer>
      </section>
    </form>
  );
}
