import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Modal } from 'antd';
import { RightOutlined, SearchOutlined } from '@ant-design/icons';
import { useEffect, useRef, useState } from 'react';
import { createUser, getProjects, getUsers, updateUser } from '../../../api';
import { DashboardFrame } from '../../../components/DashboardFrame';
import { roleLabels, usePermissions } from '../../../components/PermissionContext';
import { Failure, Loading } from '../../../components/QueryState';
import {
  TabButton,
  Button,
  Checkbox,
  Input,
  PageNavigation,
  Select,
  Surface,
  Switch,
} from '../../../components/ui';
import { ApiError, DefaultService, type ManagedUser, type UserWrite } from '../../../generated';
import { formatDateTime } from '../../../utils/format';
import './users.css';

const pageSize = 8;
const states = ['전체', '사용', '중지'] as const;

function values(user?: ManagedUser): UserWrite {
  return {
    username: user?.username ?? '',
    name: user?.name ?? '',
    email: user?.email ?? '',
    role: user?.role === 'VIEWER' ? '' : (user?.role ?? ''),
    enabled: user?.enabled ?? true,
    projectIds: user?.role === 'ADMIN' ? [] : (user?.project_ids ?? []),
  };
}

export default function UserSettingsPage({ readOnly = false }: { readOnly?: boolean }) {
  return (
    <DashboardFrame className="user-workspace" title="사용자 관리" scope="none">
      <Surface className="user-panel" bodyClassName="user-body">
        <Accounts readOnly={readOnly} />
      </Surface>
    </DashboardFrame>
  );
}

