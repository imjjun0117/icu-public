import { Select, Switch } from '../../../components/ui';
import type { InstanceUpdate } from '../../../generated';
import { LabeledField, NumberInput } from '../forms';

export function CollectorFields({
  value,
  version,
  onChange,
}: {
  value: Pick<
    InstanceUpdate,
    'collectorRuntime' | 'dbCheckEnabled' | 'dbCheckMinutes' | 'dbTimeoutSeconds'
  >;
  version?: string | null;
  onChange: (patch: Partial<typeof value>) => void;
}) {
  const legacy = version?.startsWith('0.');
  const enabled = !legacy && (value.dbCheckEnabled ?? true);
  return (
    <div className="collector-fields">
      <LabeledField
        id="collector-runtime"
        label="실행 환경"
        help={version ? 'Collector ' + version : undefined}
      >
        <Select
          id="collector-runtime"
          aria-label="실행 환경"
          value={value.collectorRuntime ?? 'LEGACY'}
          options={[
            { value: 'LEGACY', label: 'Spring Legacy' },
            { value: 'BOOT2', label: 'Spring Boot 2.x' },
            { value: 'BOOT3', label: 'Spring Boot 3.x 이상' },
          ]}
          onChange={(collectorRuntime) => onChange({ collectorRuntime })}
        />
      </LabeledField>
      <LabeledField
        id="db-check"
        label="DB 연결 확인"
        help={
          legacy
            ? 'Collector 1.0.0부터 지원합니다.'
            : enabled
              ? '모든 연결 풀에 적용됩니다.'
              : '풀 사용량은 계속 수집합니다.'
        }
      >
        <Switch
          id="db-check"
          aria-label="DB 연결 확인"
          disabled={legacy}
          checked={enabled}
          onChange={(dbCheckEnabled) => onChange({ dbCheckEnabled })}
        />
      </LabeledField>
      {enabled && (
        <>
          <NumberInput
            id="db-interval"
            label="확인 주기(분)"
            min={1}
            max={1440}
            value={value.dbCheckMinutes ?? 1}
            onChange={(dbCheckMinutes) => onChange({ dbCheckMinutes })}
          />
          <NumberInput
            id="db-timeout"
            label="제한 시간(초)"
            min={1}
            max={30}
            value={value.dbTimeoutSeconds ?? 3}
            onChange={(dbTimeoutSeconds) => onChange({ dbTimeoutSeconds })}
          />
        </>
      )}
    </div>
  );
}
