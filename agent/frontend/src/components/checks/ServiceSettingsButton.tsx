import { Button, Checkbox, Form, Input, Select } from '../ui';
// 서비스 지표 조회 설정 변경
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ProForm } from '@ant-design/pro-components';
import { Alert, Collapse, Flex, Modal } from 'antd';
import { saveServiceProfile, type ApiCheck } from '../../api';
import { ServiceField, type ServiceProfile } from '../../generated';
import { usePermissions } from '../PermissionContext';
import './ApiSettingsDialog.css';

const freshField = (key: string): ServiceField => ({
  key,
  label: '잔여량',
  source: ServiceField.source.DETAILS,
  path: '$.balance',
  kind: ServiceField.kind.NUMBER,
  unit: '',
  direction: ServiceField.direction.LOW,
  required: true,
});
const pathPattern = /^\$(?:\.[A-Za-z_][A-Za-z0-9_-]*|\[[0-9]{1,5}\]){1,12}$/;

export default function ServiceSettingsButton({ check }: { check: ApiCheck }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ServiceProfile>({
    title: check.name,
    description: '',
    dashboard: true,
    fields: [freshField('field_1')],
  });
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState(false);
  const { canWrite } = usePermissions();
  const client = useQueryClient();
  const valid =
    draft.title.trim().length > 0 &&
    draft.title.length <= 120 &&
    draft.fields.length > 0 &&
    draft.fields.length <= 16 &&
    draft.fields.every(
      (field) =>
        field.label.trim() &&
        field.label.length <= 120 &&
        pathPattern.test(field.path) &&
        (field.unit?.length ?? 0) <= 16 &&
        [field.warning, field.critical].every((value) => value == null || Number.isFinite(value)) &&
        (field.warning == null ||
          field.critical == null ||
          (field.direction === 'HIGH'
            ? field.critical >= field.warning
            : field.critical <= field.warning)),
    );
  const save = useMutation({
    mutationFn: (profile: ServiceProfile | null) => saveServiceProfile(check, profile),
    onSuccess: async () => {
      setOpen(false);
      await Promise.all(
        ['api-checks', 'dashboard'].map((key) => client.invalidateQueries({ queryKey: [key] })),
      );
    },
  });
  function edit() {
    setDraft(
      structuredClone(
        check.service_profile ?? {
          title: check.name,
          description: '',
          dashboard: true,
          fields: [freshField('field_1')],
        },
      ),
    );
    setJsonDraft('');
    setJsonError(false);
    save.reset();
    setOpen(true);
  }
  function change(index: number, values: Partial<ServiceField>) {
    setDraft((previous) => ({
      ...previous,
      fields: previous.fields.map((field, fieldIndex) =>
        fieldIndex === index ? { ...field, ...values } : field,
      ),
    }));
  }
  function add() {
    let number = 1;
    while (draft.fields.some((field) => field.key === `field_${number}`)) {
      number++;
    }
    setDraft({ ...draft, fields: [...draft.fields, freshField(`field_${number}`)] });
  }
  function loadJson() {
    try {
      const value = JSON.parse(jsonDraft) as ServiceProfile;
      if (
        !value ||
        typeof value.title !== 'string' ||
        typeof value.dashboard !== 'boolean' ||
        !Array.isArray(value.fields) ||
        value.fields.length < 1 ||
        value.fields.length > 16 ||
        value.fields.some(
          (field) =>
            !field ||
            typeof field.label !== 'string' ||
            typeof field.key !== 'string' ||
            typeof field.path !== 'string' ||
            !['NUMBER', 'TEXT', 'BOOLEAN'].includes(field.kind) ||
            !['DETAILS', 'RESPONSE_JSON'].includes(field.source),
        )
      ) {
        throw new Error();
      }
      setDraft(value);
      setJsonError(false);
    } catch {
      setJsonError(true);
    }
  }
  return (
    <>
      {canWrite && (
        <Button onClick={edit} aria-label={`${check.name} 서비스 표시 설정`}>
          서비스 표시 설정
        </Button>
      )}
      <Modal
        open={open}
        title="서비스 표시 설정"
        centered
        data-density="compact"
        rootClassName="api-settings-dialog"
        width={680}
        closable={false}
        footer={null}
        mask={{ closable: false }}
        destroyOnHidden
        transitionName=""
        maskTransitionName=""
        onCancel={() => {
          if (!save.isPending) {
            setOpen(false);
          }
        }}
      >
        <ProForm
          layout="vertical"
          submitter={false}
          onFinish={async () => {
            if (valid && !save.isPending) {
              save.mutate(draft);
            }
            return true;
          }}
        >
          <div className="settings-scroll">
            <p className="settings-context">
              {check.project_name ?? check.project_id} / {check.instance_name ?? check.instance_id}{' '}
              · {check.name}
            </p>

            <div className="service-field-grid">
              <Form.Item htmlFor="service-title" label="서비스명">
                <Input
                  id="service-title"
                  placeholder="예: 메시지 잔여량"
                  value={draft.title}
                  maxLength={120}
                  disabled={save.isPending}
                  onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                />
              </Form.Item>
              <Form.Item htmlFor="service-dashboard" label="표시 위치">
                <Select
                  id="service-dashboard"
                  value={String(draft.dashboard)}
                  disabled={save.isPending}
                  onChange={(value) => setDraft({ ...draft, dashboard: value === 'true' })}
                  options={[
                    { value: 'true', label: '종합 현황 및 API 모니터링' },
                    { value: 'false', label: 'API 모니터링만' },
                  ]}
                />
              </Form.Item>
            </div>
            <Form.Item htmlFor="service-description" label="설명 (선택)">
              <Input
                id="service-description"
                placeholder="서비스에 표시할 설명"
                value={draft.description ?? ''}
                maxLength={500}
                disabled={save.isPending}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
              />
            </Form.Item>

            <div className="service-section">
              <strong>표시 항목</strong>
              <Button disabled={save.isPending || draft.fields.length >= 16} onClick={add}>
                항목 추가
              </Button>
            </div>
            <p className="service-note">
              수집한 값의 표시 기준입니다. 장애 등록에는 영향을 주지 않습니다.
            </p>
            {draft.fields.map((field, index) => (
              <section
                key={field.key}
                className="service-field"
                aria-label={`표시 항목 ${index + 1}`}
              >
                <Flex justify="space-between" align="center">
                  <strong>항목 {index + 1}</strong>
                  <Button
                    intent="dangerText"
                    size="small"
                    aria-label={`항목 ${index + 1} 삭제`}
                    disabled={save.isPending || draft.fields.length === 1}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        fields: draft.fields.filter((_, fieldIndex) => fieldIndex !== index),
                      })
                    }
                  >
                    삭제
                  </Button>
                </Flex>
                <div className="service-field-grid">
                  <Form.Item htmlFor={`service-label-${index}`} label="항목명">
                    <Input
                      id={`service-label-${index}`}
                      placeholder="예: SMS 잔여 건수"
                      value={field.label}
                      maxLength={120}
                      disabled={save.isPending}
                      onChange={(event) => change(index, { label: event.target.value })}
                    />
                  </Form.Item>
                  <Form.Item htmlFor={`service-kind-${index}`} label="값 종류">
                    <Select
                      id={`service-kind-${index}`}
                      value={field.kind}
                      disabled={save.isPending}
                      onChange={(kind) =>
                        change(index, {
                          kind: kind as ServiceField.kind,
                          ...(kind !== 'NUMBER' ? { warning: null, critical: null } : {}),
                        })
                      }
                      options={[
                        { value: 'NUMBER', label: '숫자' },
                        { value: 'TEXT', label: '문자' },
                        { value: 'BOOLEAN', label: '예 / 아니요' },
                      ]}
                    />
                  </Form.Item>
                  <Form.Item htmlFor={`service-source-${index}`} label="값을 읽을 곳">
                    <Select
                      id={`service-source-${index}`}
                      value={field.source}
                      disabled={save.isPending}
                      onChange={(source) =>
                        change(index, { source: source as ServiceField.source })
                      }
                      options={[
                        { value: 'DETAILS', label: 'SDK 수집 결과' },
                        { value: 'RESPONSE_JSON', label: 'API JSON 응답' },
                      ]}
                    />
                  </Form.Item>
                  <Form.Item htmlFor={`service-path-${index}`} label="응답 항목 경로">
                    <Input
                      id={`service-path-${index}`}
                      placeholder="예: $.balance, $.data.remaining"
                      value={field.path}
                      disabled={save.isPending}
                      onChange={(event) => change(index, { path: event.target.value })}
                    />
                  </Form.Item>
                </div>
                <div className="service-field-grid service-criteria">
                  <Form.Item htmlFor={`service-unit-${index}`} label="단위">
                    <Input
                      id={`service-unit-${index}`}
                      value={field.unit ?? ''}
                      maxLength={16}
                      placeholder="P, 원, 건, 회, %"
                      disabled={save.isPending}
                      onChange={(event) => change(index, { unit: event.target.value })}
                    />
                  </Form.Item>
                  {field.kind === 'NUMBER' && (
                    <>
                      <Form.Item htmlFor={`service-direction-${index}`} label="기준 방향">
                        <Select
                          id={`service-direction-${index}`}
                          value={field.direction ?? 'LOW'}
                          disabled={save.isPending}
                          onChange={(direction) =>
                            change(index, { direction: direction as ServiceField.direction })
                          }
                          options={[
                            { value: 'LOW', label: '기준 이하' },
                            { value: 'HIGH', label: '기준 이상' },
                          ]}
                        />
                      </Form.Item>
                      <Form.Item htmlFor={`service-warning-${index}`} label="경고 기준(선택)">
                        <Input
                          id={`service-warning-${index}`}
                          placeholder="미설정"
                          type="number"
                          step="any"
                          value={field.warning ?? ''}
                          disabled={save.isPending}
                          onChange={(event) =>
                            change(index, {
                              warning:
                                event.target.value === '' ? null : Number(event.target.value),
                            })
                          }
                        />
                      </Form.Item>
                      <Form.Item htmlFor={`service-critical-${index}`} label="위험 기준(선택)">
                        <Input
                          id={`service-critical-${index}`}
                          placeholder="미설정"
                          type="number"
                          step="any"
                          value={field.critical ?? ''}
                          disabled={save.isPending}
                          onChange={(event) =>
                            change(index, {
                              critical:
                                event.target.value === '' ? null : Number(event.target.value),
                            })
                          }
                        />
                      </Form.Item>
                    </>
                  )}
                </div>
                <Flex justify="space-between" align="center" gap="small" wrap>
                  <Checkbox
                    checked={field.required ?? false}
                    disabled={save.isPending}
                    onChange={(event) => change(index, { required: event.target.checked })}
                  >
                    필수 항목으로 지정 (미수집 시 미확인 표시)
                  </Checkbox>
                </Flex>
              </section>
            ))}
            <Collapse
              ghost
              items={[
                {
                  key: 'json',
                  label: '설정 JSON · 다른 프로젝트에 재사용',
                  children: (
                    <>
                      <p className="service-balance-note">
                        설정을 복사해 다른 API의 서비스 설정에 붙여 넣을 수 있습니다. 값 표시 조건과
                        코드별 이름도 JSON으로 설정할 수 있습니다.
                      </p>
                      <Button onClick={() => setJsonDraft(JSON.stringify(draft, null, 2))}>
                        JSON 보기
                      </Button>
                      <Form.Item label="서비스 설정 JSON" htmlFor="service-profile-json">
                        <Input.TextArea
                          id="service-profile-json"
                          value={jsonDraft}
                          maxLength={16000}
                          disabled={save.isPending}
                          onChange={(event) => setJsonDraft(event.target.value)}
                        />
                      </Form.Item>
                      <Button disabled={!jsonDraft || save.isPending} onClick={loadJson}>
                        붙여 넣은 JSON 적용
                      </Button>
                      {jsonError && <Alert type="error" title="서비스 설정 JSON을 확인하세요." />}
                    </>
                  ),
                },
              ]}
            />
          </div>
          {save.isError && (
            <Alert
              type="error"
              title="서비스 설정을 저장하지 못했습니다. 항목 경로와 경고 기준을 확인하세요."
            />
          )}
          <Flex className="settings-footer" justify="end" gap="small" wrap>
            {check.service_profile && (
              <Button
                intent="dangerText"
                style={{ marginInlineEnd: 'auto' }}
                disabled={save.isPending}
                onClick={() => save.mutate(null)}
              >
                정보 표시 해제
              </Button>
            )}
            <Button disabled={save.isPending} onClick={() => setOpen(false)}>
              취소
            </Button>
            <Button type="primary" htmlType="submit" loading={save.isPending} disabled={!valid}>
              저장
            </Button>
          </Flex>
        </ProForm>
      </Modal>
    </>
  );
}
