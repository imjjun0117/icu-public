import { Toolbar, Button, Form, Input, Select } from '../../components/ui';

// 프로젝트 등록 및 사용 여부 관리 화면
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { Modal, Space } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Project, ProjectWrite } from '../../generated';
import { DefaultService } from '../../generated';
import { createProject, deleteProjectPermanently, getProjects } from '../../api';
import { BooleanSelect, LabeledField, MutationError, QueryContent, SettingsDialog } from './forms';
import { useInvalidateMutation } from './useInvalidateMutation';
import { emptyProject, validateProject } from './validation';
import { useProjectScope } from '../../components/ProjectScope';
import { usePermissions } from '../../components/PermissionContext';

export default function ProjectSettingsTab() {
  const { project: selectedProject } = useProjectScope();
  const [filterProject, setFilterProject] = useState(selectedProject);
  const { canWrite, isAdmin } = usePermissions();
  const query = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const [value, setValue] = useState<ProjectWrite>(emptyProject());
  const [validation, setValidation] = useState<string>();
  const [creating, setCreating] = useState(false);
  const create = useInvalidateMutation(createProject, ['projects'], () => closeCreate());

  function openCreate() {
    setValue(emptyProject());
    setValidation(undefined);
    setCreating(true);
  }

  function closeCreate() {
    setCreating(false);
  }

  function createCurrent() {
    const error = validateProject(value);
    setValidation(error);
    if (!error) {
      create.mutate(value);
    }
  }

  const columns: ProColumns<Project>[] = [
    { title: '프로젝트', dataIndex: 'project_id' },
    { title: '표시명', dataIndex: 'display_name' },
    {
      title: '상태',
      render: (_, project) => (
        <span className="settings-status" data-enabled={project.enabled}>
          {project.enabled ? '사용' : '중지'}
        </span>
      ),
    },
    {
      title: 'XLog 수집',
      render: (_, project) => <ProjectXlogControl project={project} canWrite={canWrite} />,
    },
    {
      title: '작업',
      valueType: 'option',
      hideInTable: !canWrite,
      render: (_, project) => (
        <Space>
          <ProjectEditAction project={project} />
          {isAdmin && <ProjectDeleteAction project={project} />}
        </Space>
      ),
    },
  ];

  return (
    <>
      <Toolbar className="monitor-settings-toolbar">
        <Form.Item layout="vertical" label="프로젝트" htmlFor="settings-project-filter">
          <Select
            id="settings-project-filter"
            value={filterProject}
            onChange={setFilterProject}
            options={[
              { value: '', label: '전체 프로젝트' },
              ...(query.data?.items ?? []).map((item) => ({
                value: item.project_id,
                label: item.display_name,
              })),
            ]}
          />
        </Form.Item>
        <Button className="settings-search" onClick={() => void query.refetch()}>
          검색
        </Button>
        {isAdmin && (
          <Button type="primary" icon={<PlusOutlined aria-hidden="true" />} onClick={openCreate}>
            프로젝트 등록
          </Button>
        )}
      </Toolbar>
      <p className="monitor-settings-count">
        프로젝트{' '}
        {
          (query.data?.items ?? []).filter(
            (item) => !filterProject || item.project_id === filterProject,
          ).length
        }
        개 · 공통 XLog는 프로젝트 단위로 적용
      </p>
      <SettingsDialog
        id="create-project"
        title="프로젝트 등록"
        submitLabel="등록"
        submitAriaLabel="프로젝트 등록 확인"
        isOpen={creating}
        isPending={create.isPending}
        onClose={closeCreate}
        onSubmit={createCurrent}
        validation={validation}
        failed={create.isError}
        error={create.error}
      >
        <LabeledField id="project-id" label="프로젝트 ID">
          <Input
            id="project-id"
            aria-label="프로젝트 ID"
            placeholder="예: sample-a"
            value={value.projectId}
            onChange={(event) => setValue({ ...value, projectId: event.target.value })}
            minLength={2}
            maxLength={64}
            required
          />
        </LabeledField>
        <LabeledField id="project-display-name" label="표시명">
          <Input
            id="project-display-name"
            aria-label="프로젝트 표시명"
            placeholder="앞뒤 공백 없이 1~120자"
            value={value.displayName}
            onChange={(event) => setValue({ ...value, displayName: event.target.value })}
            required
          />
        </LabeledField>
        <BooleanSelect
          id="create-project-enabled"
          label="프로젝트 상태"
          value={value.enabled}
          trueLabel="사용"
          falseLabel="중지"
          onChange={(enabled) => setValue({ ...value, enabled })}
        />
      </SettingsDialog>
      <QueryContent query={query} empty={(query.data?.items.length ?? 0) === 0}>
        <ProTable<Project>
          className="settings-list-table"
          aria-label="프로젝트 설정"
          rowKey="project_id"
          dataSource={(query.data?.items ?? []).filter(
            (project) => !filterProject || project.project_id === filterProject,
          )}
          columns={columns.map((column, index) => ({
            ...column,
            width: `${[200, 300, 155, 190, 307][index] / 11.52}%`,
          }))}
          search={false}
          options={false}
          pagination={false}
          scroll={{ x: 1152 }}
          tableLayout="fixed"
        />
      </QueryContent>
      <p className="settings-list-note">XLog는 프로젝트의 연결된 웹소켓 인스턴스 전체에 적용</p>
    </>
  );
}

