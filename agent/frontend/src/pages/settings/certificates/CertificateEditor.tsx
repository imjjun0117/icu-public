import { useState } from 'react';
import { useMutation, useQueryClient, type useQuery } from '@tanstack/react-query';
import { Button, Checkbox, Field, Input, Select, Switch } from '../../../components/ui';
import {
  createCertificate,
  disableCertificate,
  updateCertificate,
  type getProjects,
} from '../../../api';
import type { Certificate, CertificateWrite } from '../../../generated';
import { emptyCertificate, validateCertificate } from '../validation';
import { MutationError } from '../forms';

type Projects = ReturnType<typeof useQuery<Awaited<ReturnType<typeof getProjects>>>>;
function initial(target: Certificate | undefined, project: string) {
  const value: CertificateWrite = target
    ? {
        projectId: target.project_id,
        hostname: target.hostname,
        port: target.port,
        sniHostname: target.sni_hostname || target.hostname,
        enabled: target.enabled,
        checkIntervalMinutes: target.check_interval_minutes ?? 360,
      }
    : { ...emptyCertificate(), projectId: project };
  const unit = value.checkIntervalMinutes % 60 === 0 ? 60 : 1;
  return {
    ...value,
    same: value.sniHostname === value.hostname,
    unit,
    interval: String(value.checkIntervalMinutes / unit),
  };
}
export default function CertificateEditor({
  target,
  initialProject,
  projects,
  readOnly,
  onDirty,
  onSaving,
  onSaved,
  onCancel,
}: {
  target?: Certificate;
  initialProject: string;
  projects: Projects;
  readOnly: boolean;
  onDirty: (value: boolean) => void;
  onSaving: (value: boolean) => void;
  onCancel: () => void;
  onSaved: (value: CertificateWrite, updated: Certificate[], id?: number) => void;
}) {
  const base = initial(target, initialProject);
  const [draft, setDraft] = useState<typeof base>();
  const [submitted, setSubmitted] = useState(false);
  const [saved, setSaved] = useState(false);
  const client = useQueryClient();
  const v = draft ?? base;
  const id = target?.certificate_target_id;
  const formId = target ? 'edit-certificate-' + id + '-form' : 'create-certificate-form';
  const label = target ? '인증서 ' + id + ' ' : '인증서 ';
  const sameEndpoint =
    v.hostname === base.hostname &&
    v.port === base.port &&
    v.projectId === base.projectId &&
    (v.same ? v.hostname : v.sniHostname) === base.sniHostname;
  const unchanged = sameEndpoint && Number(v.interval) * v.unit === base.checkIntervalMinutes;
  const stopOnly = !!target && base.enabled && !v.enabled && unchanged;
  const changed = !target || !unchanged || v.enabled !== base.enabled;
  const save = useMutation({
    mutationFn: (data: CertificateWrite) =>
      !target
        ? createCertificate(data)
        : stopOnly
          ? disableCertificate(target.certificate_target_id)
          : updateCertificate(target.certificate_target_id, data),
    onSuccess: async (_, data) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['certificates'] }),
        client.invalidateQueries({ queryKey: ['audit'] }),
      ]);
      const updated = client.getQueryData<Certificate[]>(['certificates', 'settings']) ?? [];
      setDraft(undefined);
      setSubmitted(false);
      setSaved(true);
      onSaved(data, updated, id);
    },
    onSettled: () => onSaving(false),
  });
  const locked = readOnly || save.isPending;
  function change(partial: Partial<typeof base>) {
    if (locked) return;
    setSaved(false);
    save.reset();
    const next = { ...v, ...partial };
    setDraft(next);
    onDirty(JSON.stringify(next) !== JSON.stringify(base));
  }
  const data: CertificateWrite = {
    projectId: v.projectId,
    hostname: v.hostname.trim(),
    port: v.port,
    sniHostname: (v.same ? v.hostname : v.sniHostname).trim(),
    enabled: v.enabled,
    checkIntervalMinutes: Number(v.interval) * v.unit,
  };
  const errors = validateCertificate(data, v.same);
  function feedback(field: string) {
    if (!submitted || !errors[field]) return;
    return {
      validateStatus: 'error' as const,
      help: <span role="alert">{errors[field]}</span>,
    };
  }
  function submit() {
    if (locked || !changed || projects.isPending || projects.isError) return;
    const first = Object.keys(errors)[0];
    if (first) {
      setSubmitted(true);
      document.getElementById('certificate-' + first)?.focus();
      return;
    }
    onSaving(true);
    save.mutate(data);
  }
  return (
    <form
      className="ct-editor"
      data-readonly={readOnly}
      aria-label={target ? '인증서 대상 설정' : '인증서 대상 등록'}
      id={formId}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <header className="ct-bar">
        <h2>{!target ? '대상 등록' : readOnly ? '대상 정보' : '대상 설정'}</h2>
        <label className="ct-end ct-switch">
          점검 사용
          <Switch
            size="small"
            aria-label="점검 사용"
            checked={v.enabled}
            disabled={locked}
            onChange={(enabled) => change({ enabled })}
          />
        </label>
      </header>
      <Field id="certificate-project" label="프로젝트" required {...feedback('project')}>
        <ProjectSelect
          id="certificate-project"
          ariaLabel={label + '프로젝트'}
          invalid={submitted && !!errors.project}
          projects={projects}
          value={v.projectId}
          disabled={locked}
          preserveCurrent={!!target}
          onChange={(projectId) => change({ projectId })}
        />
      </Field>
      <div className="ct-pair">
        <Field id="certificate-hostname" label="호스트" required {...feedback('hostname')}>
          <Input
            aria-invalid={submitted && !!errors.hostname}
            autoComplete="off"
            placeholder="www.example.com"
            aria-label={label + '호스트'}
            value={v.hostname}
            disabled={locked}
            onChange={(e) => change({ hostname: e.target.value })}
          />
        </Field>
        <Field id="certificate-port" label="포트" required {...feedback('port')}>
          <Input
            aria-invalid={submitted && !!errors.port}
            type="number"
            min={1}
            max={65535}
            value={v.port || ''}
            disabled={locked}
            onChange={(e) => change({ port: Number(e.target.value) })}
          />
        </Field>
      </div>
      <div className="ct-sni">
        <div>
          <label htmlFor="certificate-sni">SNI 호스트</label>
          <Checkbox
            checked={v.same}
            disabled={locked}
            onChange={(e) => change({ same: e.target.checked })}
          >
            호스트와 동일
          </Checkbox>
        </div>
        <Input
          id="certificate-sni"
          aria-invalid={submitted && !!errors.sni}
          aria-describedby={submitted && errors.sni ? 'certificate-sni-help' : undefined}
          placeholder="인증서 이름을 확인할 호스트"
          value={v.same ? v.hostname : v.sniHostname}
          disabled={locked || v.same}
          onChange={(e) => change({ sniHostname: e.target.value })}
        />
        {submitted && errors.sni && (
          <span id="certificate-sni-help" role="alert">
            {errors.sni}
          </span>
        )}
      </div>
      <div className="ct-pair">
        <Field
          id="certificate-check-interval"
          label="점검 주기"
          required
          {...feedback('check-interval')}
        >
          <Input
            aria-invalid={submitted && !!errors['check-interval']}
            type="number"
            min={1}
            aria-label={target ? label + '점검 간격' : '새 인증서 점검 간격'}
            value={v.interval}
            disabled={locked}
            onChange={(e) => change({ interval: e.target.value })}
          />
        </Field>
        <Field id="certificate-unit" label="단위">
          <Select
            aria-label="점검 주기 단위"
            value={v.unit}
            disabled={locked}
            options={[
              { value: 60, label: '시간' },
              { value: 1, label: '분' },
            ]}
            onChange={(unit) => change({ unit })}
          />
        </Field>
      </div>
      {target && changed && (
        <p className="ct-help">
          {stopOnly
            ? '자동 점검을 중지하고 기존 점검 결과는 유지합니다.'
            : '저장하면 최근 점검 결과는 초기화됩니다.'}
        </p>
      )}
      <MutationError failed={save.isError} error={save.error} />
      {!readOnly && (
        <div className="ct-actions">
          {saved && <span role="status">저장했습니다.</span>}
          <Button
            disabled={save.isPending || (!draft && !!target)}
            onClick={() => {
              setDraft(undefined);
              save.reset();
              setSubmitted(false);
              setSaved(false);
              onCancel();
            }}
          >
            취소
          </Button>
          <Button
            type="primary"
            htmlType="submit"
            loading={save.isPending}
            disabled={!changed || projects.isError || projects.isPending}
            aria-label={target ? label + '저장' : '인증서 대상 등록 확인'}
          >
            {target ? '저장' : '등록'}
          </Button>
        </div>
      )}
    </form>
  );
}
function ProjectSelect({
  id,
  ariaLabel,
  invalid,
  value,
  onChange,
  projects,
  preserveCurrent = false,
  disabled,
}: {
  id: string;
  ariaLabel: string;
  invalid: boolean;
  value: string;
  onChange: (value: string) => void;
  projects: Projects;
  disabled: boolean;
  preserveCurrent?: boolean;
}) {
  const items = projects.data?.items ?? [];
  const currentMissing = Boolean(value) && !items.some((project) => project.project_id === value);
  return (
    <Select
      id={id}
      aria-label={ariaLabel}
      aria-invalid={invalid}
      aria-describedby={invalid ? id + '-help' : undefined}
      value={value}
      onChange={onChange}
      showSearch
      optionFilterProp="label"
      disabled={disabled || projects.isPending || projects.isError}
      options={[
        {
          value: '',
          label: projects.isPending
            ? '프로젝트 불러오는 중…'
            : projects.isError
              ? '프로젝트를 불러오지 못했습니다'
              : items.length === 0
                ? '등록된 프로젝트가 없습니다'
                : '프로젝트 선택',
        },
        ...(currentMissing && preserveCurrent
          ? [{ value, label: `${value} (현재 프로젝트)` }]
          : []),
        ...items.map((project) => ({
          value: project.project_id,
          label: `${project.display_name} (${project.project_id})${project.enabled ? '' : ' - 비활성'}`,
          disabled: !project.enabled && project.project_id !== value,
        })),
      ]}
    />
  );
}
