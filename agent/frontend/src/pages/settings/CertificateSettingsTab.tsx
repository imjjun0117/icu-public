import { Dialog, Toolbar, Button, Form, Input, Select } from '../../components/ui';

// 인증서 검사 대상 및 주기 관리 화면
import { ProForm, ProTable, type ProColumns } from '@ant-design/pro-components';
import { Alert, Flex, Space } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Certificate, CertificateWrite } from '../../generated';
import { DefaultService } from '../../generated';
import { createCertificate, getCertificates, getProjects, updateCertificate } from '../../api';
import { MutationError, QueryContent } from './forms';
import { useInvalidateMutation } from './useInvalidateMutation';
import { emptyCertificate, validateCertificate } from './validation';
import { useProjectScope } from '../../components/ProjectScope';
import '../certificates.css';
import { usePermissions } from '../../components/PermissionContext';

export default function CertificateSettingsTab() {
  const { canWrite } = usePermissions();
  const { project } = useProjectScope();
  const [filterProject, setFilterProject] = useState(project);
  const [statusFilter, setStatusFilter] = useState('');
  const query = useQuery({
    queryKey: ['certificates', { project: filterProject }],
    queryFn: () => getCertificates({ project: filterProject }),
  });
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const [value, setValue] = useState<CertificateWrite>(emptyCertificate());
  const [validation, setValidation] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Certificate>();
  const [deleting, setDeleting] = useState<Certificate>();
  const remove = useInvalidateMutation(
    () => DefaultService.disableCertificate({ id: deleting!.certificate_target_id }),
    ['certificates'],
    () => setDeleting(undefined),
  );
  const create = useInvalidateMutation(createCertificate, ['certificates'], () =>
    setCreating(false),
  );
  const save = useInvalidateMutation(
    (draft: CertificateWrite) => updateCertificate(editing!.certificate_target_id, draft),
    ['certificates'],
    () => setEditing(undefined),
  );

  function openCreate() {
    setValue({ ...emptyCertificate(), projectId: filterProject });
    setValidation(undefined);
    setCreating(true);
  }

  function openEdit(certificate: Certificate) {
    setValue({
      projectId: certificate.project_id,
      hostname: certificate.hostname,
      port: certificate.port,
      sniHostname: certificate.sni_hostname,
      enabled: certificate.enabled,
      checkIntervalMinutes: certificate.check_interval_minutes ?? 360,
    });
    setValidation(undefined);
    setEditing(certificate);
  }

  function submit() {
    const draft = { ...value, sniHostname: value.sniHostname || value.hostname };
    const error = validateCertificate(draft);
    setValidation(error);
    if (error) {
      return;
    }
    if (creating) {
      create.mutate(draft);
    } else if (editing) {
      save.mutate(draft);
    }
  }

  const pending = create.isPending || save.isPending;
  const columns: ProColumns<Certificate>[] = [
    { title: '프로젝트', dataIndex: 'project_id' },
    { title: '호스트', dataIndex: 'hostname' },
    { title: 'SNI 호스트', dataIndex: 'sni_hostname' },
    { title: '포트', dataIndex: 'port' },
    {
      title: '점검 간격',
      render: (_, certificate) => `${certificate.check_interval_minutes ?? 360}분`,
    },
    {
      title: '상태',
      dataIndex: 'enabled',
      render: (_, certificate) => (
        <span className="settings-status" data-enabled={certificate.enabled}>
          {certificate.enabled ? '사용' : '중지'}
        </span>
      ),
    },
    {
      title: '작업',
      valueType: 'option',
      hideInTable: !canWrite,
      render: (_, certificate) => (
        <Space>
          <Button
            aria-label={`인증서 ${certificate.certificate_target_id} 수정`}
            onClick={() => openEdit(certificate)}
          >
            수정
          </Button>
          <Button
            danger
            aria-label={`인증서 ${certificate.certificate_target_id} 삭제`}
            onClick={() => {
              remove.reset();
              setDeleting(certificate);
            }}
          >
            삭제
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <>
      <Toolbar className="monitor-settings-toolbar">
        <Form.Item label="프로젝트" layout="vertical">
          <Select
            id="settings-certificate-project-filter"
            aria-label="인증서 프로젝트 필터"
            value={filterProject}
            onChange={setFilterProject}
            options={[
              { value: '', label: '전체 프로젝트' },
              ...(projects.data?.items ?? []).map((item) => ({
                value: item.project_id,
                label: item.display_name,
              })),
            ]}
          />
        </Form.Item>
        <Form.Item label="대상 상태" layout="vertical">
          <Select
            id="settings-certificate-status-filter"
            aria-label="인증서 대상 상태"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: '', label: '전체 상태' },
              { value: 'true', label: '사용' },
              { value: 'false', label: '중지' },
            ]}
          />
        </Form.Item>
        <Button className="settings-search" onClick={() => void query.refetch()}>
          검색
        </Button>
        {canWrite && (
          <Button
            type="primary"
            icon={<PlusOutlined aria-hidden="true" />}
            onClick={openCreate}
            aria-label="인증서 대상 등록"
          >
            인증서 대상 등록
          </Button>
        )}
      </Toolbar>
      <p className="monitor-settings-count">
        인증서 대상 {query.data?.items.length ?? 0}개 · 만료일 및 TLS 연결 점검
      </p>
      <Dialog
        className="certificate-form-dialog"
        busy={pending}
        width={760}
        open={creating || Boolean(editing)}
        title={creating ? '인증서 대상 등록' : '인증서 대상 수정'}
        footer={
          <Flex className="monitor-form-actions" justify="end" gap="small" wrap>
            <Button
              disabled={pending}
              onClick={() => {
                setCreating(false);
                setEditing(undefined);
              }}
            >
              취소
            </Button>
            <Button
              type="primary"
              htmlType="submit"
              form={
                creating
                  ? 'create-certificate-form'
                  : `edit-certificate-${editing?.certificate_target_id}-form`
              }
              loading={pending}
              disabled={!value.projectId}
              aria-label={
                creating ? '인증서 대상 등록 확인' : `인증서 ${editing?.certificate_target_id} 저장`
              }
            >
              {creating ? '등록' : '저장'}
            </Button>
          </Flex>
        }
        onCancel={() => {
          if (!pending) {
            setCreating(false);
            setEditing(undefined);
          }
        }}
      >
        <ProForm
          className="monitor-form-grid"
          id={
            creating
              ? 'create-certificate-form'
              : `edit-certificate-${editing?.certificate_target_id}-form`
          }
          layout="vertical"
          submitter={false}
          onFinish={async () => {
            submit();
            return false;
          }}
        >
          <Form.Item label="프로젝트" required htmlFor="certificate-project">
            <ProjectSelect
              id="certificate-project"
              ariaLabel={
                creating ? '인증서 프로젝트' : `인증서 ${editing?.certificate_target_id} 프로젝트`
              }
              value={value.projectId}
              onChange={(projectId) => setValue({ ...value, projectId })}
              projects={projects}
              preserveCurrent={Boolean(editing)}
            />
          </Form.Item>
          <Form.Item label="호스트" required htmlFor="certificate-hostname">
            <Input
              id="certificate-hostname"
              placeholder="예: api.example.com"
              aria-label={
                creating ? '인증서 호스트' : `인증서 ${editing?.certificate_target_id} 호스트`
              }
              value={value.hostname}
              onChange={(event) =>
                setValue({
                  ...value,
                  hostname: event.target.value,
                  sniHostname: value.sniHostname,
                })
              }
              required
            />
          </Form.Item>
          <Form.Item label="포트" required htmlFor="certificate-port">
            <Input
              id="certificate-port"
              aria-label={
                creating ? '인증서 포트' : `인증서 ${editing?.certificate_target_id} 포트`
              }
              type="number"
              min={1}
              max={65535}
              required
              value={value.port}
              onChange={(event) => setValue({ ...value, port: Number(event.target.value) })}
            />
          </Form.Item>
          <Form.Item label="SNI 호스트" htmlFor="certificate-sni">
            <Input
              id="certificate-sni"
              placeholder="비워 두면 호스트 사용"
              aria-label={creating ? 'SNI 호스트' : `인증서 ${editing?.certificate_target_id} SNI`}
              value={value.sniHostname}
              onChange={(event) => setValue({ ...value, sniHostname: event.target.value })}
            />
          </Form.Item>
          <Form.Item label="점검 간격(분)" htmlFor="certificate-check-interval">
            <Input
              id="certificate-check-interval"
              placeholder="1분 이상"
              type="number"
              min={1}
              aria-label={
                creating
                  ? '새 인증서 점검 간격'
                  : `인증서 ${editing?.certificate_target_id} 점검 간격`
              }
              value={value.checkIntervalMinutes}
              onChange={(event) =>
                setValue({ ...value, checkIntervalMinutes: Number(event.target.value) })
              }
            />
          </Form.Item>
          <Form.Item label="대상 상태" htmlFor="certificate-enabled">
            <Select
              id="certificate-enabled"
              aria-label={
                editing ? `인증서 ${editing.certificate_target_id} 대상 상태` : '대상 상태'
              }
              value={value.enabled}
              onChange={(enabled) => setValue({ ...value, enabled })}
              options={[
                { label: '사용', value: true },
                { label: '중지', value: false },
              ]}
            />
          </Form.Item>
          <p className="certificate-form-note">
            중지하면 인증서 점검을 멈추지만 기존 결과는 유지합니다.
          </p>
          {validation && <Alert type="error" title={validation} />}
          {(create.isError || save.isError) && (
            <Alert type="error" title="인증서 대상을 저장하지 못했습니다." />
          )}
        </ProForm>
      </Dialog>
      <QueryContent query={query} empty={(query.data?.items.length ?? 0) === 0}>
        <ProTable<Certificate>
          className="settings-list-table"
          aria-label="인증서 대상 설정"
          rowKey="certificate_target_id"
          dataSource={(query.data?.items ?? []).filter(
            (item) => !statusFilter || item.enabled === (statusFilter === 'true'),
          )}
          columns={columns.map((column, index) => ({
            ...column,
            width: `${[155, 235, 235, 75, 120, 100, 232][index] / 11.52}%`,
          }))}
          search={false}
          options={false}
          pagination={false}
          scroll={{ x: 1152 }}
          tableLayout="fixed"
        />
      </QueryContent>
      <p className="settings-list-note">SNI 호스트가 다르면 인증서 이름 확인 기준도 달라집니다.</p>
      <Dialog
        className="settings-delete-dialog"
        width={530}
        title="인증서 대상 삭제"
        open={Boolean(deleting)}
        busy={remove.isPending}
        onCancel={() => setDeleting(undefined)}
        footer={
          <Space>
            <Button disabled={remove.isPending} onClick={() => setDeleting(undefined)}>
              취소
            </Button>
            <Button
              type="primary"
              danger
              disabled={!canWrite || remove.isPending}
              loading={remove.isPending}
              onClick={() => remove.mutate(undefined)}
            >
              대상 중지
            </Button>
          </Space>
        }
      >
        <div className="settings-delete-content">
          <strong>인증서 대상의 점검을 중지합니다.</strong>
          <p className="settings-delete-target">
            대상: {deleting?.project_id} / {deleting?.hostname}
          </p>
          <p>기존 인증서 점검 결과와 수집 기록은 유지됩니다.</p>
          <div className="settings-delete-warning">
            <p>대상이 중지되면 자동 점검에서 제외됩니다.</p>
            <p>다시 점검하려면 대상 상태를 사용으로 변경하세요.</p>
          </div>
        </div>
        <MutationError failed={remove.isError} error={remove.error} />
      </Dialog>
    </>
  );
}

function ProjectSelect({
  id,
  ariaLabel,
  value,
  onChange,
  projects,
  preserveCurrent = false,
}: {
  id: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  projects: ReturnType<typeof useQuery<Awaited<ReturnType<typeof getProjects>>>>;
  preserveCurrent?: boolean;
}) {
  const items = projects.data?.items ?? [];
  const currentMissing = Boolean(value) && !items.some((project) => project.project_id === value);
  return (
    <Select
      id={id}
      aria-label={ariaLabel}
      value={value}
      onChange={onChange}
      showSearch
      optionFilterProp="label"
      disabled={projects.isPending || projects.isError}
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
