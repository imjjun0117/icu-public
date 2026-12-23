import { Button } from './ui';
// 모든 화면에서 동일한 브랜드·메뉴·권한·접기 동작을 제공하는 공통 LNB
import { createContext, useEffect, useState, type ReactNode } from 'react';
import { Grid, theme as antTheme } from 'antd';
import { ProLayout } from '@ant-design/pro-components';
import {
  MenuOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  CloseOutlined,
  AppstoreOutlined,
  AlertOutlined,
  NotificationOutlined,
  DatabaseOutlined,
  ApiOutlined,
  DotChartOutlined,
  FileTextOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  FolderOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DefaultService, type ManagedMenu } from '../generated';
import IcuLogo from './IcuLogo';
import WorkspaceConnection from './WorkspaceConnection';
import UserMenu from './UserMenu';
import { usePermissions } from './PermissionContext';
import { menuForPath } from './PermissionProvider';
import { useProjectScope } from './ProjectScope';
import './workspace-lnb.css';

const MOBILE_NAVIGATION_QUERY = '(max-width: 991px)';
export const NavigationPreview = createContext<((rows?: ManagedMenu[]) => void) | null>(null);

function useNewNotices(enabled: boolean) {
  const { data } = useQuery({
    enabled,
    queryKey: ['notices', { page: 0, size: 1, newOnly: true }],
    queryFn: () => DefaultService.listNotices({ page: 0, size: 1, newOnly: true }),
    staleTime: 60_000,
    refetchInterval: 300_000,
    retry: false,
  });
  return enabled && data?.items?.[0]?.isNew;
}

type NavigationItem = { label: string; to: string; icon: ReactNode };
type VisibleNavigationItem = NavigationItem & { sort: number; canRead?: boolean };
export const navigation: NavigationItem[] = [
  { label: '종합 현황', to: '/', icon: <AppstoreOutlined /> },
  { label: '장애 관리', to: '/incidents', icon: <AlertOutlined /> },
  { label: '자원 현황', to: '/resources', icon: <DatabaseOutlined /> },
  { label: 'API 모니터링', to: '/api-monitoring', icon: <ApiOutlined /> },
  { label: 'XLog', to: '/xlog', icon: <DotChartOutlined /> },
  { label: '실시간 로그', to: '/logs', icon: <FileTextOutlined /> },
  { label: '인증서 관리', to: '/certificates', icon: <SafetyCertificateOutlined /> },
  { label: '보안공지', to: '/notices', icon: <NotificationOutlined /> },
  { label: '설정', to: '/settings/projects', icon: <SettingOutlined /> },
].map(({ icon, ...item }) => ({
  ...item,
  icon: (
    <span className="workspace-navigation-icon" aria-hidden="true">
      {icon}
    </span>
  ),
}));
export const settingsItems = [
  { to: 'projects', label: '프로젝트 관리' },
  { to: 'instances', label: '인스턴스 관리' },
  { to: 'apis', label: 'API 관리' },
  { to: 'thresholds', label: '장애 규칙 등록' },
  { to: 'certificates', label: '인증서 대상 관리' },
  { to: 'smtp', label: 'SMTP 설정' },
  { to: 'users', label: '사용자 관리' },
  { to: 'roles', label: '역할·권한 관리' },
  { to: 'menus', label: '메뉴 관리' },
  { to: 'audit', label: '변경 이력' },
];

function visibleNavigationFor(
  menus: ReturnType<typeof usePermissions>['menus'],
  isAdmin: boolean,
): VisibleNavigationItem[] {
  return navigation
    .map((item, index) => {
      const menu = menus?.find(
        (value) =>
          value.menuId === (item.to.startsWith('/settings') ? 'settings' : menuForPath(item.to)),
      );
      return {
        ...item,
        label:
          item.to === '/resources' && menu?.label === '프로젝트'
            ? item.label
            : (menu?.label ?? item.label),
        sort: menu?.sortOrder ?? index,
        canRead: menu?.canRead,
      };
    })
    .filter((item) => isAdmin || item.canRead)
    .sort((left, right) => left.sort - right.sort);
}

type NavRoute = { path: string; name: string; icon?: ReactNode; routes?: NavRoute[] };

