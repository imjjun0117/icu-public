import { useContext, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Dropdown, Modal, message } from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckOutlined,
  DownOutlined,
  HolderOutlined,
  FolderOutlined,
  LinkOutlined,
  PlusOutlined,
  SearchOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { DashboardFrame } from '../../../components/DashboardFrame';
import { NavigationPreview, navigation, settingsItems } from '../../../components/WorkspaceLnb';
import { Failure, Loading } from '../../../components/QueryState';
import {
  Button,
  Checkbox,
  Input,
  Segmented,
  Select,
  Surface,
  Switch,
} from '../../../components/ui';
import {
  DefaultService,
  type ManagedMenu,
  type MenuPermission,
  type ManagedRole,
} from '../../../generated';
import './menus.css';

type Draft = { item: ManagedMenu; position: number; roles: string[] };
const custom = (m: ManagedMenu) => m.menuId.startsWith('nav_');
const fixed = (m: ManagedMenu) => m.menuId.startsWith('admin_');
const sub = (m: ManagedMenu) => m.menuId.startsWith('settings_') || fixed(m);
const canParent = (m: ManagedMenu) => !sub(m) && !m.targetId;
const nameOf = (m: ManagedMenu) => (sub(m) ? m.label.replace(/^설정 · /, '') : m.label);
const parentOf = (m: ManagedMenu) =>
  m.menuId === 'settings_instances'
    ? 'settings_projects'
    : sub(m)
      ? 'settings'
      : (m.parentId ?? undefined);
const iconOf = (m: ManagedMenu) =>
  custom(m) ? (
    m.targetId != null ? (
      <LinkOutlined />
    ) : (
      <FolderOutlined />
    )
  ) : m.menuId === 'settings' ? (
    <SettingOutlined />
  ) : (
    (navigation.find((n) => n.to === m.route)?.icon ?? <SettingOutlined />)
  );
const adminPages: ManagedMenu[] = settingsItems
  .filter(({ to }) => ['users', 'roles', 'menus', 'audit'].includes(to))
  .map(({ to, label }, index) => ({
    menuId: 'admin_' + to,
    label,
    route: '/settings/' + to,
    sortOrder: 100 + index,
    enabled: true,
    canRead: true,
    canWrite: true,
  }));

export default function MenuSettingsPage({ readOnly = false }: { readOnly?: boolean }) {
  const menus = useQuery({ queryKey: ['menus'], queryFn: () => DefaultService.listMenus() });
  const permissions = useQuery({
    queryKey: ['permissions'],
    queryFn: () => DefaultService.listPermissions(),
  });
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => DefaultService.listRoles() });
  return (
    <DashboardFrame className="menu-admin" title="메뉴 관리" scope="none">
      {menus.isError || permissions.isError || roles.isError ? (
        <Failure />
      ) : !menus.data || !permissions.data || !roles.data ? (
        <Loading />
      ) : (
        <MenuEditor
          menus={menus.data}
          permissions={permissions.data}
          roles={roles.data}
          readOnly={readOnly}
        />
      )}
    </DashboardFrame>
  );
}