function ProjectXlogControl({ project, canWrite }: { project: Project; canWrite: boolean }) {
  const client = useQueryClient();
  const settings = useQuery({
    queryKey: ['xlog-settings', project.project_id],
    queryFn: () => DefaultService.getXlogSettings({ projectId: project.project_id }),
    retry: false,
  });
  const xlog = useMutation({
    mutationFn: (enabled: boolean) =>
      DefaultService.saveXlogSettings({
        projectId: project.project_id,
        requestBody: { enabled },
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['xlog-settings', project.project_id] });
      void client.invalidateQueries({ queryKey: ['connection', project.project_id] });
    },
  });
  return (
    <Space>
      {canWrite && (
        <Button
          disabled={!settings.data || xlog.isPending}
          loading={xlog.isPending}
          onClick={() => xlog.mutate(!settings.data?.enabled)}
        >
          {settings.data?.enabled ? '사용' : '미사용'}
        </Button>
      )}
      {!canWrite && (settings.data?.enabled ? '사용' : '미사용')}
      {xlog.isError && <span role="alert">저장 실패</span>}
    </Space>
  );
}

function ProjectDeleteAction({ project }: { project: Project }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const permanentDelete = useInvalidateMutation(
    () => deleteProjectPermanently(project.project_id),
    ['projects'],
    () => setConfirmDelete(false),
  );

  return (
    <>
      <Button danger onClick={() => setConfirmDelete(true)}>
        삭제
      </Button>
      <Modal
        title={`프로젝트 ${project.project_id} 영구 삭제`}
        open={confirmDelete}
        destroyOnHidden
        transitionName=""
        maskTransitionName=""
        mask={{ closable: false }}
        closable={false}
        keyboard={!permanentDelete.isPending}
        onCancel={() => {
          if (!permanentDelete.isPending) {
            setConfirmDelete(false);
          }
        }}
        footer={
          <Space>
            <Button disabled={permanentDelete.isPending} onClick={() => setConfirmDelete(false)}>
              취소
            </Button>
            <Button
              danger
              type="primary"
              aria-label={`프로젝트 ${project.project_id} 영구 삭제 확인`}
              loading={permanentDelete.isPending}
              disabled={permanentDelete.isPending}
              onClick={() => permanentDelete.mutate(undefined)}
            >
              영구 삭제
            </Button>
          </Space>
        }
      >
        <p>하위 인스턴스, 인증서, 모든 기록과 설정이 함께 삭제되며 복구할 수 없습니다.</p>
        <MutationError failed={permanentDelete.isError} error={permanentDelete.error} />
      </Modal>
    </>
  );
}

// 기존 프로젝트 ID를 보존하고 표시명·사용 여부만 수정
function ProjectEditAction({ project }: { project: Project }) {
  const [draft, setDraft] = useState<ProjectWrite>();
  const [validation, setValidation] = useState<string>();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () =>
      DefaultService.updateProject({ projectId: project.project_id, requestBody: draft! }),
    onSuccess: async () => {
      setDraft(undefined);
      await Promise.all(
        ['projects', 'dashboard', 'audit'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  return (
    <>
      <Button
        type="link"
        aria-label={`${project.display_name} 설정`}
        onClick={() => {
          save.reset();
          setValidation(undefined);
          setDraft({
            projectId: project.project_id,
            displayName: project.display_name,
            enabled: project.enabled,
          });
        }}
      >
        설정
      </Button>
      <SettingsDialog
        id={`edit-project-${project.project_id}`}
        title="프로젝트 설정"
        submitLabel="저장"
        isOpen={Boolean(draft)}
        isPending={save.isPending}
        onClose={() => setDraft(undefined)}
        onSubmit={() => {
          const error = validateProject(draft!);
          setValidation(error);
          if (!error) {
            save.mutate(undefined);
          }
        }}
        validation={validation}
        failed={save.isError}
        error={save.error}
      >
        <LabeledField id={`edit-project-id-${project.project_id}`} label="프로젝트 ID">
          <Input id={`edit-project-id-${project.project_id}`} value={project.project_id} disabled />
        </LabeledField>
        <LabeledField id={`edit-project-name-${project.project_id}`} label="표시명">
          <Input
            id={`edit-project-name-${project.project_id}`}
            value={draft?.displayName ?? ''}
            onChange={(event) =>
              setDraft((current) => ({ ...current!, displayName: event.target.value }))
            }
            required
          />
        </LabeledField>
        <BooleanSelect
          id={`edit-project-enabled-${project.project_id}`}
          label="프로젝트 상태"
          value={draft?.enabled ?? true}
          trueLabel="사용"
          falseLabel="중지"
          onChange={(enabled) => setDraft((current) => ({ ...current!, enabled }))}
        />
      </SettingsDialog>
    </>
  );
}
