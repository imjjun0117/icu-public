import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BellOutlined, MailOutlined, SearchOutlined } from '@ant-design/icons';
import { saveRuleWorkspace } from '../../../api';
import { Button, Checkbox, Input, Select, Switch } from '../../../components/ui';
import type { RuleTarget, RuleWorkspace, TargetRule } from '../../../generated';
import { RuleTabs, RuleHistory, MailPanel, cleanMail, dateTime, mailError } from './RuleControls';

function condition(row: TargetRule) {
  return [
    row.failures != null ? '실패 ' + row.failures + '회 연속' : '',
    row.latencyMs != null ? row.latencyMs + ' ms 이상 ' + row.slowCount + '회 연속' : '',
    row.expiryDays != null ? '만료 ' + row.expiryDays + '일 전' : '',
  ].filter(Boolean);
}

function schedule(row: RuleTarget) {
  if (!row.available) return '중지';
  const seconds = row.interval_seconds;
  if (!seconds) return '수동';
  if (seconds % 3600 === 0) return seconds / 3600 + '시간';
  return seconds % 60 === 0 ? seconds / 60 + '분' : seconds + '초';
}

function mailSummary(rule: TargetRule) {
  if (!rule.enabled || !rule.mail.length) return '꺼짐';
  const labels = { OPEN: '발생', REMINDER: '재알림', RECOVERY: '복구', NOTICE: '사전 안내' };
  return rule.mail.map((m) => labels[m.type]).join(' · ');
}

function latest(row: RuleTarget, ssl: boolean) {
  if (!row.available) return '점검 중지';
  if (!row.checked_at) return '미점검';
  if (ssl)
    return row.days_remaining == null
      ? '검증 실패'
      : row.days_remaining < 0
        ? '만료'
        : row.days_remaining + '일';
  return row.status === 'DOWN'
    ? '실패'
    : row.duration_ms != null
      ? row.duration_ms + ' ms'
      : '미확인';
}

