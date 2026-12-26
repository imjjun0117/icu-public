import { Button, Dialog, Input, Surface, Switch } from '../../../components/ui';
import { Alert, Dropdown, Grid, Space } from 'antd';
import { EllipsisOutlined, SearchOutlined } from '@ant-design/icons';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { Project, ProjectWrite, Instance } from '../../../generated';
import { DefaultService } from '../../../generated';
import { createProject, deleteProjectPermanently, getInstances, getProjects } from '../../../api';
import {
  BooleanSelect,
  LabeledField,
  MutationError,
  QueryContent,
  SettingsDialog,
  ValidationAlert,
} from '../forms';
import { useInvalidateMutation } from '../useInvalidateMutation';
import { emptyProject, validateProject } from '../validation';
import { PermissionContext, usePermissions } from '../../../components/PermissionContext';
import { DashboardFrame } from '../../../components/DashboardFrame';
import XlogSettingsDialog from '../../../components/xlog/XlogSettingsDialog';
import { ApiOrigins } from '../apis/ApiOrigins';
import { InstanceDrawer } from './InstanceDrawer';
import { InstanceRegistration } from './InstanceRegistration';
import StatusLabel from '../../../components/StatusLabel';
import RecentChanges from '../audit/RecentChanges';
import { formatDateTime } from '../../../utils/format';
import './project-management.css';

