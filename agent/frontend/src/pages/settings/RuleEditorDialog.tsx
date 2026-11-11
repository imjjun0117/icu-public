import { TextButton, Button, Input, Select } from '../../components/ui';

// 기존 임계치 저장 흐름에 장애 규칙 등록·수정·삭제 시안 연결
import { CheckOutlined, CloseOutlined } from '@ant-design/icons';
import { Alert, Modal, theme } from 'antd';
import { useEffect, type ReactNode } from 'react';
import type {
  InstanceThresholdMetric,
  InstanceThresholdMetricKey,
  InstanceThresholdSettings,
} from '../../generated';
import { usePermissions } from '../../components/PermissionContext';
import { Failure } from '../../components/QueryState';
import { monitoringCssVariables } from '../../theme';
import { LabeledField, MutationError, ValidationAlert } from './forms';
import { descriptions, type ThresholdDraft } from './thresholdPresentation';
import './rules.css';

type Props = {
  draft?: ThresholdDraft;
  removing?: InstanceThresholdMetric;
  settings: InstanceThresholdSettings;
  scopeFields?: ReactNode;
  availableMetrics: Array<{ value: InstanceThresholdMetricKey; label: string }>;
  certificateTargets: Array<{ id: number; label: string }>;
  certificatesLoading: boolean;
  certificatesFailed: boolean;
  pending: boolean;
  validation?: string;
  failed: boolean;
  onChange: (draft: ThresholdDraft) => void;
  onClose: () => void;
  onSubmit: () => void;
  onRemove: () => void;
};

