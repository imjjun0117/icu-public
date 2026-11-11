import { Toolbar, Button, Form, Input, PageNavigation, Select } from '../../components/ui';

// 사용자 계정과 프로젝트별 권한 관리 화면
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { Space, Tabs, Typography } from 'antd';
import RegistrationRequestsTab, { registrationQuery } from './RegistrationRequestsTab';
import { PlusOutlined } from '@ant-design/icons';
import { createUser, getProjects, getUsers, updateUser } from '../../api';
import { DefaultService, type UserWrite, type ManagedUser } from '../../generated';
import { roleLabels, usePermissions } from '../../components/PermissionContext';
import { Empty, Failure, Loading, RefreshFailure } from '../../components/QueryState';
import { BooleanSelect, LabeledField, SecretInput, SettingsDialog } from './forms';
import { formatDateTime } from '../../utils/format';

const emptyUser = (): UserWrite => ({
  username: '',
  password: '',
  role: 'VIEWER',
  enabled: true,
  projectIds: [],
});
export default function UserSettingsTab() {
  const requests = useQuery(registrationQuery());
  return (
    <Tabs
      className="user-management-tabs"
      defaultActiveKey="users"
      items={[
        { key: 'users', label: '사용자', children: <UserAccounts /> },
        {
          key: 'registrations',
          label: (
            <span>
              가입 신청{' '}
              <span className="registration-count">{requests.data?.pendingCount ?? 0}</span>
            </span>
          ),
          children: <RegistrationRequestsTab />,
        },
      ]}
    />
  );
}