export function layoutRoutesFor(
  items: VisibleNavigationItem[],
  isAdmin: boolean,
  menus: ReturnType<typeof usePermissions>['menus'],
): NavRoute[] {
  const custom = (menus ?? []).filter((m) => m.menuId.startsWith('nav_') && m.enabled && m.canRead);
  function childrenOf(id?: string): NavRoute[] {
    return custom
      .filter((m) => (m.parentId ?? undefined) === id)
      .flatMap<NavRoute>((m) => {
        const path = '/navigation/' + m.menuId;
        if (m.targetId) {
          return [{ path, name: m.label, icon: id ? undefined : <LinkOutlined /> }];
        }
        const routes = childrenOf(m.menuId);
        return routes.length
          ? [{ path, name: m.label, routes, icon: id ? undefined : <FolderOutlined /> }]
          : [];
      });
  }
  const roots = items.map((item) => {
    const id = item.to.startsWith('/settings') ? 'settings' : menuForPath(item.to);
    const children = childrenOf(id);
    if (children.length && id !== 'settings') {
      return {
        path: '/navigation/' + id,
        name: item.label,
        icon: item.icon,
        routes: [{ path: item.to, name: item.label }, ...children],
        sort: item.sort,
      };
    }
    return {
      sort: item.sort,
      path: item.to.startsWith('/settings') ? '/settings' : item.to,
      name: item.label,
      icon: item.icon,
      ...(item.to.startsWith('/settings')
        ? {
            routes: [
              ...settingsItems
                .filter(
                  (setting) =>
                    setting.to !== 'instances' ||
                    !(
                      isAdmin ||
                      menus?.some((menu) => menu.menuId === 'settings_projects' && menu.canRead)
                    ),
                )
                .filter(
                  (setting) =>
                    isAdmin ||
                    Boolean(
                      menus?.find((menu) => menu.menuId === `settings_${setting.to}`)?.canRead,
                    ),
                )
                .map((setting) => ({
                  path: `/settings/${setting.to}`,
                  name:
                    setting.to === 'instances'
                      ? '프로젝트 관리'
                      : (menus
                          ?.find((menu) => menu.menuId === `settings_${setting.to}`)
                          ?.label.replace(/^설정 · /, '') ?? setting.label),
                })),
              ...children,
            ],
          }
        : {}),
    };
  });
  return [
    ...roots,
    ...childrenOf().map((route) => ({
      ...route,
      sort: custom.find((m) => route.path === '/navigation/' + m.menuId)!.sortOrder,
    })),
  ].sort((a, b) => a.sort - b.sort);
}

