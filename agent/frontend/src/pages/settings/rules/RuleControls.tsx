import { useState } from 'react';
import { TabButton, Input, PageNavigation, Select, Switch } from '../../../components/ui';
import { RuleMail, type RuleWorkspace } from '../../../generated';

export function RuleTabs<T extends string>({
  label,
  items,
  value,
  select,
}: {
  label: string;
  items: Record<T, string>;
  value: T;
  select: (key: T) => void;
}) {
  return (
    <div className="ir-tabs" role="group" aria-label={label}>
      {(Object.keys(items) as T[]).map((key) => (
        <TabButton key={key} aria-pressed={value === key} onClick={() => select(key)}>
          {items[key]}
        </TabButton>
      ))}
    </div>
  );
}

export function RuleHistory({
  workspace,
  names,
}: {
  workspace?: RuleWorkspace;
  names: Record<string, string>;
}) {
  const [page, setPage] = useState(1);
  const rows = workspace?.changes ?? [];
  if (!rows.length) return null;
  const pages = Math.ceil(rows.length / 3);
  const start = (Math.min(page, pages) - 1) * 3;
  return (
    <section className="ir-changes">
      <div className="ir-heading">
        <h3>최근 변경 이력</h3>
        {pages > 1 && (
          <PageNavigation label="규칙 변경 이력" page={page} pageCount={pages} onChange={setPage} />
        )}
      </div>
      {rows.slice(start, start + 3).map((r, i) => (
        <div key={i} className="ir-line">
          <time>{dateTime(r.occurred_at)}</time>
          <span>{names[r.id] ?? r.id}</span>
          <span>{r.enabled === 'true' ? '사용' : '미사용'}</span>
          <span>{r.actor}</span>
        </div>
      ))}
    </section>
  );
}

export function dateTime(value?: string | null) {
  return value
    ? new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16)
    : '미점검';
}

const titles = {
  OPEN: '장애 발생',
  REMINDER: '미처리 재알림',
  RECOVERY: '정상 복구',
  NOTICE: '만료 사전 안내',
};
const { NOTICE, OPEN, REMINDER, RECOVERY } = RuleMail.type;

export function mailError(items: RuleMail[] = [], expiry?: number | null) {
  for (const row of items) {
    const label = titles[row.type];
    if (
      (!row.managers && !row.addresses.length) ||
      row.addresses.length > 10 ||
      row.addresses.some((a) => !/^\S+@[^\s@]+\.[^\s@]+$/.test(a.trim()) || a.length > 254)
    )
      return label + ' 수신자 이메일을 확인하세요. 최대 10개까지 입력할 수 있습니다.';
    if (row.type === NOTICE || row.type === REMINDER) {
      const max = row.type === NOTICE ? 365 : 1440;
      if (!row.delay || !Number.isInteger(row.delay) || row.delay < 1 || row.delay > max)
        return label + ' 기준은 1~' + max + ' 사이의 정수로 입력하세요.';
      if (row.type === NOTICE && expiry != null && row.delay <= expiry)
        return '사전 안내는 장애 등록일보다 앞서야 합니다.';
    }
  }
}

export function cleanMail(items: RuleMail[]) {
  return items.map((r) => ({
    ...r,
    addresses: [...new Set(r.addresses.map((a) => a.trim().toLowerCase()))],
  }));
}

export function MailPanel({
  workspace,
  enabled,
  items = [],
  change,
  locked,
  ssl = false,
}: {
  workspace?: RuleWorkspace;
  enabled: boolean;
  items?: RuleMail[];
  change: (items: RuleMail[]) => void;
  locked: boolean;
  ssl?: boolean;
}) {
  const needsManager = items.some((r) => r.managers && (enabled || r.type === NOTICE));
  return (
    <div className="ir-mail">
      {(ssl ? [NOTICE, OPEN, REMINDER, RECOVERY] : [OPEN, REMINDER, RECOVERY]).map((type) => {
        const row = items.find((item) => item.type === type);
        const title = titles[type];
        const blocked = !enabled && type !== NOTICE && !row;
        const inactive = locked || blocked || !row;
        const update = (patch: Partial<RuleMail>) =>
          change(items.map((item) => (item.type === type ? { ...item, ...patch } : item)));
        const mode =
          !row || (row.managers && !row.addresses.length)
            ? 'team'
            : !row.managers
              ? 'direct'
              : 'both';
        return (
          <div key={type} className="ir-mail-row">
            <div className="ir-line">
              <strong>{title}</strong>
              {type === OPEN ? (
                '등록 즉시 1회'
              ) : type === RECOVERY ? (
                '복구 시 1회'
              ) : (
                <label>
                  {type === NOTICE ? '만료' : '발생'}{' '}
                  <input
                    aria-label={title + ' 기준'}
                    type="number"
                    min={1}
                    max={type === NOTICE ? 365 : 1440}
                    disabled={inactive}
                    value={row ? row.delay || '' : 30}
                    onChange={(e) => update({ delay: Number(e.target.value) })}
                  />
                  {type === NOTICE ? '일 전' : '분 후'} 1회
                </label>
              )}
              <Switch
                size="small"
                aria-label={title + ' 메일'}
                checked={!!row}
                disabled={locked || blocked}
                onChange={(on) =>
                  change(
                    on
                      ? [
                          ...items,
                          {
                            type,
                            managers: true,
                            addresses: [],
                            delay: type === NOTICE || type === REMINDER ? 30 : null,
                          },
                        ]
                      : items.filter((v) => v.type !== type),
                  )
                }
              />
            </div>
            {row && !blocked && (
              <div className="ir-address">
                <Select
                  aria-label={title + ' 수신자'}
                  value={mode}
                  disabled={inactive}
                  options={[
                    { value: 'team', label: '프로젝트 담당자' },
                    { value: 'direct', label: '직접 입력' },
                    { value: 'both', label: '프로젝트 담당자 + 직접 입력' },
                  ]}
                  onChange={(v) =>
                    update({
                      managers: v !== 'direct',
                      addresses: v === 'team' ? [] : row.addresses.length ? row.addresses : [''],
                    })
                  }
                />
                {mode !== 'team' && (
                  <Input
                    aria-label={title + ' 이메일'}
                    disabled={inactive}
                    placeholder="이메일 주소 입력 (쉼표로 구분, 최대 10개)"
                    value={row.addresses.join(',')}
                    onChange={(e) => update({ addresses: e.target.value.split(',') })}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}
      <div className="ir-help" role="status">
        {!enabled && (
          <p>
            {ssl
              ? '규칙이 꺼져 있어 만료 사전 안내만 발송됩니다.'
              : '규칙을 켜면 메일 발송 시점과 수신자를 선택할 수 있습니다.'}
          </p>
        )}
        {!workspace
          ? '발송 환경을 확인할 수 없습니다.'
          : !workspace.smtpEnabled
            ? 'SMTP 설정이 꺼져 있어 메일이 발송되지 않습니다.'
            : needsManager && workspace.managerCount === 0
              ? '메일을 받을 프로젝트 담당자가 없습니다. 수신자를 직접 입력하세요.'
              : needsManager
                ? '프로젝트 담당자 ' +
                  workspace.managerCount +
                  '명 · 중복 주소는 한 번만 발송합니다.'
                : ''}
      </div>
    </div>
  );
}