function Accounts({ readOnly }: { readOnly: boolean }) {
  const client = useQueryClient();
  const { username } = usePermissions();
  const users = useQuery({ queryKey: ['users', 'all'], queryFn: getUsers });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => DefaultService.listRoles() });
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const [status, setStatus] = useState<(typeof states)[number]>('전체');
  const [role, setRole] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState<UserWrite>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [issued, setIssued] = useState<{ username: string; password: string }>();
  const [copyStatus, setCopyStatus] = useState('');
  const [modal, holder] = Modal.useModal();
  const editor = useRef<HTMLFormElement>(null);

  function revealEditor() {
    if (window.matchMedia('(max-width: 1050px)').matches) {
      requestAnimationFrame(() => editor.current?.scrollIntoView?.({ block: 'start' }));
    }
  }

  useEffect(() => {
    if (readOnly) {
      setCreating(false);
      setDraft(undefined);
      setNotice('');
      setError('');
    }
  }, [readOnly]);
  useEffect(() => {
    if (!draft && !issued) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [draft, issued]);

  if (
    (!users.data && users.isError) ||
    (!roles.data && roles.isError) ||
    (!projects.data && projects.isError)
  )
    return <Failure message="사용자 설정을 불러오지 못했습니다." />;
  if (!users.data || !roles.data || !projects.data) return <Loading />;

  const roleOptions = roles.data.map((r) => ({
    value: r.roleId,
    label: r.name,
    disabled: !r.enabled,
  }));
  const projectOptions = projects.data.items;
  const projectNames = new Map(projectOptions.map((p) => [p.project_id, p.display_name]));
  const query = search.trim().toLowerCase();
  const matched = users.data.filter(
    (u) =>
      (!role || u.role === role) &&
      [u.username, u.name, u.email].some((text) => text?.toLowerCase().includes(query)),
  );
  const enabled = matched.filter((u) => u.enabled);
  const grouped = { 전체: matched, 사용: enabled, 중지: matched.filter((u) => !u.enabled) };
  const filtered = grouped[status];
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pageCount);
  const rows = filtered.slice((current - 1) * pageSize, current * pageSize);
  const active =
    draft && !creating
      ? users.data.find((u) => u.username === draft.username)
      : (rows.find((u) => u.username === selected) ?? rows[0]);
  const self = !creating && active?.username === username;
  const form = draft ?? values(creating ? undefined : active);
  const stale = users.isError || roles.isError || projects.isError;
  const locked = busy || readOnly || stale;
  const dirty =
    !!draft && JSON.stringify(form) !== JSON.stringify(values(creating ? undefined : active));

  function clear() {
    setCreating(false);
    setDraft(undefined);
    setError('');
    setNotice('');
  }
  function navigate(action: () => void) {
    if (busy) return;
    const proceed = () => {
      clear();
      action();
    };
    if (!dirty) return proceed();
    modal.confirm({
      title: '작성한 내용을 취소할까요?',
      icon: null,
      okText: '계속',
      cancelText: '돌아가기',
      onOk: proceed,
    });
  }
  function filter(action: () => void) {
    navigate(() => {
      action();
      setPage(1);
      setSelected('');
    });
  }
  function change(update: Partial<UserWrite>) {
    setDraft({ ...form, ...update });
    setNotice('');
    setError('');
  }

  async function submit(reset = false) {
    if (locked) return;
    const value = {
      ...form,
      username: form.username.trim(),
      name: form.name?.trim() || undefined,
      email: form.email?.trim() || undefined,
      projectIds: form.role === 'ADMIN' ? [] : form.projectIds,
    };
    if (!reset && !value.role) return setError('역할을 선택하세요.');
    if (!reset && !/^[A-Za-z0-9][A-Za-z0-9._@-]{1,79}$/.test(value.username)) {
      return setError('아이디는 영문이나 숫자로 시작하고 . _ @ - 를 포함해 2~80자로 입력하세요.');
    }
    if (
      !reset &&
      (((creating || active?.name) && !value.name) ||
        ((creating || active?.email) && !value.email) ||
        (value.email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value.email)))
    ) {
      return setError('이름과 이메일을 확인하세요.');
    }
    setBusy(true);
    setError('');
    try {
      const result = reset
        ? await DefaultService.resetUserPassword({ username: value.username })
        : creating
          ? await createUser(value)
          : await updateUser(value);
      if (result) {
        setIssued({ username: value.username, password: result.temporaryPassword });
        setCopyStatus('');
      }
      if (creating) {
        setSearch('');
        setRole('');
        setStatus('전체');
      }
      clear();
      setSelected(value.username);
      if (!result) setNotice('저장했습니다.');
      await Promise.all(
        ['users', 'roles', 'role-users', 'audit', 'session'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      if (creating) {
        const accounts = client.getQueryData<ManagedUser[]>(['users', 'all']);
        const index = accounts?.findIndex((u) => u.username === value.username) ?? -1;
        setPage(index < 0 ? 1 : Math.floor(index / pageSize) + 1);
      }
    } catch (failure) {
      setError(
        failure instanceof ApiError && failure.status === 409
          ? '이미 사용 중인 아이디입니다.'
          : reset
            ? '비밀번호를 초기화하지 못했습니다. 계정 상태를 확인하세요.'
            : '저장하지 못했습니다. 입력 정보와 권한을 확인하세요.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {holder}
      <div className="user-list">
        <header>
          <h2>사용자 목록</h2>
          {!readOnly && (
            <Button
              intent="primary"
              disabled={locked || creating}
              onClick={() =>
                navigate(() => {
                  setCreating(true);
                  revealEditor();
                })
              }
            >
              계정 발급
            </Button>
          )}
        </header>
        <div className="user-tools">
          <div role="group" aria-label="계정 상태">
            {states.map((s) => (
              <TabButton
                count={grouped[s].length}
                key={s}
                aria-pressed={status === s}
                onClick={() => status !== s && filter(() => setStatus(s))}
              >
                {s}
              </TabButton>
            ))}
          </div>
          <Select
            aria-label="역할 필터"
            value={role}
            onChange={(v) => filter(() => setRole(v))}
            options={[
              { label: '전체 역할', value: '' },
              ...roleOptions.map(({ label, value }) => ({ label, value })),
            ]}
          />
          <Input
            prefix={<SearchOutlined />}
            aria-label="사용자 검색"
            placeholder="아이디·이름·이메일 검색"
            allowClear
            value={search}
            onChange={(e) => {
              const text = e.target.value;
              filter(() => setSearch(text));
            }}
          />
        </div>
        <table aria-label="사용자 목록">
          <thead>
            <tr>
              {['사용자', '역할', '담당 프로젝트', '상태', '최근 변경', ''].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => {
              const names = u.project_ids.map((id) => projectNames.get(id) ?? id);
              const selectedRow = !creating && active?.username === u.username;
              const select = () => {
                if (selectedRow) return revealEditor();
                navigate(() => {
                  setSelected(u.username);
                  revealEditor();
                });
              };
              return (
                <tr key={u.username} data-selected={selectedRow} onClick={select}>
                  <td>
                    <button
                      type="button"
                      aria-pressed={selectedRow}
                      aria-label={u.username + ' 계정 설정'}
                      title={u.name || u.username}
                    >
                      {u.name || u.username}
                      {u.username === username && <small>내 계정</small>}
                    </button>
                    {u.name && <span>{u.username}</span>}
                  </td>
                  <td>
                    {u.role === 'VIEWER'
                      ? '역할 재지정 필요'
                      : u.role_name || roleLabels[u.role] || u.role}
                  </td>
                  <td title={names.join(', ')}>
                    {u.role === 'ADMIN'
                      ? '전체 프로젝트'
                      : names.length > 1
                        ? names[0] + ' 외 ' + (names.length - 1) + '개'
                        : names[0] || '미지정'}
                  </td>
                  <td>
                    <span className="account-state" data-enabled={u.enabled}>
                      {u.enabled ? '사용' : '중지'}
                    </span>
                  </td>
                  <td title={formatDateTime(u.updated_at)}>
                    {formatDateTime(u.updated_at, false)}
                  </td>
                  <td>
                    <RightOutlined aria-hidden />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && (
          <p className="account-empty">
            {users.data.length ? '검색 결과가 없습니다.' : '등록된 사용자가 없습니다.'}
          </p>
        )}
        <footer>
          <span>{filtered.length}명</span>
          {pageCount > 1 && (
            <PageNavigation
              page={current}
              pageCount={pageCount}
              label="사용자 목록 페이지 이동"
              onChange={(v) =>
                navigate(() => {
                  setPage(v);
                  setSelected('');
                })
              }
            />
          )}
        </footer>
      </div>
      {creating || active ? (
        <form
          ref={editor}
          className="account-editor"
          aria-label={creating ? '계정 발급' : '계정 설정'}
          onSubmit={(e) => {
            e.preventDefault();
            if (creating || dirty) void submit();
          }}
        >
          <header>
            <h2>{creating ? '계정 발급' : '계정 설정'}</h2>
            {!creating && (
              <label>
                계정 사용
                <Switch
                  size="small"
                  aria-label="계정 사용"
                  checked={form.enabled}
                  disabled={locked || self}
                  onChange={(enabled) => change({ enabled })}
                />
              </label>
            )}
          </header>
          <div className="account-fields" key={creating ? 'new' : active?.username}>
            <div>
              <label htmlFor="user-id">아이디</label>
              <Input
                id="user-id"
                autoComplete="off"
                value={form.username}
                disabled={!creating || locked}
                required
                maxLength={80}
                onChange={(e) => change({ username: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="user-name">이름</label>
              <Input
                id="user-name"
                value={form.name}
                disabled={locked}
                required={creating || !!active?.name}
                maxLength={80}
                onChange={(e) => change({ name: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="user-email">이메일</label>
              <Input
                id="user-email"
                type="email"
                value={form.email}
                disabled={locked}
                required={creating || !!active?.email}
                maxLength={254}
                onChange={(e) => change({ email: e.target.value })}
              />
            </div>
            <div>
              <label htmlFor="user-role">역할</label>
              {!creating && active?.role === 'VIEWER' && !form.role && (
                <p role="status">기존 역할이 종료되었습니다. 로그인하려면 새 역할을 지정하세요.</p>
              )}
              <Select
                id="user-role"
                aria-label="역할"
                placeholder="역할 선택"
                value={form.role || undefined}
                disabled={locked || self}
                options={roleOptions}
                onChange={(role) => change({ role })}
              />
            </div>
            <div>
              <h3>
                담당 프로젝트{form.role !== 'ADMIN' && <small>{form.projectIds.length}</small>}
              </h3>
              {form.role === 'ADMIN' ? (
                <p>전체 프로젝트</p>
              ) : (
                <div className="account-projects">
                  {projectOptions.map((p) => (
                    <Checkbox
                      key={p.project_id}
                      disabled={locked}
                      checked={form.projectIds.includes(p.project_id)}
                      onChange={(e) =>
                        change({
                          projectIds: e.target.checked
                            ? [...form.projectIds, p.project_id]
                            : form.projectIds.filter((id) => id !== p.project_id),
                        })
                      }
                    >
                      {p.display_name}
                    </Checkbox>
                  ))}
                  {!projectOptions.length && <p>등록된 프로젝트가 없습니다.</p>}
                </div>
              )}
            </div>
          </div>
          {stale && <p role="alert">최신 정보를 불러오지 못했습니다. 다시 조회해 주세요.</p>}
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {!readOnly && (
            <footer>
              {!creating && !self && (
                <Button
                  disabled={locked || dirty || !form.enabled || !form.role}
                  onClick={() =>
                    modal.confirm({
                      title: '비밀번호를 초기화할까요?',
                      icon: null,
                      content:
                        form.username + ' 계정의 기존 접속이 종료되고 임시 비밀번호가 발급됩니다.',
                      okText: '초기화',
                      cancelText: '취소',
                      onOk: () => submit(true),
                    })
                  }
                >
                  비밀번호 초기화
                </Button>
              )}
              <Button onClick={clear} disabled={busy || (!creating && !dirty)}>
                취소
              </Button>
              <Button
                htmlType="submit"
                intent="primary"
                loading={busy}
                disabled={locked || (!creating && !dirty)}
              >
                {creating ? '발급' : '저장'}
              </Button>
            </footer>
          )}
        </form>
      ) : (
        <p className="account-empty">선택한 사용자가 없습니다.</p>
      )}
      {issued && (
        <Modal
          title="임시 비밀번호"
          open
          mask={{ closable: false }}
          closable={false}
          keyboard={false}
          footer={
            <Button intent="primary" onClick={() => setIssued(undefined)}>
              확인
            </Button>
          }
        >
          <p>{issued.username} · 첫 로그인에 한 번만 사용할 수 있습니다.</p>
          <Input
            aria-label="임시 비밀번호"
            readOnly
            value={issued.password}
            onFocus={(e) => e.target.select()}
            suffix={
              <Button
                intent="text"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(issued.password);
                    setCopyStatus('복사했습니다.');
                  } catch {
                    setCopyStatus('비밀번호를 선택해 직접 복사하세요.');
                  }
                }}
              >
                복사
              </Button>
            }
          />
          <p role="status">{copyStatus || '이 창을 닫으면 다시 볼 수 없습니다.'}</p>
        </Modal>
      )}
    </>
  );
}