export default function TargetRules({
  project,
  instance,
  kind,
  saved,
  readOnly,
  setDirty,
}: {
  project: string;
  instance?: string;
  kind: 'API' | 'SSL';
  saved: RuleWorkspace;
  readOnly: boolean;
  setDirty: (dirty: boolean) => void;
}) {
  const client = useQueryClient();
  const ssl = kind === 'SSL';
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, select] = useState('');
  const [draft, setDraft] = useState<TargetRule>();
  const [panel, setPanel] = useState<'condition' | 'mail'>('condition');
  useEffect(() => {
    setDirty(!!draft);
    return () => setDirty(false);
  }, [draft, setDirty]);
  const rows = saved.targets.filter(
    (row) =>
      (filter === 'all' || row.enabled === (filter === 'on')) &&
      [row.name, row.id, row.sni_hostname].some((s) =>
        s?.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  const current =
    rows.find((r) => r.id === (draft?.id ?? selected)) ?? (draft ? undefined : rows[0]);
  const rule = draft ?? current;
  const save = useMutation({
    mutationFn: (body: TargetRule) => saveRuleWorkspace(project, kind, instance, body),
    onSuccess: (data) => {
      client.setQueryData(['rule-workspace', project, kind, instance], data);
      if (draft) select(draft.id);
      setDraft(undefined);
      setFilter('all');
    },
    onError: () =>
      void client.invalidateQueries({ queryKey: ['rule-workspace', project, kind, instance] }),
  });
  const locked = readOnly || save.isPending;
  // 편집 중 갱신된 규칙을 기존 초안으로 덮어쓰지 않도록 버전을 비교한다.
  const stale = draft && draft.revision !== current?.revision;
  const mailProblem = rule && mailError(rule.mail, rule.enabled ? rule.expiryDays : null);
  const valid = (n: number | null | undefined, max: number, min = 1) =>
    n == null || (Number.isInteger(n) && n >= min && n <= max);
  const invalidNumber =
    rule &&
    (!valid(rule.failures, 10) ||
      !valid(rule.slowCount, 10) ||
      !valid(rule.latencyMs, 600000) ||
      !valid(rule.expiryDays, 365, 0));
  const problem = invalidNumber
    ? '기준 범위를 확인하세요. 연속 횟수는 1~10회, 응답 시간은 1~600,000 ms, 만료 기준은 0~365일입니다.'
    : stale
      ? '대상이 변경되었습니다. 취소 후 다시 확인하세요.'
      : rule?.enabled && !condition(rule).length
        ? '등록 조건을 하나 이상 선택하세요.'
        : rule?.enabled && !current?.available
          ? '대상 점검이 중지되어 있습니다.'
          : mailProblem;
  function update(patch: Partial<TargetRule>) {
    if (!rule || locked) return;
    save.reset();
    const { id, revision, enabled, failures, expiryDays, latencyMs, slowCount, mail } = rule;
    setDraft({ id, revision, enabled, failures, expiryDays, latencyMs, slowCount, mail, ...patch });
  }
  function choose(id: string) {
    if (
      id === current?.id ||
      save.isPending ||
      (draft && !window.confirm('수정 중인 규칙을 취소하고 이동할까요?'))
    )
      return;
    setDraft(undefined);
    select(id);
    save.reset();
  }
  function number(
    key: 'failures' | 'latencyMs' | 'slowCount' | 'expiryDays',
    name: string,
    max: number,
  ) {
    return (
      <input
        type="number"
        aria-label={name}
        required
        disabled={locked || !rule?.enabled}
        min={key === 'expiryDays' ? 0 : 1}
        max={max}
        value={Number.isNaN(rule?.[key]) ? '' : (rule?.[key] ?? '')}
        onChange={(e) => update({ [key]: e.target.value === '' ? NaN : e.target.valueAsNumber })}
      />
    );
  }
  const notice = rule?.mail.find((r) => r.type === 'NOTICE')?.delay;
  const expiry = rule?.enabled ? rule.expiryDays : null;
  const due = current?.not_after ? Date.parse(current.not_after) : null;
  const names = Object.fromEntries(saved.targets.map((t) => [t.id, t.name]));
  return (
    <form
      className={ssl ? 'ir-form' : 'ir-form ir-api'}
      onSubmit={(event) => {
        event.preventDefault();
        if (!draft || locked) return;
        if (problem) {
          setPanel(mailProblem ? 'mail' : 'condition');
          return;
        }
        if (
          current?.enabled &&
          !draft.enabled &&
          !window.confirm('진행 중인 장애는 감시 중지로 종료됩니다. 저장할까요?')
        )
          return;
        save.mutate({ ...draft, mail: cleanMail(draft.mail) });
      }}
    >
      <section className="ir-editor">
        <div className="ir-heading">
          <h2>
            {ssl ? '인증서 대상' : 'API 점검 대상'} <small>{rows.length}</small>
          </h2>
          <Input
            allowClear
            prefix={!ssl && <SearchOutlined />}
            aria-label="대상 검색"
            placeholder={ssl ? '호스트 검색' : 'API 이름 검색'}
            value={search}
            disabled={!!draft}
            onChange={(e) => {
              setSearch(e.target.value);
              save.reset();
            }}
          />
          <Select
            aria-label="규칙 상태"
            value={filter}
            disabled={!!draft}
            onChange={(v) => {
              setFilter(v);
              save.reset();
            }}
            options={[
              { value: 'all', label: '전체 상태' },
              { value: 'on', label: '사용' },
              { value: 'off', label: '미사용' },
            ]}
          />
        </div>
        <div className="ir-scroll">
          <table aria-label={ssl ? '인증서 장애 규칙' : 'API 장애 규칙'}>
            <thead>
              <tr>
                <th>{ssl ? '호스트' : 'API 이름'}</th>
                <th>{ssl ? '남은 기간' : '최근 결과'}</th>
                <th>{ssl ? '등록 조건' : '장애 등록 조건'}</th>
                <th>{ssl ? '상태' : '메일 설정'}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-selected={current?.id === r.id} onClick={() => choose(r.id)}>
                  <th scope="row">
                    <button type="button" aria-pressed={current?.id === r.id}>
                      {r.name}
                      {ssl && r.port !== 443 ? ':' + r.port : ''}
                      {!ssl && (
                        <span className="ir-schedule">
                          {r.available && r.interval_seconds ? '자동 · ' : ''}
                          {schedule(r)}
                        </span>
                      )}
                    </button>
                  </th>
                  <td data-status={!ssl && r.available && r.checked_at ? r.status : undefined}>
                    {latest(r, ssl)}
                  </td>
                  <td>
                    {r.enabled
                      ? condition(r).map((v) => <div key={v}>{v}</div>)
                      : ssl
                        ? '—'
                        : '미사용'}
                  </td>
                  {ssl ? (
                    <td>
                      {r.enabled
                        ? '사용'
                        : r.mail.some((m) => m.type === 'NOTICE')
                          ? '안내만'
                          : '미사용'}
                    </td>
                  ) : (
                    <td data-configured={r.enabled && r.mail.length > 0}>{mailSummary(r)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <p className="ir-empty">
            {saved.targets.length
              ? '검색 결과가 없습니다.'
              : ssl
                ? '이 프로젝트에 등록된 인증서가 없습니다.'
                : '이 인스턴스에 등록된 API 점검이 없습니다.'}
          </p>
        )}
        {ssl && due && !invalidNumber && !mailProblem && (notice || expiry != null) ? (
          <section className="ir-changes">
            <div className="ir-heading">
              <h3>만료 일정</h3>
            </div>
            <div className="ir-dates">
              {(
                [
                  ['사전 안내', notice],
                  ['장애 등록', expiry],
                  ['만료일', 0],
                ] as const
              ).map(([label, days]) =>
                days == null ? null : (
                  <div key={label}>
                    <span>
                      {label}
                      {days > 0 ? ' · D−' + days : ''}
                    </span>
                    <strong>
                      {dateTime(new Date(due - days * 86400000).toISOString()).slice(0, 10)}
                    </strong>
                  </div>
                ),
              )}
            </div>
          </section>
        ) : null}
        <RuleHistory workspace={saved} names={names} />
      </section>
      {rule && (
        <section className="ir-detail">
          {ssl && (
            <RuleTabs
              label="규칙 설정"
              items={{ condition: '등록 조건', mail: '메일 발송' }}
              value={panel}
              select={setPanel}
            />
          )}
          <div className="ir-heading">
            <h2>{current?.name ?? rule.id}</h2>
            <label>
              규칙 사용{' '}
              <Switch
                size="small"
                aria-label="규칙 사용"
                disabled={locked || stale}
                checked={rule.enabled}
                onChange={(enabled) =>
                  update(
                    enabled || !invalidNumber
                      ? { enabled }
                      : {
                          enabled,
                          failures: null,
                          slowCount: null,
                          latencyMs: null,
                          expiryDays: null,
                        },
                  )
                }
              />
            </label>
          </div>
          {(!ssl || panel === 'condition') && (
            <>
              {current && (
                <dl className="ir-facts">
                  <div>
                    <dt>마지막 점검</dt>
                    <dd>{dateTime(current.checked_at)}</dd>
                  </div>
                  <div>
                    <dt>{ssl ? '만료일' : '응답 시간'}</dt>
                    <dd>
                      {ssl
                        ? current.not_after
                          ? dateTime(current.not_after).slice(0, 10)
                          : '—'
                        : current.duration_ms != null
                          ? current.duration_ms + ' ms'
                          : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>점검 주기</dt>
                    <dd>{schedule(current)}</dd>
                  </div>
                </dl>
              )}
              {ssl && current?.sni_hostname !== current?.name && (
                <p className="ir-help">SNI 호스트 {current?.sni_hostname}</p>
              )}
              {!ssl && (
                <h3 className="ir-section-title">
                  <BellOutlined /> 장애 등록 조건
                </h3>
              )}
              <div className="ir-condition">
                {ssl ? (
                  <div className="ir-line">
                    <Checkbox
                      disabled={locked || !rule.enabled}
                      checked={rule.expiryDays != null}
                      onChange={(e) => update({ expiryDays: e.target.checked ? 7 : null })}
                    >
                      인증서 만료
                    </Checkbox>
                    {rule.expiryDays != null && (
                      <span>만료 {number('expiryDays', '만료 기준 일수', 365)}일 전부터</span>
                    )}
                  </div>
                ) : null}
                <div className="ir-line">
                  <Checkbox
                    disabled={locked || !rule.enabled}
                    checked={rule.failures != null}
                    onChange={(e) => update({ failures: e.target.checked ? 2 : null })}
                  >
                    {ssl ? '인증서 검증 실패' : 'API 점검 실패'}
                  </Checkbox>
                  {rule.failures != null && (
                    <span>{number('failures', '연속 실패 횟수', 10)}회 연속</span>
                  )}
                </div>
                {!ssl && (
                  <div className="ir-line">
                    <Checkbox
                      disabled={locked || !rule.enabled}
                      checked={rule.latencyMs != null}
                      onChange={(e) =>
                        update({
                          latencyMs: e.target.checked ? 3000 : null,
                          slowCount: e.target.checked ? 2 : null,
                        })
                      }
                    >
                      응답 지연
                    </Checkbox>
                    {rule.latencyMs != null && (
                      <span>
                        {number('latencyMs', '응답 시간 기준', 600000)} ms 이상{' '}
                        {number('slowCount', '연속 지연 횟수', 10)}회 연속
                      </span>
                    )}
                  </div>
                )}
              </div>
              {ssl && !rule.enabled && (
                <p className="ir-help">규칙을 켜면 등록 조건을 선택할 수 있습니다.</p>
              )}
              {rule.enabled && condition(rule).length > 1 && (
                <p className="ir-help">선택한 조건 중 하나를 충족하면 장애로 등록합니다.</p>
              )}
              {!ssl && current?.available && !current.interval_seconds && (
                <p className="ir-help">수동 점검은 직접 실행할 때만 장애 여부를 판단합니다.</p>
              )}
            </>
          )}
          {!ssl && (
            <h3 className="ir-section-title">
              <MailOutlined /> 메일 발송
              <span className="ir-mail-summary">{mailSummary(rule)}</span>
            </h3>
          )}
          {(!ssl || panel === 'mail') && (
            <MailPanel
              workspace={saved}
              ssl={ssl}
              items={rule.mail}
              enabled={rule.enabled}
              locked={locked}
              change={(mail) => update({ mail })}
            />
          )}
          <footer aria-live="polite">
            <span>
              {readOnly
                ? '조회 전용'
                : (problem ??
                  (save.isError
                    ? '저장하지 못했습니다. 설정을 확인하세요.'
                    : !ssl && draft
                      ? '저장 전 변경사항이 있습니다.'
                      : save.isSuccess
                        ? '저장했습니다.'
                        : ''))}
            </span>
            {!readOnly && (
              <>
                <Button
                  disabled={!draft || locked}
                  onClick={() => {
                    setDraft(undefined);
                    save.reset();
                  }}
                >
                  취소
                </Button>
                <Button
                  htmlType="submit"
                  intent="primary"
                  loading={save.isPending}
                  disabled={!draft || !!stale}
                >
                  저장
                </Button>
              </>
            )}
          </footer>
        </section>
      )}
    </form>
  );
}
