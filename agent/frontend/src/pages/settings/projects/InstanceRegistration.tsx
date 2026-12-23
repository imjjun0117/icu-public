import { CollectorFields } from './CollectorFields';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Input, Switch } from '../../../components/ui';
import { createInstance } from '../../../api';
import type { InstanceWrite } from '../../../generated';
import { BooleanSelect, LabeledField, NumberInput, SecretInput, SettingsDialog } from '../forms';
import { useInvalidateMutation } from '../useInvalidateMutation';
import {
  MAX_POLL_INTERVAL_SECONDS,
  emptyInstance,
  identifier,
  validateInstance,
} from '../validation';

export function InstanceRegistration({
  projectId,
  onClose,
  onCreated,
  step = false,
}: {
  projectId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
  step?: boolean;
}) {
  const client = useQueryClient();
  const [value, setValue] = useState<InstanceWrite>(emptyInstance());
  const [validation, setValidation] = useState<string>();
  const create = useInvalidateMutation(
    () => createInstance(projectId, value),
    ['instances', projectId],
    () => {
      void client.invalidateQueries({ queryKey: ['projects'] });
      void client.invalidateQueries({ queryKey: ['audit'] });
      onCreated(value.instanceId);
    },
  );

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
    <SettingsDialog
      wide
      id="create-instance"
      title={step ? '2 / 3 · 인스턴스 등록' : '인스턴스 등록'}
      cancelLabel={step ? '나중에 등록' : undefined}
      submitLabel="등록"
      submitAriaLabel="인스턴스 등록 확인"
      isOpen
      isPending={create.isPending}
      onClose={onClose}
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
        placeholder="5초 이상"
        min={5}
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
        help="이 인스턴스의 API 자동 실행을 허용합니다. 개별 주기는 점검 현황에서 설정합니다."
        onChange={(apiChecksEnabled) => setValue({ ...value, apiChecksEnabled })}
      />
      <BooleanSelect
        id="create-instance-enabled"
        label="인스턴스 사용 여부"
        value={value.enabled}
        trueLabel="사용"
        falseLabel="중지"
        help="등록 후 인스턴스를 열어 수집을 시작할 수 있습니다."
        onChange={(enabled) => setValue({ ...value, enabled })}
      />
      <LabeledField id="create-xlog" label="XLog 수집">
        <Switch
          id="create-xlog"
          aria-label="XLog 수집"
          checked={value.xlogEnabled ?? false}
          onChange={(xlogEnabled) => setValue({ ...value, xlogEnabled })}
        />
      </LabeledField>
      <CollectorFields value={value} onChange={(patch) => setValue({ ...value, ...patch })} />
      <p className="monitor-form-note">
        {projectId}에 등록합니다. 토큰은 저장 후 다시 표시하지 않습니다.
      </p>
    </SettingsDialog>
  );
}
