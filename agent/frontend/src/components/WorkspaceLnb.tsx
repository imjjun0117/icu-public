import { Button } from './ui';
// 모든 화면에서 동일한 브랜드·메뉴·권한·접기 동작을 제공하는 공통 LNB
import { useEffect, useState, type ReactNode } from 'react';
import { Grid, theme as antTheme } from 'antd';
import { ProLayout } from '@ant-design/pro-components';
import {
  MenuOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  CloseOutlined,
  AppstoreOutlined,
  AlertOutlined,
  DatabaseOutlined,
  ApiOutlined,
  DotChartOutlined,
  FileTextOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { Link, useLocation } from 'react-router-dom';
import WorkspaceConnection from './WorkspaceConnection';
import UserMenu from './UserMenu';
import { usePermissions } from './PermissionContext';
import { menuForPath } from './PermissionProvider';
import { ProjectSelector, useProjectScope } from './ProjectScope';
import './workspace-lnb.css';

const MOBILE_NAVIGATION_QUERY = '(max-width: 991px)';
const BRAND_LOGO = (
  <img src="/monitoring.svg" alt="" width={34} height={34} style={{ width: 34, height: 34 }} />
);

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

function layoutRoutesFor(
  items: VisibleNavigationItem[],
  isAdmin: boolean,
  menus: ReturnType<typeof usePermissions>['menus'],
) {
  return items.map((item) => ({
    path: item.to.startsWith('/settings') ? '/settings' : item.to,
    name: item.label,
    icon: item.icon,
    ...(item.to.startsWith('/settings')
      ? {
          routes: settingsItems
            .filter(
              (setting) =>
                isAdmin ||
                Boolean(menus?.find((menu) => menu.menuId === `settings_${setting.to}`)?.canRead),
            )
            .map((setting) => ({
              path: `/settings/${setting.to}`,
              name:
                menus
                  ?.find((menu) => menu.menuId === `settings_${setting.to}`)
                  ?.label.replace(/^설정 · /, '') ?? setting.label,
            })),
        }
      : {}),
  }));
}

export default function WorkspaceLnb({ children }: { children: ReactNode }) {
  const { token } = antTheme.useToken();
  const screens = Grid.useBreakpoint();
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
    if (screens.lg !== false || collapsed) {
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
  }, [screens.lg, collapsed]);
  const { pathname } = useLocation();
  const { project } = useProjectScope();
  const { isAdmin, menus } = usePermissions();
  const routes = layoutRoutesFor(visibleNavigationFor(menus, isAdmin), isAdmin, menus);
  const currentMenu = navigation.find((item) => menuForPath(item.to) === menuForPath(pathname));
  const selectedPath = pathname.startsWith('/settings/') ? pathname : (currentMenu?.to ?? pathname);
  return (
    <ProLayout
      className="monitor-pro-layout workspace-lnb"
      layout="side"
      siderWidth={224}
      splitMenus={false}
      title="Monitoring"
      logo={BRAND_LOGO}
      menuFooterRender={(layout) =>
        layout?.isMobile ? (
          <div className="monitor-mobile-menu-controls">
            <ProjectSelector id="mobile-menu-project-select" />
            <UserMenu variant="sidebar" />
          </div>
        ) : (
          <WorkspaceConnection collapsed={Boolean(layout?.collapsed)} />
        )
      }
      menuExtraRender={(layout) =>
        layout.collapsed ? (
          <Button
            className="monitor-sidebar-expand"
            type="text"
            aria-label="사이드 메뉴 펼치기"
            onClick={() => setCollapsed(false)}
            icon={<MenuUnfoldOutlined />}
          />
        ) : (
          <span className="monitor-sidebar-eyebrow" style={{ color: token.colorTextTertiary }}>
            WORKSPACE
          </span>
        )
      }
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
          colorBgMenuItemSelected: token.colorPrimaryBg,
          colorTextMenu: token.colorTextSecondary,
          colorTextMenuSelected: token.colorLink,
          colorTextMenuItemHover: token.colorLinkHover,
        },
      }}
      route={{ path: '/', routes }}
      menuProps={{ 'aria-label': '주 메뉴' }}
      collapsed={collapsed}
      onCollapse={setCollapsed}
      location={{ pathname: selectedPath }}
      menuItemRender={(item, dom) => {
        if (!item.path || item.path === '/settings') {
          return dom;
        }
        const to = project ? `${item.path}?${new URLSearchParams({ project })}` : item.path;
        return (
          <Link
            to={to}
            aria-current={item.path === selectedPath ? 'page' : undefined}
            onClick={() => {
              if (window.matchMedia(MOBILE_NAVIGATION_QUERY).matches) {
                setCollapsed(true);
              }
            }}
          >
            {dom}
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
            className="monitor-side-brand"
            style={{ color: token.colorText }}
          >
            {BRAND_LOGO}
            <span>
              <strong className="monitor-side-brand-desktop">Monitoring</strong>
              <strong className="monitor-side-brand-mobile">Monitoring</strong>
              <small style={{ color: token.colorTextTertiary }}>운영 모니터링</small>
            </span>
          </Link>
          {!collapsed && (
            <Button
              className="monitor-sidebar-collapse"
              type="text"
              aria-label={screens.lg === false ? '메뉴 닫기' : '사이드 메뉴 접기'}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
              icon={screens.lg === false ? <CloseOutlined /> : <MenuFoldOutlined />}
            />
          )}
        </div>
      )}
      contentWidth="Fluid"
    >
      {children}
    </ProLayout>
  );
}