function MenuEditor({
  menus,
  permissions,
  roles,
  readOnly,
}: {
  menus: ManagedMenu[];
  permissions: MenuPermission[];
  roles: ManagedRole[];
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const preview = useContext(NavigationPreview);
  const [modal, holder] = Modal.useModal();
  const [toast, notifications] = message.useMessage();
  const [selected, setSelected] = useState(menus.find((m) => !parentOf(m))?.menuId);
  const [edit, setEdit] = useState<Draft>();
  const [search, setSearch] = useState('');
  const [closed, setClosed] = useState<string[]>([]);
  const [drag, setDrag] = useState<string>();
  const selectedRow = useRef<HTMLDivElement>(null);
  const all = [...menus, ...adminPages];
  const current = all.find((m) => m.menuId === selected) ?? menus.find((m) => !parentOf(m));
  const creating = edit?.item.menuId === 'nav_new';
  const peers = (m: ManagedMenu) =>
    menus.filter((x) => !sub(x) && (x.parentId ?? '') === (m.parentId ?? ''));
  function start(m: ManagedMenu): Draft {
    return {
      item: { ...m, label: nameOf(m) },
      position: peers(m).findIndex((x) => x.menuId === m.menuId),
      roles: permissions
        .filter((p) => p.menuId === m.menuId && p.canRead && p.role !== 'ADMIN')
        .map((p) => p.role),
    };
  }
  // 편집 중인 값은 화면 탐색에만 사용한다. 실제 권한은 저장 후 세션에서 다시 읽는다.
  const draft = edit ?? (current && start(current));
  const save = useMutation({
    mutationFn: async ({ item, roles, position }: Draft) => {
      const label = item.label.trim();
      if (item.menuId === 'nav_new') {
        const created = await DefaultService.createMenu({
          requestBody: {
            label,
            enabled: item.enabled,
            position,
            roles,
            parentId: item.parentId ?? undefined,
            targetId: item.targetId ?? undefined,
          },
        });
        return created.menuId;
      }
      const assigned = permissions.filter(
        (p) => p.menuId === item.menuId && p.role !== 'ADMIN' && p.canRead,
      );
      const roleChange =
        assigned.length !== roles.length || assigned.some((p) => !roles.includes(p.role));
      await DefaultService.updateMenu({
        menuId: item.menuId,
        requestBody: {
          label: sub(item) ? '설정 · ' + label : label,
          enabled: item.enabled,
          sortOrder: item.sortOrder,
          ...(!sub(item) && peers(item).findIndex((x) => x.menuId === item.menuId) !== position
            ? { position }
            : {}),
          ...(custom(item) && roleChange ? { roles } : {}),
        },
      });
      return item.menuId;
    },
    onSuccess: async (id) => {
      setEdit(undefined);
      setSelected(id);
      setSearch('');
      setClosed([]);
      await Promise.all(
        ['menus', 'permissions', 'session', 'audit'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      void toast.success('저장했습니다.');
    },
  });
  useEffect(() => {
    if (!edit || !preview) return;
    const rows = menus.filter((m) => m.menuId !== edit.item.menuId);
    const changed = { ...edit.item, label: edit.item.label.trim() || '새 메뉴' };
    if (sub(changed)) rows.push(changed);
    else {
      const list = peers(changed).filter((m) => m.menuId !== changed.menuId);
      list.splice(edit.position, 0, changed);
      const order = new Map(list.map((m, i) => [m.menuId, i]));
      rows.push(changed);
      rows.forEach((m, i) => {
        if (order.has(m.menuId)) rows[i] = { ...m, sortOrder: order.get(m.menuId)! };
      });
    }
    preview(rows.sort((a, b) => a.sortOrder - b.sortOrder));
    return () => preview(undefined);
  }, [edit, menus, preview]);
  useEffect(() => {
    if (edit) selectedRow.current?.scrollIntoView?.({ block: 'nearest' });
  }, [edit?.item.menuId, edit?.item.parentId, edit?.position]);
  if (!draft) return <Failure retryable={false} message="기본 메뉴를 불러오지 못했습니다." />;
  const { item, position } = draft;
  const disabled = readOnly || save.isPending;
  const locked = disabled || fixed(item);
  const siblings = peers(item).filter((m) => m.menuId !== item.menuId);
  const query = search.trim().toLowerCase();
  const rows = all.map((m) => (m.menuId === item.menuId ? item : m));
  if (edit && !sub(item)) {
    const idx = rows.findIndex((m) => m.menuId === item.menuId);
    if (idx >= 0) rows.splice(idx, 1);
    const next = siblings[position];
    rows.splice(next ? rows.indexOf(next) : rows.length, 0, item);
  }
  const matches = rows.filter(
    (m) => !query || [nameOf(m), m.route].some((v) => v.toLowerCase().includes(query)),
  );
  const visible = new Set(matches.map((m) => m.menuId));
  for (const m of matches) {
    let id = parentOf(m);
    while (id && !visible.has(id)) {
      visible.add(id);
      const parent = rows.find((p) => p.menuId === id);
      id = parent && parentOf(parent);
    }
  }
  const groups = rows
    .filter((m) => rows.some((n) => parentOf(n) === m.menuId))
    .map((m) => m.menuId);
  const update = (change: Partial<ManagedMenu>) =>
    setEdit({ ...draft, item: { ...item, ...change } });
  function change(run: () => void) {
    if (save.isPending) return;
    const apply = () => {
      save.reset();
      setEdit(undefined);
      run();
    };
    if (edit)
      modal.confirm({
        title: '변경사항을 버릴까요?',
        icon: null,
        okText: '버리기',
        cancelText: '계속 편집',
        onOk: apply,
      });
    else apply();
  }
  function add(parentId?: string) {
    if (disabled) return;
    change(() => {
      const entry: ManagedMenu = {
        menuId: 'nav_new',
        label: '',
        route: '',
        enabled: true,
        sortOrder: 999,
        canRead: true,
        canWrite: true,
        parentId,
        targetId: '',
      };
      setEdit({ item: entry, roles: [], position: peers(entry).length });
      setSearch('');
      setClosed([]);
    });
  }
  function move(m: ManagedMenu, to: number) {
    if (disabled || sub(m)) return;
    const apply = () => {
      setSelected(m.menuId);
      setEdit({ ...start(m), position: to });
    };
    if (m.menuId === item.menuId) setEdit({ ...(edit ?? start(m)), position: to });
    else change(apply);
  }
  function branch(parent?: string, depth = 0): React.ReactNode {
    const children = rows.filter((m) => parentOf(m) === parent && visible.has(m.menuId));
    if (!children.length) return null;
    if (parent === 'settings') children.sort((a, b) => Number(custom(a)) - Number(custom(b)));
    return (
      <ul>
        {children.map((m) => {
          const id = m.menuId;
          const hasChildren = groups.includes(id);
          const expanded = !!query || !closed.includes(id);
          const movable = !disabled && !query && !sub(m) && !creating;
          const name = nameOf(m) || '새 메뉴';
          const line = (
            <div
              className="mt-row"
              ref={id === item.menuId ? selectedRow : undefined}
              data-current={id === item.menuId}
              data-disabled={!m.enabled}
              onDragOver={(e) => {
                const from = rows.find((r) => r.menuId === drag);
                if (from && movable && parent === parentOf(from)) {
                  e.preventDefault();
                  e.currentTarget.classList.add('mt-drop');
                }
              }}
              onDragLeave={(e) => e.currentTarget.classList.remove('mt-drop')}
              onDrop={(e) => {
                e.preventDefault();
                e.currentTarget.classList.remove('mt-drop');
                const from = rows.find((r) => r.menuId === drag);
                setDrag(undefined);
                if (from && drag !== id && movable && parentOf(from) === parent)
                  move(
                    from,
                    peers(m).findIndex((r) => r.menuId === id),
                  );
              }}
            >
              {movable && (
                <span
                  className="mt-handle"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', id);
                    setDrag(id);
                  }}
                  onDragEnd={() => setDrag(undefined)}
                  title="끌어서 순서 변경"
                >
                  <HolderOutlined />
                </span>
              )}
              {hasChildren && !query && (
                <button
                  className="mt-fold"
                  aria-label={name + (expanded ? ' 접기' : ' 펼치기')}
                  aria-expanded={expanded}
                  onClick={() =>
                    setClosed(expanded ? [...closed, id] : closed.filter((x) => x !== id))
                  }
                >
                  <DownOutlined />
                </button>
              )}
              <button
                className="mt-choose"
                aria-pressed={id === item.menuId}
                title={name}
                onClick={() => {
                  if (id !== item.menuId) change(() => setSelected(id));
                }}
              >
                <span>
                  {!depth && iconOf(m)}
                  <b>{name}</b>
                </span>
                <code title={m.route}>{m.route}</code>
                {!m.enabled && <small>미사용</small>}
              </button>
            </div>
          );
          return (
            <li key={id}>
              {!disabled && canParent(m) && id !== 'nav_new' ? (
                <Dropdown
                  trigger={['contextMenu']}
                  menu={{
                    items: [{ key: 'add', label: '하위 메뉴 추가', onClick: () => add(id) }],
                  }}
                >
                  {line}
                </Dropdown>
              ) : (
                line
              )}
              {expanded && hasChildren && branch(id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }
  const isGroup = custom(item) && item.targetId == null;
  const permitted = (id: string, role: string) =>
    role === 'ADMIN' ||
    (!!menus.find((m) => m.menuId === id)?.enabled &&
      !!permissions.find((p) => p.menuId === id && p.role === role)?.canRead);
  const canSee = (m: ManagedMenu, role: string): boolean => {
    if (custom(m) && !m.enabled) return false;
    if (role === 'ADMIN') return true;
    if (!m.enabled || fixed(m)) return false;
    if (m.menuId === 'settings') return menus.some((x) => sub(x) && permitted(x.menuId, role));
    if (!custom(m))
      return !!permissions.find((p) => p.role === role && p.menuId === m.menuId)?.canRead;
    const parent = menus.find((x) => x.menuId === m.parentId);
    return (
      (!parent || canSee(parent, role)) &&
      (!m.targetId || permitted(m.targetId, role)) &&
      (m === item ? draft.roles.includes(role) : permitted(m.menuId, role))
    );
  };
  const invalid = !item.label.trim() || item.targetId === '' || position > 999;
  const targetOptions = menus
    .filter((m) => !custom(m) && m.menuId !== 'settings')
    .map((m) => ({ value: m.menuId, label: m.label + '  ·  ' + m.route }));
  const availableParents = menus.filter(canParent);
  return (
    <>
      {holder}
      {notifications}
      <div className="mt-work">
        <Surface className="mt-tree" bodyClassName="mt-body">
          <div className="mt-bar">
            <h2>
              메뉴 구조 <small>{matches.length}</small>
            </h2>
            <Input
              className="mt-search"
              aria-label="메뉴명 또는 경로 검색"
              prefix={<SearchOutlined />}
              allowClear
              placeholder="메뉴명 또는 경로 검색"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button
              type="text"
              disabled={!!query}
              onClick={() => setClosed(closed.length ? [] : groups)}
            >
              {closed.length ? '모두 펼치기' : '모두 접기'}
            </Button>
            {!readOnly && (
              <Button
                type="primary"
                disabled={save.isPending}
                icon={<PlusOutlined aria-hidden="true" />}
                onClick={() => add()}
              >
                메뉴 추가
              </Button>
            )}
          </div>
          <div className="mt-items" role="region" aria-label="메뉴 목록">
            {branch() ?? (
              <div className="mt-empty">
                검색 결과가 없습니다.
                <Button type="link" onClick={() => setSearch('')}>
                  검색 초기화
                </Button>
              </div>
            )}
          </div>
        </Surface>
        <Surface className="mt-detail" bodyClassName="mt-body">
          <div className="mt-bar">
            <h2>{creating ? '메뉴 추가' : '메뉴 설정'}</h2>
            {edit && !creating && <small>저장 전 변경사항</small>}
            {!disabled && canParent(item) && !creating && (
              <Button
                type="text"
                icon={<PlusOutlined aria-hidden="true" />}
                onClick={() => add(item.menuId)}
              >
                하위 메뉴 추가
              </Button>
            )}
          </div>
          <div className="mt-panel" key={item.menuId}>
            <div className="mt-identity">
              <span className="mt-symbol">{iconOf(item)}</span>
              <div>
                <h3>{nameOf(item) || '새 메뉴'}</h3>
                <code>{isGroup ? '그룹' : item.route}</code>
              </div>
              <label>
                {item.enabled ? '사용 중' : '미사용'}
                <Switch
                  aria-label="메뉴 사용"
                  checked={item.enabled}
                  disabled={locked || item.menuId === 'settings'}
                  onChange={(v) => update({ enabled: v })}
                />
              </label>
            </div>
            <div className="mt-fields">
              {creating && (
                <>
                  <Segmented
                    aria-label="메뉴 유형"
                    disabled={disabled}
                    options={['화면 연결', '그룹']}
                    value={isGroup ? '그룹' : '화면 연결'}
                    onChange={(v) => update({ targetId: v === '그룹' ? null : '', route: '' })}
                  />
                  <div>
                    <label htmlFor="mt-parent">상위 메뉴</label>
                    <Select
                      id="mt-parent"
                      disabled={disabled}
                      value={item.parentId ?? ''}
                      options={[
                        { value: '', label: '최상위' },
                        ...availableParents.map((m) => ({ value: m.menuId, label: m.label })),
                      ]}
                      onChange={(v) => {
                        const parentId = v || undefined;
                        const next = { ...item, parentId };
                        setEdit({ ...draft, item: next, position: peers(next).length });
                      }}
                    />
                  </div>
                  {!isGroup && (
                    <div>
                      <label htmlFor="mt-target">연결 화면</label>
                      <Select
                        id="mt-target"
                        showSearch={{ optionFilterProp: 'label' }}
                        disabled={disabled}
                        placeholder="화면 선택"
                        options={targetOptions}
                        value={item.targetId || undefined}
                        onChange={(v) => {
                          const source = menus.find((m) => m.menuId === v)!;
                          const previous = menus.find((m) => m.menuId === item.targetId);
                          const autoName =
                            !item.label || (previous && nameOf(previous) === item.label);
                          update({
                            targetId: v,
                            route: source.route,
                            label: autoName ? nameOf(source) : item.label,
                          });
                        }}
                      />
                    </div>
                  )}
                </>
              )}
              <div>
                <label htmlFor="mt-name">메뉴 이름</label>
                <Input
                  id="mt-name"
                  placeholder="메뉴에 표시할 이름"
                  showCount
                  value={item.label}
                  maxLength={sub(item) ? 55 : 60}
                  readOnly={locked || item.menuId === 'settings_instances'}
                  onChange={(e) => update({ label: e.target.value })}
                />
              </div>
              {sub(item) ? (
                <p>
                  {fixed(item)
                    ? '관리자 전용 메뉴입니다.'
                    : item.menuId === 'settings_instances'
                      ? '프로젝트 관리에 포함된 메뉴입니다.'
                      : '설정 하위 메뉴의 순서는 고정됩니다.'}
                </p>
              ) : (
                <div>
                  <label htmlFor="mt-position">표시 순서</label>
                  <div className="mt-order">
                    <Select
                      id="mt-position"
                      disabled={locked}
                      value={position}
                      options={Array.from({ length: siblings.length + 1 }, (_, i) => ({
                        value: i,
                        label: i + 1 + '번째 · ' + (i ? siblings[i - 1].label + ' 다음' : '맨 위'),
                      }))}
                      onChange={(v) => move(item, v)}
                    />
                    <Button
                      disabled={locked || position === 0}
                      aria-label="위로 이동"
                      icon={<ArrowUpOutlined />}
                      onClick={() => move(item, position - 1)}
                    />
                    <Button
                      disabled={locked || position >= siblings.length}
                      aria-label="아래로 이동"
                      icon={<ArrowDownOutlined />}
                      onClick={() => move(item, position + 1)}
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="mt-rights">
              <h3>{custom(item) ? '역할별 표시' : '역할별 접근 권한'}</h3>
              <table>
                <thead>
                  <tr>
                    <th>역할</th>
                    {custom(item) && <th>표시</th>}
                    <th>{isGroup ? '사용' : '조회'}</th>
                    {!isGroup && <th>변경·실행</th>}
                  </tr>
                </thead>
                <tbody>
                  {roles.map((role) => {
                    const id = role.roleId;
                    const read = canSee(item, id) && role.enabled && item.targetId !== '';
                    const check = (ok: boolean) =>
                      ok ? <CheckOutlined aria-label="허용" /> : <span aria-label="없음">—</span>;
                    return (
                      <tr key={id}>
                        <td>{role.name}</td>
                        {custom(item) && (
                          <td>
                            <Checkbox
                              aria-label={role.name + ' 표시'}
                              checked={id === 'ADMIN' || draft.roles.includes(id)}
                              disabled={locked || id === 'ADMIN' || !role.enabled}
                              onChange={(e) =>
                                setEdit({
                                  ...draft,
                                  roles: e.target.checked
                                    ? [...draft.roles, id]
                                    : draft.roles.filter((r) => r !== id),
                                })
                              }
                            />
                          </td>
                        )}
                        <td>{check(read)}</td>
                        {!isGroup && <td>{check(read && role.baseRole !== 'VIEWER')}</td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {custom(item) ? (
                <p>
                  {isGroup
                    ? '접근 가능한 하위 메뉴가 있을 때 표시됩니다.'
                    : '연결 화면의 접근 권한은 그대로 유지됩니다.'}
                </p>
              ) : (
                !item.enabled && <p>미사용으로 저장하면 관리자만 접근할 수 있습니다.</p>
              )}
            </div>
            {save.isError && (
              <Alert type="error" title="저장하지 못했습니다. 입력값과 권한을 확인해 주세요." />
            )}
          </div>
          {readOnly ? (
            <div className="mt-footer">모바일에서는 조회만 가능합니다.</div>
          ) : (
            <div className="mt-footer">
              <Button
                disabled={!edit || save.isPending}
                onClick={() => {
                  setEdit(undefined);
                  save.reset();
                }}
              >
                취소
              </Button>
              <Button
                type="primary"
                disabled={!edit || locked || invalid}
                loading={save.isPending}
                onClick={() => save.mutate(draft)}
              >
                {creating ? '추가' : '저장'}
              </Button>
            </div>
          )}
        </Surface>
      </div>
    </>
  );
}
