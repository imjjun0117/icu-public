import { Button, Checkbox, Input, Select, Surface, PageNavigation } from '../../../components/ui';
// 역할 목록 선택 후 메뉴 권한 및 사용자 배정 관리
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DefaultService, type ManagedRole, RoleWrite } from '../../../generated';
import { Alert, Modal, List, Tabs } from 'antd';
import { SearchOutlined, UserOutlined } from '@ant-design/icons';
import { Failure, Loading } from '../../../components/QueryState';
import { BooleanSelect, LabeledField, SettingsDialog } from '../forms';
import '../projects/project-management.css';
import './roles.css';
import PermissionSettingsTab, { useRolePermissions, menuTitle } from './PermissionSettingsTab';
import { roleLabels } from '../../../components/PermissionContext';

export default function RoleManager({ readOnly = false }: { readOnly?: boolean }) {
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
      setSearch('');
      setStatus('all');
      setTab('menus');
      await refresh();
      const index =
        client
          .getQueryData<ManagedRole[]>(['roles'])
          ?.findIndex((r) => r.roleId === value.roleId) ?? 0;
      setPage(Math.floor(Math.max(0, index) / pageSize) + 1);
      setDraft(undefined);
    },
  });
  const remove = useMutation({
    mutationFn: (roleId: string) => DefaultService.deleteRole({ roleId }),
    onSuccess: async () => {
      setDeleting(undefined);
      setSelected('OPERATOR');
      setPage(1);
      setSearch('');
      setStatus('all');
      setTab('menus');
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
    if (draft.roleId === 'VIEWER') {
      setValidation('사용할 수 없는 역할 ID입니다.');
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

  const pageSize = 10;
  const [page, setPage] = useState(1);
  const [limited, setLimited] = useState(false);
  const [members, setMembers] = useState<string[]>();
  const [modal, holder] = Modal.useModal();
  const current = Math.min(page, Math.max(1, Math.ceil(visible.length / pageSize)));
  const pageRows = visible.slice((current - 1) * pageSize, current * pageSize);
  const role = pageRows.find((r) => r.roleId === selected) ?? pageRows[0];
  const editor = useRolePermissions(role);
  // 목록이 갱신돼 선택된 역할이 바뀐 경우에도 임시 변경을 다른 역할로 옮기지 않는다.
  const [editingId, setEditingId] = useState(role?.roleId);
  if (editingId !== role?.roleId) {
    setEditingId(role?.roleId);
    setMembers(undefined);
    editor.clearEdits();
  }
  const dirty = !!editor.changed.length || !!members;
  const locked = readOnly || editor.save.isPending || roles.isError;
  function navigate(action: () => void) {
    if (editor.save.isPending) return;
    function proceed() {
      editor.reset();
      setMembers(undefined);
      setLimited(false);
      action();
    }
    if (!dirty) return proceed();
    modal.confirm({
      title: '저장하지 않은 변경을 취소할까요?',
      icon: null,
      okText: '변경 취소 후 이동',
      cancelText: '돌아가기',
      onOk: proceed,
    });
  }
  function choose(r: ManagedRole, next: 'users' | 'menus') {
    if (r.roleId === role?.roleId && tab === next) return;
    navigate(() => {
      setSelected(r.roleId);
      setTab(next);
    });
  }
  if (roles.isPending) return <Loading />;
  if (roles.isError) return <Failure />;
  const summary = (
    <>
      {editor.changed.map((row) => (
        <div className="role-delta" key={row.menuId}>
          <span>{menuTitle(row)}</span>
          <span>{editor.allowed(row) ? '미허용 → 허용' : '허용 → 해제'}</span>
        </div>
      ))}
    </>
  );
  return (
    <>
      {holder}
      <Surface className="project-work" bodyClassName="project-split role-management">
        <section className="project-list" aria-label="역할 목록">
          <header className="project-bar">
            <h2>
              역할 목록 <em>{visible.length}</em>
            </h2>
            {!readOnly && (
              <Button type="primary" onClick={() => navigate(() => open())}>
                역할 등록
              </Button>
            )}
          </header>
          <div className="role-filters">
            <Input
              prefix={<SearchOutlined />}
              aria-label="역할 검색"
              placeholder="역할명 또는 ID 검색"
              value={search}
              allowClear
              disabled={dirty || editor.save.isPending}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
                setLimited(false);
              }}
            />
            <Select
              aria-label="사용 여부"
              value={status}
              disabled={dirty || editor.save.isPending}
              onChange={(value) => {
                setPage(1);
                setStatus(value);
                setLimited(false);
              }}
              options={[
                { value: 'all', label: '전체 상태' },
                { value: 'true', label: '사용' },
                { value: 'false', label: '미사용' },
              ]}
            />
          </div>
          <div className="project-scroll">
            <table aria-label="등록 역할">
              <thead>
                <tr>
                  <th>역할명</th>
                  <th>상태</th>
                  <th>사용자</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => (
                  <tr key={r.roleId} aria-selected={r.roleId === role?.roleId}>
                    <td>
                      <button
                        className="project-row"
                        aria-label={r.name + ' 역할 선택'}
                        aria-pressed={r.roleId === role?.roleId}
                        onClick={() => choose(r, 'menus')}
                      >
                        <strong>{r.name}</strong>
                        <small>{r.roleId}</small>
                      </button>
                    </td>
                    <td>
                      <span className="project-status" data-enabled={r.enabled}>
                        {r.enabled ? '사용' : '미사용'}
                      </span>
                    </td>
                    <td>
                      <button
                        className="project-hit"
                        aria-label={r.name + ' 사용자 ' + r.userCount + '명'}
                        onClick={() => choose(r, 'users')}
                      >
                        {r.userCount}명
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!pageRows.length && <p className="role-empty">검색 결과가 없습니다.</p>}
          </div>
          {visible.length > pageSize && (
            <PageNavigation
              page={current}
              pageCount={Math.ceil(visible.length / pageSize)}
              label="역할 목록 페이지 이동"
              onChange={(p) => navigate(() => setPage(p))}
            />
          )}
          {!!editor.changed.length && (
            <div className="role-pending">
              <h3>
                저장 전 변경 사항 <em>{editor.changed.length}</em>
              </h3>
              {editor.changed.map((row) => (
                <div className="role-delta" key={row.menuId}>
                  <span>{menuTitle(row)}</span>
                  <span>{editor.allowed(row) ? '허용' : '해제'}</span>
                  <button
                    className="project-hit"
                    disabled={locked}
                    onClick={() => editor.change(row, row.canRead)}
                  >
                    되돌리기
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
        <section aria-label="선택 역할 관리" className="role-panel">
          {!role ? (
            <p className="role-empty">표시할 역할이 없습니다.</p>
          ) : (
            <>
              <header className="project-bar">
                <h2>
                  {role.name}
                  <span>
                    {role.baseRole === 'ADMIN'
                      ? '전체 관리'
                      : role.baseRole === 'OPERATOR'
                        ? '조회 및 변경·실행'
                        : '조회 전용'}
                  </span>
                </h2>
                {!role.builtin && !readOnly && (
                  <div className="project-actions">
                    <Button
                      aria-label={role.name + ' 수정'}
                      onClick={() => navigate(() => open(role))}
                    >
                      역할 수정
                    </Button>
                    <Button
                      danger
                      disabled={role.userCount > 0}
                      aria-label={role.name + ' 삭제'}
                      onClick={() =>
                        navigate(() => {
                          remove.reset();
                          setDeleting(role);
                        })
                      }
                    >
                      삭제
                    </Button>
                  </div>
                )}
              </header>
              {role.description && <p className="role-description">{role.description}</p>}
              <Tabs
                activeKey={tab}
                onChange={(key) => choose(role, key === 'users' ? 'users' : 'menus')}
                tabBarExtraContent={
                  tab === 'menus' && role.roleId !== 'ADMIN' ? (
                    <Checkbox checked={limited} onChange={(e) => setLimited(e.target.checked)}>
                      미허용만
                    </Checkbox>
                  ) : null
                }
                items={[
                  {
                    key: 'menus',
                    label: (
                      <>
                        메뉴 권한{' '}
                        <em>
                          {editor.visible.filter(editor.allowed).length} / {editor.visible.length}
                        </em>
                      </>
                    ),
                  },
                  {
                    key: 'users',
                    label: (
                      <>
                        사용자 배정 <em>{role.userCount}</em>
                      </>
                    ),
                  },
                ]}
              />
              {tab === 'menus' ? (
                <>
                  <PermissionSettingsTab
                    editor={editor}
                    limited={limited}
                    locked={locked || role.roleId === 'ADMIN'}
                  />
                  <footer className="project-actions">
                    <span role="status">
                      {editor.save.isError
                        ? '권한을 저장하지 못했습니다.'
                        : editor.save.isSuccess
                          ? '저장했습니다.'
                          : readOnly
                            ? '조회 전용'
                            : role.roleId === 'ADMIN'
                              ? '관리자는 모든 메뉴를 사용할 수 있습니다.'
                              : editor.changed.length
                                ? '변경 ' +
                                  editor.changed.length +
                                  '건 · 적용 대상 ' +
                                  role.userCount +
                                  '명'
                                : ''}
                    </span>
                    {!readOnly && role.roleId !== 'ADMIN' && (
                      <>
                        <Button disabled={locked || !editor.changed.length} onClick={editor.reset}>
                          취소
                        </Button>
                        <Button
                          type="primary"
                          disabled={locked || !editor.changed.length || editor.query.isError}
                          loading={editor.save.isPending}
                          onClick={() =>
                            modal.confirm({
                              title: role.name + ' 권한 변경',
                              icon: null,
                              content: (
                                <>
                                  <p>
                                    {role.userCount
                                      ? '배정된 사용자 ' + role.userCount + '명에게 적용됩니다.'
                                      : '현재 배정된 사용자가 없습니다.'}
                                  </p>
                                  {summary}
                                </>
                              ),
                              okText: '권한 저장',
                              cancelText: '취소',
                              onOk: () => editor.save.mutate(),
                            })
                          }
                        >
                          저장
                        </Button>
                      </>
                    )}
                  </footer>
                </>
              ) : (
                <RoleUsers
                  key={role.roleId}
                  role={role}
                  readOnly={readOnly}
                  draft={members}
                  setDraft={setMembers}
                />
              )}
            </>
          )}
        </section>
      </Surface>
      {!readOnly && draft && (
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
              placeholder="예: NIGHT_OPS"
              value={draft.roleId}
              maxLength={20}
              disabled={editing}
              onChange={(event) => setDraft({ ...draft, roleId: event.target.value.toUpperCase() })}
            />
          </LabeledField>
          <LabeledField id="role-name" label="역할 이름">
            <Input
              id="role-name"
              placeholder="예: 야간 담당자"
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
                { value: 'VIEWER', label: '조회 전용' },
                { value: 'OPERATOR', label: '조회 및 변경·실행' },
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
            등록 후 기준 권한은 변경할 수 없습니다. 미사용 역할의 사용자는 로그인과 API 접근이
            차단됩니다.
          </p>
        </SettingsDialog>
      )}
      {!readOnly && deleting && (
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

function RoleUsers({
  role,
  readOnly,
  draft,
  setDraft,
}: {
  role: ManagedRole;
  readOnly: boolean;
  draft?: string[];
  setDraft: (value: string[] | undefined) => void;
}) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['role-users', role.roleId],
    queryFn: () => DefaultService.listRoleUsers({ roleId: role.roleId }),
  });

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
        {draft && (
          <Button disabled={save.isPending} onClick={() => setDraft(undefined)}>
            취소
          </Button>
        )}
        <Button
          type="primary"
          disabled={readOnly || !draft || !role.enabled || save.isPending || query.isError}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          배정 저장
        </Button>
      </div>
      <p className="settings-help">
        {role.roleId === 'ADMIN'
          ? '관리자 배정 시 모든 프로젝트에 접근하며 기존 프로젝트 지정이 해제됩니다.'
          : '역할을 바꾸려면 옮길 역할에서 사용자를 선택하세요.'}{' '}
        관리자 해제는 사용자 관리에서만 가능합니다.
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
                  readOnly ||
                  user.assigned
                }
                onChange={(event) => {
                  save.reset();
                  const next = event.target.checked
                    ? [...values, user.username]
                    : values.filter((name) => name !== user.username);
                  setDraft(
                    next.length === query.data.filter((u) => u.assigned).length ? undefined : next,
                  );
                }}
              >
                <span className="role-users__avatar" aria-hidden="true">
                  <UserOutlined />
                </span>
                <span className="role-users__identity">
                  <strong>{user.username}</strong>
                  <small>
                    {user.role === 'VIEWER'
                      ? '역할 재지정 필요'
                      : (roleLabels[user.role] ?? user.role) +
                        ' · ' +
                        (user.enabled ? '사용 중' : '사용 중지')}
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
