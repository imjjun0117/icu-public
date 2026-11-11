import { Button, Checkbox, Form, Input, Select } from '../../components/ui';
// 역할 목록 선택 후 메뉴 권한 및 사용자 배정 관리
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DefaultService, type ManagedRole, RoleWrite } from '../../generated';
import { Alert, Card, List, Tabs, Typography } from 'antd';
import { PlusOutlined, UserOutlined } from '@ant-design/icons';
import { Failure, Loading } from '../../components/QueryState';
import { BooleanSelect, LabeledField, SettingsDialog } from './forms';
import PermissionSettingsTab from './PermissionSettingsTab';
import { roleLabels } from '../../components/PermissionContext';

export default function RoleSettingsTab() {
  const client = useQueryClient();
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => DefaultService.listRoles() });
  const [selected, setSelected] = useState('OPERATOR');
  const [tab, setTab] = useState<'menus' | 'users'>('menus');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [draft, setDraft] = useState<RoleWrite>();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState<ManagedRole>();
  const [validation, setValidation] = useState<string>();
  const role = roles.data?.find((value) => value.roleId === selected);

  async function refresh() {
    await Promise.all(
      ['roles', 'permissions', 'users', 'role-users', 'session', 'audit'].map((key) =>
        client.invalidateQueries({ queryKey: [key] }),
      ),
    );
  }
  const save = useMutation({
    mutationFn: (value: RoleWrite) =>
      editing
        ? DefaultService.updateRole({ roleId: value.roleId, requestBody: value })
        : DefaultService.createRole({ requestBody: value }),
    onSuccess: async (_, value) => {
      setSelected(value.roleId);
      setDraft(undefined);
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (roleId: string) => DefaultService.deleteRole({ roleId }),
    onSuccess: async () => {
      setDeleting(undefined);
      setSelected('OPERATOR');
      await refresh();
    },
  });
  function open(value?: ManagedRole) {
    setEditing(Boolean(value));
    setValidation(undefined);
    save.reset();
    setDraft(
      value
        ? { ...value }
        : {
            roleId: '',
            name: '',
            description: '',
            baseRole: RoleWrite.baseRole.VIEWER,
            enabled: true,
          },
    );
  }
  function submit() {
    if (!draft) {
      return;
    }
    if (!/^[A-Z][A-Z0-9_]{1,19}$/.test(draft.roleId) || !draft.name.trim()) {
      setValidation('역할 ID는 대문자·숫자·_로 2~20자, 역할 이름은 1~60자로 입력하세요.');
      return;
    }
    save.mutate(draft);
  }
  const visible = (roles.data ?? []).filter(
    (value) =>
      `${value.name} ${value.roleId}`.toLowerCase().includes(search.toLowerCase()) &&
      (status === 'all' || value.enabled === (status === 'true')),
  );

  return (
    <>
      <div className={`role-management${tab === 'users' ? ' role-management--users' : ''}`}>
        <Card
          role="region"
          aria-label="역할 목록"
          title="역할 목록"
          extra={
            <Button
              type="primary"
              aria-label="역할 등록"
              icon={<PlusOutlined aria-hidden="true" />}
              onClick={() => open()}
            >
              등록
            </Button>
          }
        >
          <div className="role-list-filters">
            <Form.Item label="역할 검색" htmlFor="role-list-search" layout="vertical">
              <Input
                id="role-list-search"
                aria-label="역할 검색"
                placeholder="역할 이름·ID"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </Form.Item>
            <Form.Item label="사용 여부" htmlFor="settings-role-status-filter" layout="vertical">
              <Select
                id="settings-role-status-filter"
                aria-label="역할 사용 여부"
                value={status}
                onChange={setStatus}
                options={[
                  { value: 'all', label: '전체 상태' },
                  { value: 'true', label: '사용' },
                  { value: 'false', label: '미사용' },
                ]}
              />
            </Form.Item>
          </div>
          {roles.isPending ? (
            <Loading />
          ) : roles.isError ? (
            <Failure />
          ) : (
            <List
              dataSource={visible}
              locale={{ emptyText: '검색 결과가 없습니다.' }}
              renderItem={(value) => (
                <List.Item
                  key={value.roleId}
                  className={`role-option${selected === value.roleId ? ' role-option--selected' : ''}`}
                  actions={[
                    ...(!value.builtin
                      ? [
                          <Button
                            key="edit"
                            type="link"
                            aria-label={`${value.name} 수정`}
                            onClick={() => open(value)}
                          >
                            수정
                          </Button>,
                          <Button
                            key="delete"
                            type="link"
                            danger
                            aria-label={`${value.name} 삭제`}
                            onClick={() => {
                              remove.reset();
                              setDeleting(value);
                            }}
                          >
                            삭제
                          </Button>,
                        ]
                      : []),
                    <Button
                      key="members"
                      className="role-member-count"
                      icon={<UserOutlined aria-hidden="true" />}
                      aria-label={`${value.name} 사용자 ${value.userCount}명`}
                      onClick={() => {
                        setSelected(value.roleId);
                        setTab('users');
                      }}
                    >
                      {value.userCount}명
                    </Button>,
                  ]}
                >
                  <Button
                    type="text"
                    aria-pressed={selected === value.roleId}
                    onClick={() => setSelected(value.roleId)}
                  >
                    <span className="role-option__identity">
                      <span className="role-option__title">
                        {value.name}
                        <span className="role-option__status">
                          {value.enabled ? '사용' : '미사용'}
                        </span>
                      </span>
                      <span className="role-option__id">{value.roleId}</span>
                    </span>
                  </Button>
                </List.Item>
              )}
            />
          )}
        </Card>
        <Card role="region" aria-label="선택 역할 관리">
          {role && (
            <>
              <div className="role-detail-heading">
                <Typography.Title level={4}>
                  {role.name} · {role.roleId}
                </Typography.Title>
                <Button disabled={role.builtin} onClick={() => open(role)}>
                  역할 수정
                </Button>
              </div>
              <Typography.Paragraph type="secondary">
                {role.description || `${roleLabels[role.baseRole]} 기준 권한`} ·{' '}
                {role.enabled ? '사용' : '미사용'} · {role.roleId}
              </Typography.Paragraph>
              <Tabs
                activeKey={tab}
                onChange={(key) => setTab(key as 'menus' | 'users')}
                tabBarExtraContent={null}
                items={[
                  {
                    key: 'menus',
                    label: '메뉴 권한',
                    children: tab === 'menus' && (
                      <PermissionSettingsTab
                        key={role.roleId}
                        selectedRole={role.roleId}
                        baseRole={role.baseRole}
                      />
                    ),
                  },
                  {
                    key: 'users',
                    label: '사용자 배정',
                    children: tab === 'users' && <RoleUsers key={role.roleId} role={role} />,
                  },
                ]}
              />
            </>
          )}
        </Card>
      </div>
      {draft && (
        <SettingsDialog
          wide
          id="role-settings"
          title={editing ? '역할 수정' : '역할 등록'}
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
          <LabeledField id="role-id" label="역할 ID">
            <Input
              id="role-id"
              placeholder="예: MONITOR_VIEWER"
              value={draft.roleId}
              maxLength={20}
              disabled={editing}
              onChange={(event) => setDraft({ ...draft, roleId: event.target.value.toUpperCase() })}
            />
          </LabeledField>
          <LabeledField id="role-name" label="역할 이름">
            <Input
              id="role-name"
              placeholder="예: 모니터링 조회 담당"
              value={draft.name}
              maxLength={60}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </LabeledField>
          <LabeledField id="role-description" label="설명">
            <Input
              id="role-description"
              placeholder="역할의 용도와 담당 범위 (선택)"
              value={draft.description}
              maxLength={500}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </LabeledField>
          <LabeledField id="role-base" label="기준 권한">
            <Select
              id="role-base"
              value={draft.baseRole}
              disabled={editing}
              onChange={(value) => setDraft({ ...draft, baseRole: value as RoleWrite.baseRole })}
              options={[
                { value: 'VIEWER', label: '조회용' },
                { value: 'OPERATOR', label: '운영용' },
              ]}
            />
          </LabeledField>
          <BooleanSelect
            id="role-enabled"
            label="사용 여부"
            value={draft.enabled}
            trueLabel="사용"
            falseLabel="미사용"
            onChange={(enabled) => setDraft({ ...draft, enabled })}
          />
          <p className="monitor-form-note">
            조회용은 변경·실행이 제한됩니다. 등록 후 기준 권한은 변경할 수 없습니다. 미사용 역할의
            사용자는 로그인과 API 접근이 차단됩니다.
          </p>
        </SettingsDialog>
      )}
      {deleting && (
        <SettingsDialog
          id="role-delete"
          title="역할 삭제"
          submitLabel="삭제"
          isOpen
          isPending={remove.isPending}
          onClose={() => {
            if (!remove.isPending) {
              setDeleting(undefined);
            }
          }}
          onSubmit={() => remove.mutate(deleting.roleId)}
          failed={remove.isError}
          error={remove.error}
        >
          <p>{deleting.name} 역할을 삭제하시겠습니까? 배정된 사용자가 있으면 삭제할 수 없습니다.</p>
        </SettingsDialog>
      )}
    </>
  );
}