export default function ProjectSettingsPage({ readOnly = false }: { readOnly?: boolean }) {
  const permissions = usePermissions();
  const { isAdmin, role, menus } = permissions;
  const locked = Grid.useBreakpoint().md === false || readOnly;
  const allowed = (menuId: string) =>
    isAdmin || !!menus?.some((m) => m.menuId === menuId && m.canRead);
  const writable = (menuId: string) =>
    !locked &&
    (isAdmin ||
      (role === 'OPERATOR' &&
        !!menus?.some((m) => m.menuId === menuId && m.canRead && m.canWrite)));
  const editProject = writable('settings_projects');
  const editInstance = writable('settings_instances');
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState(params.get('project'));
  const [drawer, setDrawer] = useState(params.get('instance'));
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(params.get('create') === '1');
  const [add, setAdd] = useState(false);
  const [next, setNext] = useState<{ project: string; instance?: string }>();
  const client = useQueryClient();
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const items = projects.data?.items ?? [];
  const current =
    items.find((p) => p.project_id === selected) ?? items.find((p) => p.enabled) ?? items[0];
  const id = current?.project_id ?? '';
  const term = search.trim().toLowerCase();
  const match = (...values: (string | null)[]) =>
    values.some((v) => v?.toLowerCase().includes(term));
  const matchesInstance = (i: Instance) => match(i.display_name, i.instance_id, i.host_name);
  const canReadInstances = allowed('settings_instances');
  const showInstances = canReadInstances || allowed('settings_projects');
  const [xlog, setXlog] = useState<{ project: string; instance: string }>();
  // 평소에는 선택한 프로젝트만 조회한다. 검색 시 프로젝트명이 일치하지 않으면 인스턴스도 찾는다.
  const queries = useQueries({
    queries: items.map((p) => ({
      queryKey: ['instances', p.project_id],
      queryFn: () => getInstances(p.project_id),
      enabled: showInstances && (p === current || (!!term && !match(p.display_name, p.project_id))),
      staleTime: 15000,
    })),
  });
  const instances = queries[items.indexOf(current)];
  const rows = showInstances ? (instances?.data?.items ?? []) : [];
  const active = rows.find((i) => i.instance_id === drawer && id === selected);
  const visible = items.flatMap((p, index) => {
    const total = queries[index].data?.total ?? p.total_instances;
    if (match(p.display_name, p.project_id)) return [{ p, total, hits: [] as Instance[] }];
    const hits = canReadInstances ? queries[index].data?.items.filter(matchesInstance) : [];
    return hits?.length ? [{ p, total, hits }] : [];
  });
  const [draft, setDraft] = useState<{
    id: string;
    displayName?: string;
    enabled?: boolean;
  }>();
  const changes = editProject && draft?.id === id ? draft : undefined;
  const value = {
    projectId: id,
    displayName: changes?.displayName ?? current?.display_name ?? '',
    enabled: changes?.enabled ?? current?.enabled ?? false,
  };
  const dirty =
    !!current &&
    !!changes &&
    (value.displayName !== current.display_name || value.enabled !== current.enabled);
  const validation = dirty ? validateProject(value) : undefined;
  const save = useMutation({
    mutationFn: () => DefaultService.updateProject({ projectId: id, requestBody: value }),
    onSettled: async (_, error) => {
      await Promise.all(
        ['projects', 'dashboard', 'audit', 'connection', 'xlog-settings', 'instances'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      if (!error) move(next);
      else setNext(undefined);
    },
  });
  function move(target?: { project: string; instance?: string }) {
    setDraft(undefined);
    setNext(undefined);
    save.reset();
    if (target === undefined) return;
    if (!target.project) {
      setCreating(true);
      return;
    }
    setSelected(target.project);
    setDrawer(target.instance ?? null);
  }
  // 편집 중에는 이동할 대상만 보관하고 저장 또는 변경 취소가 끝난 뒤 전환한다.
  function choose(project: string, instance?: string) {
    if (project === id && id && !instance) return;
    const target = { project, instance };
    if (dirty) setNext(target);
    else move(target);
  }
  function clearLink() {
    if (params.has('instance') || params.has('create')) setParams({}, { replace: true });
  }
  return (
    <DashboardFrame className="project-management" title="프로젝트 관리" scope="none">
      {locked || (!editProject && !editInstance) ? (
        <Alert
          type="info"
          title={locked ? '모바일에서는 조회만 지원합니다.' : '조회 전용 계정입니다.'}
        />
      ) : null}
      <Surface className="project-work" bodyClassName="project-split">
        <section className="project-list">
          <header className="project-bar">
            <h3>
              프로젝트 목록 <em>{visible.length}</em>
            </h3>
            {isAdmin && (
              <Button type="primary" disabled={locked || save.isPending} onClick={() => choose('')}>
                프로젝트 등록
              </Button>
            )}
          </header>
          <Input
            prefix={<SearchOutlined />}
            allowClear
            aria-label="프로젝트 검색"
            placeholder={
              allowed('settings_instances')
                ? '프로젝트명, 인스턴스명, 호스트명 검색'
                : '프로젝트명, ID 검색'
            }
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="project-scroll">
            <QueryContent query={projects} empty={false}>
              <table aria-label="프로젝트 설정">
                <thead>
                  <tr>
                    <th>프로젝트</th>
                    <th>상태</th>
                    <th>인스턴스</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map(({ p, hits, total }) => (
                    <tr key={p.project_id} aria-selected={p === current}>
                      <td>
                        <button
                          className="project-row"
                          disabled={save.isPending}
                          onClick={() => choose(p.project_id)}
                        >
                          <strong>{p.display_name}</strong>
                          <small>{p.project_id}</small>
                        </button>
                        {hits.map((i) => (
                          <button
                            key={i.instance_id}
                            className="project-hit"
                            onClick={() => choose(p.project_id, i.instance_id)}
                            disabled={save.isPending}
                          >
                            {i.display_name} · {i.host_name || i.instance_id}
                          </button>
                        ))}
                      </td>
                      <td>
                        <span className="project-status" data-enabled={p.enabled}>
                          {p.enabled ? '사용' : '중지'}
                        </span>
                      </td>
                      <td>{total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {term && queries.some((q) => q.isError) && (
                <p role="alert">일부 인스턴스를 검색하지 못했습니다.</p>
              )}
              {!visible.length && (
                <p>
                  {!term
                    ? '등록된 프로젝트가 없습니다.'
                    : queries.some((q) => q.isFetching)
                      ? '검색 중…'
                      : '검색 결과가 없습니다.'}
                </p>
              )}
            </QueryContent>
          </div>
        </section>
        {current && (
          <section className="project-detail" key={id} aria-label="프로젝트 설정">
            <header className="project-bar">
              <h2>{current.display_name}</h2>
              {isAdmin && !locked && !save.isPending && <ProjectDeleteAction project={current} />}
            </header>
            {allowed('settings_projects') && (
              <div className="project-editor">
                <div className="project-options">
                  <div>
                    <LabeledField label="프로젝트 ID" id="project-key">
                      <Input value={id} readOnly />
                    </LabeledField>
                    <LabeledField label="표시명" id="project-name">
                      <Input
                        value={value.displayName}
                        readOnly={!editProject || save.isPending}
                        onChange={(e) => setDraft({ ...changes, id, displayName: e.target.value })}
                      />
                    </LabeledField>
                  </div>
                  <div>
                    <div className="project-bar">
                      <strong>프로젝트 상태</strong>
                      <Space>
                        {value.enabled ? '사용' : '중지'}
                        <Switch
                          size="small"
                          aria-label="프로젝트 상태"
                          disabled={!editProject || save.isPending}
                          checked={value.enabled}
                          onChange={(enabled) => setDraft({ ...changes, id, enabled })}
                        />
                      </Space>
                    </div>
                  </div>
                </div>
                <ValidationAlert message={validation} />
                <MutationError failed={save.isError} error={save.error} />
                {editProject && (
                  <div className="project-actions">
                    <Button disabled={!dirty || save.isPending} onClick={() => move()}>
                      취소
                    </Button>
                    <Button
                      type="primary"
                      disabled={!dirty || !!validation}
                      loading={save.isPending}
                      onClick={() => save.mutate()}
                    >
                      저장
                    </Button>
                  </div>
                )}
              </div>
            )}
            {showInstances && (
              <PermissionContext.Provider value={{ ...permissions, canWrite: editInstance }}>
                <header className="project-bar" role="group" aria-label="인스턴스 등록 작업">
                  <h3>
                    인스턴스 <em>{instances.data?.total ?? rows.length}</em>
                  </h3>
                  {editInstance && (
                    <Button
                      aria-label="인스턴스 등록"
                      disabled={!current.enabled || save.isPending}
                      onClick={() => setAdd(true)}
                    >
                      인스턴스 추가
                    </Button>
                  )}
                </header>
                <QueryContent query={instances} empty={false}>
                  {!rows.length ? (
                    <p>등록된 인스턴스가 없습니다.</p>
                  ) : locked || !canReadInstances ? (
                    <div className="monitor-mobile-instance-list">
                      {rows.map((i) => (
                        <div key={i.instance_id}>
                          <strong>{i.instance_id}</strong>
                          {canReadInstances && (
                            <>
                              <p>
                                {i.display_name} · {i.environment || '환경 미지정'}
                              </p>
                              <p>{i.agent_base_url}</p>
                              <p>
                                폴링 {i.poll_interval_seconds}초 · API 자동 점검{' '}
                                {i.api_checks_enabled ? '사용' : '사용 안 함'}
                              </p>
                              <p>
                                {i.enabled ? (
                                  <StatusLabel status={i.collection_status ?? i.status} plain />
                                ) : (
                                  '중지'
                                )}{' '}
                                {i.last_seen_at && formatDateTime(i.last_seen_at, false)}
                              </p>
                            </>
                          )}
                          {allowed('settings_projects') && (
                            <Button
                              onClick={() => setXlog({ project: id, instance: i.instance_id })}
                            >
                              {locked ? 'XLog 수집 설정 보기' : 'XLog 수집 설정'}
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <table aria-label="인스턴스 설정">
                      <thead>
                        <tr>
                          <th>인스턴스명</th>
                          <th>호스트명</th>
                          <th>환경</th>
                          <th>수집 상태</th>
                          <th>최근 수집</th>
                          {allowed('settings_projects') && (
                            <>
                              <th>XLog 수집</th>
                              <th>API 요청</th>
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((i) => (
                          <tr key={i.instance_id}>
                            <td>
                              {editInstance ? (
                                <button
                                  className="project-row"
                                  aria-label={'인스턴스 ' + i.instance_id + ' 수정'}
                                  onClick={() => {
                                    setSelected(id);
                                    setDrawer(i.instance_id);
                                  }}
                                >
                                  {i.display_name}
                                  <small>{i.instance_id}</small>
                                </button>
                              ) : (
                                <strong>{i.display_name}</strong>
                              )}
                            </td>
                            <td title={i.agent_base_url}>
                              {i.host_name || i.agent_base_url || '—'}
                            </td>
                            <td>{i.environment || '—'}</td>
                            <td>
                              {i.enabled ? (
                                <StatusLabel status={i.collection_status ?? i.status} plain />
                              ) : (
                                '중지'
                              )}
                            </td>
                            <td>{i.last_seen_at ? formatDateTime(i.last_seen_at, false) : '—'} </td>
                            {allowed('settings_projects') && (
                              <td>
                                <Button
                                  size="small"
                                  className="instance-xlog"
                                  aria-label={i.instance_id + ' XLog 수집 설정'}
                                  onClick={() => setXlog({ project: id, instance: i.instance_id })}
                                >
                                  {i.xlog_enabled ? '사용' : '미사용'} · 설정
                                </Button>
                              </td>
                            )}
                            {allowed('settings_projects') && (
                              <td>
                                <ApiOrigins
                                  projectId={id}
                                  projectName={current.display_name}
                                  instanceId={i.instance_id}
                                  instanceName={i.display_name}
                                  readOnly={!isAdmin}
                                />
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </QueryContent>
                {editInstance && add && (
                  <InstanceRegistration
                    projectId={id}
                    onClose={() => setAdd(false)}
                    onCreated={() => setAdd(false)}
                  />
                )}
                {editInstance && active && (
                  <InstanceDrawer
                    key={active.instance_id}
                    projectId={id}
                    instance={active}
                    onClose={() => {
                      setDrawer(null);
                      clearLink();
                    }}
                  />
                )}
              </PermissionContext.Provider>
            )}
          </section>
        )}
      </Surface>
      {xlog && xlog.project === id && allowed('settings_projects') && (
        <XlogSettingsDialog {...xlog} editable={editProject} onClose={() => setXlog(undefined)} />
      )}
      {isAdmin && current && <RecentChanges key={id} project={current} instances={rows} />}
      {creating && isAdmin && !locked && (
        <ProjectRegistration
          onClose={(newId) => {
            setCreating(false);
            clearLink();
            if (newId) {
              setSearch('');
              move({ project: newId });
            }
          }}
        />
      )}
      <Dialog
        open={next !== undefined}
        title="변경 내용을 저장할까요?"
        busy={save.isPending}
        onCancel={() => setNext(undefined)}
        footer={
          <Space wrap>
            <Button disabled={save.isPending} onClick={() => setNext(undefined)}>
              취소
            </Button>
            <Button disabled={save.isPending} onClick={() => move(next)}>
              저장하지 않고 이동
            </Button>
            <Button
              type="primary"
              disabled={!!validation}
              loading={save.isPending}
              onClick={() => save.mutate()}
            >
              저장 후 이동
            </Button>
          </Space>
        }
      >
        <ValidationAlert message={validation} />
        {current?.display_name}
      </Dialog>
    </DashboardFrame>
  );
}

function ProjectRegistration({ onClose }: { onClose: (id?: string) => void }) {
  const client = useQueryClient();
  const [value, setValue] = useState<ProjectWrite>(emptyProject);
  const [validation, setValidation] = useState<string>();
  const [step, setStep] = useState(1);
  const [instance, setInstance] = useState('');
  const create = useInvalidateMutation(createProject, ['projects'], () => {
    void client.invalidateQueries({ queryKey: ['audit'] });
    setStep(value.enabled ? 2 : 3);
  });
  const finish = () => onClose(value.projectId);
  if (step === 2)
    return (
      <InstanceRegistration
        projectId={value.projectId}
        step
        onClose={finish}
        onCreated={(id) => {
          setInstance(id);
          setStep(3);
        }}
      />
    );
  if (step === 3)
    return (
      <Dialog
        title="등록 완료"
        open
        onCancel={finish}
        footer={
          <Space wrap>
            <Button onClick={finish}>닫기</Button>
            {value.enabled && <Button onClick={() => setStep(2)}>인스턴스 추가 등록</Button>}
            {instance && (
              <Link to={'/?' + new URLSearchParams({ project: value.projectId, instance })}>
                종합 현황으로 이동
              </Link>
            )}
          </Space>
        }
      >
        {value.displayName} {instance}
      </Dialog>
    );
  return (
    <SettingsDialog
      id="create-project"
      title="1 / 3 · 프로젝트 정보"
      submitLabel="프로젝트 등록"
      submitAriaLabel="프로젝트 등록 확인"
      isOpen
      isPending={create.isPending}
      onClose={() => onClose()}
      onSubmit={() => {
        const error = validateProject(value);
        setValidation(error);
        if (!error) create.mutate(value);
      }}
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
      <Dropdown
        trigger={['click']}
        menu={{
          items: [
            {
              key: 'delete',
              label: '프로젝트 삭제',
              danger: true,
              onClick: () => setConfirmDelete(true),
            },
          ],
        }}
      >
        <Button aria-label="프로젝트 관리 메뉴" type="text" icon={<EllipsisOutlined />} />
      </Dropdown>
      <Dialog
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
      </Dialog>
    </>
  );
}