export default function RuleEditorDialog({
  draft,
  removing,
  settings,
  scopeFields,
  availableMetrics,
  certificateTargets,
  certificatesLoading,
  certificatesFailed,
  pending,
  validation,
  failed,
  onChange,
  onClose,
  onSubmit,
  onRemove,
}: Props) {
  const { canWrite } = usePermissions();
  const { token } = theme.useToken();
  useEffect(() => {
    if (validation || failed) {
      document
        .querySelector('#rule-dialog-form [role="alert"]')
        ?.scrollIntoView({ block: 'nearest' });
    }
  }, [validation, failed]);
  if (!draft && !removing) {
    return null;
  }
  const deleting = Boolean(removing);
  const title = deleting
    ? '규칙을 삭제할까요?'
    : draft?.originalKey
      ? '장애 규칙 수정'
      : '장애 규칙 등록';
  const description = draft?.metricKey ? descriptions[draft.metricKey] : undefined;
  const certificate = draft?.metricKey === 'CERTIFICATE_DAYS';
  const alternative = availableMetrics.find(
    (item) => item.value === (certificate ? 'SYSTEM_CPU' : 'CERTIFICATE_DAYS'),
  );
  const close = () => {
    if (!pending) {
      onClose();
    }
  };
  const switchMetric = (metricKey: InstanceThresholdMetricKey | '') => {
    if (draft) {
      onChange({ ...draft, metricKey, warning: '', critical: '', certificateTargetId: undefined });
    }
  };
  const submitLabel = deleting ? '삭제' : draft?.originalKey ? '규칙 저장' : '규칙 등록';

  return (
    <Modal
      open
      centered
      destroyOnHidden
      transitionName=""
      maskTransitionName=""
      mask={{ closable: false }}
      styles={{ mask: { background: 'rgba(0, 0, 0, 0.48)' } }}
      width={deleting ? 480 : 960}
      className={`rule-dialog ${deleting ? 'rule-delete-dialog' : 'rule-editor-dialog'}`}
      style={monitoringCssVariables(token)}
      classNames={{ wrapper: 'rule-dialog-wrap' }}
      aria-labelledby="rule-dialog-title"
      aria-describedby={deleting ? undefined : 'rule-dialog-description'}
      title={
        <div className="rule-dialog-heading">
          <h2 id="rule-dialog-title">{title}</h2>
          {!deleting && (
            <p id="rule-dialog-description" aria-hidden="true">
              적용 범위, 판정 기준과 알림 방식을 설정합니다.
            </p>
          )}
        </div>
      }
      closeIcon={<CloseOutlined />}
      closable={{ disabled: pending }}
      keyboard={!pending}
      onCancel={close}
      footer={
        <div className="rule-dialog-footer">
          {!deleting && (
            <p>
              판정 기준과 수신 이메일을 저장합니다. 실제 이메일 발송은 아직 연결되지 않았습니다.
            </p>
          )}
          <div className="rule-dialog-actions">
            <Button disabled={pending} onClick={close}>
              취소
            </Button>
            {canWrite && (
              <Button
                type={deleting ? 'default' : 'primary'}
                danger={deleting}
                htmlType="submit"
                aria-label={submitLabel}
                form="rule-dialog-form"
                loading={pending}
                disabled={pending}
              >
                {submitLabel}
              </Button>
            )}
          </div>
        </div>
      }
    >
      <form
        id="rule-dialog-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (canWrite && !pending) {
            if (deleting) {
              onRemove();
            } else {
              onSubmit();
            }
          }
        }}
      >
        <fieldset className="rule-editor-inputs" disabled={pending || !canWrite}>
          {removing ? (
            <div className="rule-delete-content">
              <p>
                {descriptions[removing.metricKey].name} · {settings.instanceName}
              </p>
              <p>
                등록한 인스턴스 기준과 수신 이메일이 제거됩니다.
                <br />
                미등록 항목은 기존 기준으로 판정됩니다.
              </p>
              <p>삭제 후에는 이 규칙을 다시 등록할 수 있습니다.</p>
            </div>
          ) : (
            draft && (
              <>
                <section
                  className="rule-editor-section rule-editor-scope"
                  aria-labelledby="rule-scope-heading"
                >
                  <div className="rule-editor-section-title">
                    <h3 id="rule-scope-heading">01 · 적용 범위</h3>
                    {alternative && (
                      <TextButton
                        type="button"
                        className="rule-editor-switch"
                        onClick={() => switchMetric(alternative.value)}
                      >
                        {certificate ? 'CPU' : 'SSL'} 입력 보기 ↗
                      </TextButton>
                    )}
                  </div>
                  <div className="rule-editor-fields">
                    {scopeFields}
                    {certificate ? (
                      <LabeledField id="threshold-certificate" label="인증서 대상">
                        <Select
                          id="threshold-certificate"
                          aria-label="인증서 대상"
                          value={String(draft.certificateTargetId ?? '')}
                          disabled={certificatesLoading || certificatesFailed}
                          onChange={(id) =>
                            onChange({ ...draft, certificateTargetId: id ? Number(id) : undefined })
                          }
                          options={[
                            { value: '', label: '인증서 선택' },
                            ...certificateTargets.map((target) => ({
                              value: String(target.id),
                              label: target.label,
                            })),
                          ]}
                        />
                      </LabeledField>
                    ) : (
                      <LabeledField id="rule-name" label="규칙 이름">
                        <Input
                          id="rule-name"
                          readOnly
                          value={description?.name ?? '측정 항목을 선택하세요'}
                          aria-describedby="rule-name-note"
                        />
                      </LabeledField>
                    )}
                    <LabeledField id="threshold-metric" label="측정 항목">
                      <Select
                        id="threshold-metric"
                        aria-label="항목"
                        value={draft.metricKey}
                        onChange={switchMetric}
                        options={[{ value: '', label: '항목 선택' }, ...availableMetrics]}
                      />
                    </LabeledField>
                  </div>
                  <p className="rule-editor-help" id="rule-name-note">
                    프로젝트는 상단에서 선택합니다. 규칙 이름은 측정 항목으로 자동 지정됩니다. 같은
                    인스턴스·항목은 중복 등록할 수 없습니다.
                  </p>
                  {certificate && certificatesFailed && (
                    <Failure message="인증서 대상을 불러오지 못했습니다." />
                  )}
                  {certificate &&
                    !certificatesLoading &&
                    !certificatesFailed &&
                    !certificateTargets.length && (
                      <Alert
                        type="info"
                        title="선택 가능한 인증서가 없습니다. 인증서 대상 관리에서 먼저 등록해 주세요."
                      />
                    )}
                </section>
                <section className="rule-editor-section" aria-labelledby="rule-evaluation-heading">
                  <div className="rule-editor-section-title">
                    <h3 id="rule-evaluation-heading">02 · 장애 판정</h3>
                  </div>
                  <div className="rule-editor-fields">
                    <LabeledField id="threshold-compare" label="비교 방식">
                      <Select
                        id="threshold-compare"
                        disabled
                        value={certificate ? 'below' : 'above'}
                        options={[
                          { value: 'below', label: '이하 (≤)' },
                          { value: 'above', label: '이상 (≥)' },
                        ]}
                      />
                    </LabeledField>
                    <LabeledField id="threshold-duration" label="판정 시점">
                      <Select
                        id="threshold-duration"
                        disabled
                        value="immediate"
                        options={[{ value: 'immediate', label: '즉시 판정' }]}
                      />
                    </LabeledField>
                    <LabeledField
                      id="threshold-warning"
                      label={`경고 기준 (${description?.unit ?? '%'})`}
                    >
                      <Input
                        id="threshold-warning"
                        aria-label="경고 기준"
                        type="number"
                        min="0"
                        max={description?.unit === '%' ? 100 : undefined}
                        step={certificate ? '1' : 'any'}
                        required
                        disabled={!draft.metricKey}
                        value={draft.warning}
                        onChange={(event) => onChange({ ...draft, warning: event.target.value })}
                      />
                    </LabeledField>
                    <LabeledField
                      id="threshold-critical"
                      label={`위험 기준 (${description?.unit ?? '%'})`}
                    >
                      <Input
                        id="threshold-critical"
                        aria-label="위험 기준"
                        type="number"
                        min="0"
                        max={description?.unit === '%' ? 100 : undefined}
                        step={certificate ? '1' : 'any'}
                        required
                        disabled={!draft.metricKey}
                        value={draft.critical}
                        onChange={(event) => onChange({ ...draft, critical: event.target.value })}
                      />
                    </LabeledField>
                  </div>
                  <p className="rule-editor-help">
                    {certificate
                      ? '0 이상의 정수로 입력합니다. 경고 일수는 위험 일수 이상이어야 합니다.'
                      : `${description?.help ?? '측정 항목을 선택하세요.'} · 경고값은 위험값 이하로 입력합니다.`}{' '}
                    지속 시간 조건은 아직 지원하지 않습니다.
                  </p>
                </section>
                <section
                  className="rule-editor-section rule-editor-notifications"
                  aria-labelledby="rule-notification-heading"
                >
                  <div className="rule-editor-section-title">
                    <h3 id="rule-notification-heading">03 · 알림</h3>
                  </div>
                  <p className="rule-notification-label">알림 방식</p>
                  <div className="rule-editor-fields rule-notification-options">
                    {['장애 목록에 표시', '수신 이메일 저장'].map((label) => (
                      <div className="rule-notification-option" key={label}>
                        <span aria-hidden="true">
                          <CheckOutlined />
                        </span>
                        {label}
                      </div>
                    ))}
                  </div>
                  <LabeledField id="threshold-emails" label="수신 이메일">
                    <Input
                      id="threshold-emails"
                      aria-label="알림 이메일"
                      value={draft.emails}
                      maxLength={2550}
                      onChange={(event) => onChange({ ...draft, emails: event.target.value })}
                    />
                  </LabeledField>
                  <p className="rule-editor-help">
                    쉼표로 구분해 최대 10개를 등록합니다. 수신자 저장과 달리 메일 발송은 현재 미연결
                    상태입니다.
                  </p>
                  <div className="rule-editor-fields rule-notification-repeat">
                    <LabeledField id="threshold-repeat" label="재알림">
                      <Select
                        id="threshold-repeat"
                        disabled
                        value="off"
                        options={[{ value: 'off', label: '반복하지 않음 · 미지원' }]}
                      />
                    </LabeledField>
                    <LabeledField id="threshold-recovery" label="복구 알림">
                      <Select
                        id="threshold-recovery"
                        disabled
                        value="off"
                        options={[{ value: 'off', label: '보내지 않음 · 미지원' }]}
                      />
                    </LabeledField>
                  </div>
                </section>
              </>
            )
          )}
        </fieldset>
        <ValidationAlert message={validation} />
        <MutationError failed={failed} />
      </form>
    </Modal>
  );
}