function RoleUsers({ role }: { role: ManagedRole }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['role-users', role.roleId],
    queryFn: () => DefaultService.listRoleUsers({ roleId: role.roleId }),
  });
  const [draft, setDraft] = useState<string[]>();
  const [search, setSearch] = useState('');
  const values =
    draft ?? query.data?.filter((user) => user.assigned).map((user) => user.username) ?? [];
  const save = useMutation({
    mutationFn: () => DefaultService.assignRoleUsers({ roleId: role.roleId, requestBody: values }),
    onSuccess: async () => {
      setDraft(undefined);
      await Promise.all(
        ['roles', 'role-users', 'users', 'session', 'audit'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  return (
    <div className="role-users">
      <div className="role-users__toolbar">
        <Input
          aria-label="배정 사용자 검색"
          placeholder="계정 ID 검색"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <span className="role-users__count">선택 {values.length}명</span>
        <Button
          type="primary"
          disabled={!draft || !role.enabled}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          배정 저장
        </Button>
      </div>
      <p className="settings-help">
        선택한 사용자는 이 역할로 이동합니다. 해제하면 조회자로 돌아가며, 담당 프로젝트는
        유지됩니다. 관리자 권한 해제는 사용자 관리에서 진행하세요.
      </p>
      {save.isError && <Alert type="error" message="사용자 배정을 저장하지 못했습니다." />}
      {save.isSuccess && <Alert type="success" message="사용자 배정을 저장했습니다." />}
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <Failure />
      ) : (
        <List
          className="role-users__list"
          locale={{ emptyText: '검색 조건에 맞는 사용자가 없습니다.' }}
          dataSource={query.data.filter((user) =>
            user.username.toLowerCase().includes(search.toLowerCase()),
          )}
          renderItem={(user) => (
            <List.Item key={user.username} data-selected={values.includes(user.username)}>
              <Checkbox
                aria-label={`${user.username} 사용자 배정`}
                checked={values.includes(user.username)}
                disabled={
                  save.isPending ||
                  !role.enabled ||
                  user.role === 'ADMIN' ||
                  (role.roleId === 'VIEWER' && user.assigned)
                }
                onChange={(event) => {
                  save.reset();
                  setDraft(
                    event.target.checked
                      ? [...values, user.username]
                      : values.filter((name) => name !== user.username),
                  );
                }}
              >
                <span className="role-users__avatar" aria-hidden="true">
                  <UserOutlined />
                </span>
                <span className="role-users__identity">
                  <strong>{user.username}</strong>
                  <small>
                    {roleLabels[user.role] ?? user.role} · {user.enabled ? '사용 중' : '사용 중지'}
                  </small>
                </span>
              </Checkbox>
              <span className="role-users__state">
                {user.role === 'ADMIN'
                  ? '관리자 보호'
                  : values.includes(user.username)
                    ? '선택됨'
                    : '미선택'}
              </span>
            </List.Item>
          )}
        />
      )}
    </div>
  );
}