function UserAccounts() {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const users = useQuery({ queryKey: ['users', page], queryFn: () => getUsers(page) });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => DefaultService.listRoles() });
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const [draft, setDraft] = useState<UserWrite>();
  const [editing, setEditing] = useState(false);
  const [validation, setValidation] = useState<string>();
  const { username } = usePermissions();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (value: UserWrite) => (editing ? updateUser(value) : createUser(value)),
    onSuccess: async (_, value) => {
      setDraft(undefined);
      setValidation(undefined);
      await Promise.all(
        ['users', 'roles', 'role-users', 'audit', 'session'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      if (editing && value.username === username && value.password) {
        window.location.assign('/login');
      }
    },
  });
  function edit(user: ManagedUser) {
    setEditing(true);
    setValidation(undefined);
    save.reset();
    setDraft({
      username: user.username,
      password: '',
      role: user.role,
      enabled: user.enabled,
      projectIds: user.role === 'ADMIN' ? [] : user.project_ids,
    });
  }
  function submit() {
    if (!draft) {
      return;
    }
    const password = draft.password ?? '';
    const invalidPassword =
      (!editing || password !== '') &&
      (password.length < 12 || new TextEncoder().encode(password).length > 72);
    if (!/^[A-Za-z0-9][A-Za-z0-9._@-]{1,79}$/.test(draft.username)) {
      setValidation('계정 ID는 영문·숫자와 . _ @ -를 사용해 2~80자로 입력하세요.');
      return;
    }
    if (invalidPassword) {
      setValidation('비밀번호는 12자 이상, UTF-8 기준 72바이트 이하로 입력하세요.');
      return;
    }
    setValidation(undefined);
    save.mutate(draft);
  }
  const projectPicker = draft && draft.role !== 'ADMIN' && (
    <LabeledField
      id="user-projects"
      label="담당 프로젝트"
      className="user-project-picker"
      help="프로젝트를 선택하지 않으면 관제 데이터에 접근할 수 없습니다."
    >
      <Select
        id="user-projects"
        aria-label="담당 프로젝트"
        mode="multiple"
        placeholder="프로젝트 선택"
        value={draft.projectIds}
        disabled={projects.isPending || projects.isError}
        onChange={(projectIds) => setDraft({ ...draft, projectIds })}
        options={(projects.data?.items ?? []).map((project) => ({
          value: project.project_id,
          label: `${project.display_name} (${project.project_id})`,
        }))}
      />
      {projects.isError && <Failure message="프로젝트를 불러오지 못했습니다." />}
    </LabeledField>
  );
  const columns: ProColumns<ManagedUser>[] = [
    {
      title: '계정',
      dataIndex: 'username',
      render: (_, user) => (
        <Space>
          {user.username}
          {user.username === username && (
            <Typography.Text type="secondary">내 계정</Typography.Text>
          )}
        </Space>
      ),
    },
    {
      title: '역할',
      dataIndex: 'role',
      render: (_, user) => user.role_name ?? roleLabels[user.role] ?? user.role,
    },
    {
      title: '담당 프로젝트',
      render: (_, user) =>
        user.role === 'ADMIN'
          ? '전체 프로젝트'
          : user.project_ids.length
            ? user.project_ids
                .map(
                  (id) =>
                    projects.data?.items.find((project) => project.project_id === id)
                      ?.display_name ?? id,
                )
                .join(', ')
            : '미지정 · 접근 불가',
    },
    { title: '상태', dataIndex: 'enabled', renderText: (enabled) => (enabled ? '사용' : '중지') },
    {
      title: '최근 변경',
      dataIndex: 'updated_at',
      render: (_, user) => (
        <time dateTime={user.updated_at}>{formatDateTime(user.updated_at)}</time>
      ),
    },
    {
      title: '관리',
      valueType: 'option',
      render: (_, user) => (
        <Button aria-label={`${user.username} 계정 수정`} onClick={() => edit(user)}>
          수정
        </Button>
      ),
    },
  ];
  return (
    <>
      <Toolbar className="monitor-settings-toolbar">
        <Form.Item label="계정 검색" layout="vertical">
          <Input
            aria-label="계정 검색"
            placeholder="계정 ID 입력"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </Form.Item>
        <Form.Item label="역할" layout="vertical">
          <Select
            id="settings-user-role-filter"
            aria-label="사용자 역할 필터"
            value={roleFilter}
            onChange={setRoleFilter}
            options={[
              { value: '', label: '전체 역할' },
              ...(roles.data ?? []).map((item) => ({ value: item.roleId, label: item.name })),
            ]}
          />
        </Form.Item>
        <Button className="settings-search" onClick={() => void users.refetch()}>
          검색
        </Button>
        <Button
          type="primary"
          icon={<PlusOutlined aria-hidden="true" />}
          onClick={() => {
            setEditing(false);
            setDraft(emptyUser());
            setValidation(undefined);
            save.reset();
          }}
        >
          사용자 등록
        </Button>
      </Toolbar>
      <Typography.Paragraph className="monitor-settings-count">
        사용자 {users.data?.total ?? 0}명 · 비밀번호와 권한 변경은 계정별 수정에서 처리
      </Typography.Paragraph>
      <RefreshFailure
        visible={users.isError && Boolean(users.data)}
        updatedAt={users.dataUpdatedAt}
        retry={() => void users.refetch()}
      />
      {users.isPending ? (
        <Loading />
      ) : users.isError && !users.data ? (
        <Failure />
      ) : !users.data?.items.length ? (
        <Empty>등록된 사용자가 없습니다.</Empty>
      ) : (
        <>
          <ProTable<ManagedUser>
            className="settings-list-table"
            aria-label="사용자 목록"
            rowKey="username"
            dataSource={users.data.items.filter(
              (item) =>
                item.username.toLowerCase().includes(search.toLowerCase()) &&
                (!roleFilter || item.role === roleFilter),
            )}
            columns={columns.map((column, index) => ({
              ...column,
              width: `${[200, 184, 255, 120, 230, 163][index] / 11.52}%`,
            }))}
            search={false}
            options={false}
            pagination={false}
            scroll={{ x: 1152 }}
            tableLayout="fixed"
          />
          {users.data.total > users.data.size && (
            <PageNavigation
              page={page + 1}
              pageCount={Math.ceil(users.data.total / users.data.size)}
              onChange={(next) => setPage(next - 1)}
              disabled={users.isFetching || users.isError}
              label="사용자 목록 페이지 이동"
            />
          )}
          <p className="settings-list-note">계정 상태와 역할은 각 사용자 수정에서 확인</p>
        </>
      )}
      {draft && (
        <SettingsDialog
          id="user-settings"
          width={editing ? 596 : 760}
          wide={!editing}
          title={editing ? '사용자 수정' : '사용자 등록'}
          submitLabel={editing ? '저장' : '등록'}
          isOpen
          isPending={save.isPending}
          onClose={() => {
            if (!save.isPending) {
              setDraft(undefined);
            }
          }}
          onSubmit={submit}
          validation={validation}
          failed={save.isError}
          error={save.error}
        >
          <LabeledField
            id="user-id"
            label="계정 ID"
            help={editing ? '로그인에 사용하는 변경 불가 ID입니다.' : undefined}
          >
            <Input
              id="user-id"
              placeholder="로그인에 사용할 계정 ID"
              value={draft.username}
              disabled={editing}
              autoComplete="off"
              maxLength={80}
              onChange={(event) => setDraft({ ...draft, username: event.target.value })}
            />
          </LabeledField>
          <SecretInput
            id="user-password"
            label={editing ? '새 비밀번호' : '비밀번호'}
            placeholder={
              editing ? '비워 두면 기존 비밀번호 유지' : '12자 이상, UTF-8 기준 72바이트 이하'
            }
            help={editing ? '변경하면 기존 로그인은 종료됩니다. 12자 이상 입력하세요.' : undefined}
            required={!editing}
            value={draft.password ?? ''}
            onChange={(password) => setDraft({ ...draft, password })}
          />
          <LabeledField
            id="user-role"
            label="역할"
            help={editing ? '역할 변경은 메뉴 사용 권한에 즉시 적용됩니다.' : undefined}
          >
            <Select
              id="user-role"
              aria-label="역할"
              value={draft.role}
              disabled={editing && draft.username === username}
              onChange={(role) =>
                setDraft({
                  ...draft,
                  role,
                  projectIds: role === 'ADMIN' ? [] : draft.projectIds,
                })
              }
              options={(roles.data ?? [])
                .filter((role) => role.enabled || role.roleId === draft.role)
                .map(({ roleId: value, name: label }) => ({ value, label }))}
            />
          </LabeledField>
          {editing && projectPicker}
          {editing && draft.username === username ? (
            <p className="field-help">내 계정의 관리자 역할과 사용 상태는 유지됩니다.</p>
          ) : (
            <BooleanSelect
              id="user-enabled"
              label="계정 상태"
              value={draft.enabled}
              trueLabel="사용"
              falseLabel="중지"
              help={editing ? '중지하면 로그인과 API 접근이 차단됩니다.' : undefined}
              onChange={(enabled) => setDraft({ ...draft, enabled })}
            />
          )}
          {!editing && projectPicker}
          {editing && (
            <div className="user-security-note">
              <strong>저장 전에 계정 접근 범위를 확인하세요</strong>
              <p>관리자 계정은 최소 1명이 사용 상태로 남아야 합니다.</p>
            </div>
          )}
        </SettingsDialog>
      )}
    </>
  );
}