export default function WorkspaceLnb({ children }: { children: ReactNode }) {
  const { token } = antTheme.useToken();
  const {
    lg = window.innerWidth >= token.screenLG,
    xl = window.innerWidth >= token.screenXL,
    xxl = window.innerWidth >= token.screenXXL,
  } = Grid.useBreakpoint();
  const [collapsed, setCollapsed] = useState(
    () => window.matchMedia(MOBILE_NAVIGATION_QUERY).matches,
  );
  // ProLayout mix 모드의 빈 고정 헤더는 시각적 자리표시자이므로 banner 탐색에서 제외
  useEffect(() => {
    const spacers = document.querySelectorAll('.monitor-pro-layout header.ant-layout-header:empty');
    for (const spacer of spacers) {
      spacer.setAttribute('role', 'presentation');
    }
  }, []);
  useEffect(() => {
    if (lg || collapsed) {
      return;
    }
    const closeMenu = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !event.defaultPrevented &&
        !document.querySelector(
          '.ant-select-dropdown:not(.ant-select-dropdown-hidden), .ant-dropdown:not(.ant-dropdown-hidden), .ant-modal-wrap',
        )
      ) {
        setCollapsed(true);
      }
    };
    document.addEventListener('keydown', closeMenu);
    return () => document.removeEventListener('keydown', closeMenu);
  }, [lg, collapsed]);
  const { pathname, search, state } = useLocation();
  const { project } = useProjectScope();
  const { isAdmin, menus: actual } = usePermissions();
  const [preview, setPreview] = useState<ManagedMenu[]>();
  const menus = pathname === '/settings/menus' && preview ? preview : actual;
  const routes = layoutRoutesFor(visibleNavigationFor(menus, isAdmin), isAdmin, menus);
  const hasNewNotices = useNewNotices(
    isAdmin || !!menus?.some((m) => m.menuId === 'notices' && m.canRead),
  );
  const currentMenu = navigation.find((item) => menuForPath(item.to) === menuForPath(pathname));
  const selectedPath = menus?.find(
    (m) =>
      m.targetId &&
      m.canRead &&
      m.enabled &&
      m.route === pathname &&
      state?.navigation === m.menuId,
  )
    ? '/navigation/' + state.navigation
    : pathname === '/settings/instances' &&
        (isAdmin || menus?.some((menu) => menu.menuId === 'settings_projects' && menu.canRead))
      ? '/settings/projects'
      : pathname.startsWith('/settings/')
        ? pathname
        : (currentMenu?.to ?? pathname);
  return (
    <ProLayout
      className="monitor-pro-layout workspace-lnb"
      layout="side"
      contentStyle={{ padding: 0 }}
      siderWidth={xxl ? 184 : xl ? 176 : lg ? 156 : 224}
      splitMenus={false}
      title="ICU"
      logo={<IcuLogo alt="" />}
      menuFooterRender={(layout) =>
        layout?.isMobile ? (
          <div className="monitor-mobile-menu-controls">
            <UserMenu variant="sidebar" />
            <WorkspaceConnection collapsed={false} />
          </div>
        ) : (
          <WorkspaceConnection collapsed={Boolean(layout?.collapsed)} />
        )
      }
      menuExtraRender={false}
      token={{
        bgLayout: token.colorBgLayout,
        header: {
          heightLayoutHeader: 64,
          colorBgHeader: token.colorBgContainer,
          colorHeaderTitle: token.colorText,
          colorTextMenu: token.colorTextSecondary,
          colorTextRightActionsItem: token.colorText,
        },
        sider: {
          colorMenuBackground: token.colorBgContainer,
          colorBgMenuItemSelected: 'var(--highlight)',
          colorTextMenu: token.colorTextSecondary,
          colorTextMenuSelected: 'var(--ink)',
          colorTextMenuItemHover: 'var(--accent)',
        },
      }}
      route={{ path: '/', children: routes }}
      menuProps={{ 'aria-label': '주 메뉴' }}
      collapsed={collapsed}
      onCollapse={setCollapsed}
      location={{ pathname: selectedPath }}
      menuItemRender={(item, dom) => {
        const shortcut = menus?.find((m) => m.targetId && '/navigation/' + m.menuId === item.path);
        const path = shortcut?.route ?? item.path;
        if (!path || path === '/settings' || path.startsWith('/navigation/')) {
          return dom;
        }
        const params = new URLSearchParams({ project });
        const instance = new URLSearchParams(search).get('instance');
        if (
          [
            '/settings/thresholds',
            '/incidents',
            '/',
            '/resources',
            '/api-monitoring',
            '/xlog',
            '/logs',
            '/certificates',
          ].includes(path) &&
          instance
        )
          params.set('instance', instance);
        const to =
          project && (!path.startsWith('/settings/') || path === '/settings/thresholds')
            ? `${path}?${params}`
            : path;
        const showNew = path === '/notices' && hasNewNotices;
        return (
          <Link
            to={to}
            state={shortcut ? { navigation: shortcut.menuId } : undefined}
            aria-description={showNew ? '새 공지 있음' : undefined}
            aria-current={item.path === selectedPath ? 'page' : undefined}
            onClick={() => {
              if (window.matchMedia(MOBILE_NAVIGATION_QUERY).matches) {
                setCollapsed(true);
              }
            }}
          >
            {dom}
            {showNew && (
              <b className="notice-badge" aria-hidden="true" title="새 공지 있음">
                N
              </b>
            )}
          </Link>
        );
      }}
      collapsedButtonRender={false}
      headerContentRender={(layout) => (
        <Button
          type="text"
          aria-label={
            layout.isMobile
              ? layout.collapsed
                ? '메뉴 열기'
                : '메뉴 닫기'
              : layout.collapsed
                ? '사이드 메뉴 펼치기'
                : '사이드 메뉴 접기'
          }
          aria-expanded={!layout.collapsed}
          onClick={() => layout.onCollapse?.(!layout.collapsed)}
          icon={
            layout.isMobile ? (
              <MenuOutlined />
            ) : layout.collapsed ? (
              <MenuUnfoldOutlined />
            ) : (
              <MenuFoldOutlined />
            )
          }
        />
      )}
      actionsRender={() => []}
      menuHeaderRender={() => (
        <div className="monitor-sidebar-brand-row">
          <Link
            to="/"
            aria-label="종합현황으로 이동"
            aria-describedby="icu-brand-description"
            className="monitor-side-brand"
          >
            <IcuLogo alt="" />
            <span id="icu-brand-description" className="visually-hidden">
              운영 모니터링
            </span>
          </Link>
          {lg && (
            <Button
              className="monitor-sidebar-toggle"
              type="text"
              aria-label={collapsed ? '사이드 메뉴 펼치기' : '사이드 메뉴 접기'}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            />
          )}
          {!lg && !collapsed && (
            <Button
              className="monitor-sidebar-collapse"
              type="text"
              aria-label="메뉴 닫기"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
              icon={<CloseOutlined />}
            />
          )}
        </div>
      )}
      contentWidth="Fluid"
    >
      <NavigationPreview.Provider value={setPreview}>{children}</NavigationPreview.Provider>
    </ProLayout>
  );
}
