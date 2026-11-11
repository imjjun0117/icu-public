// 로그인 사용자 권한에 따라 Pro 레이아웃 메뉴 및 화면 경로 구성
import { lazy, Suspense, type ReactNode } from 'react';
import { Alert, App as AntApp, Grid, theme as antTheme } from 'antd';
import UiProvider from './components/ui/UiProvider';
import WorkspaceLnb, { navigation, settingsItems } from './components/WorkspaceLnb';
import PageHeading from './components/PageHeading';
import { PageContainer } from '@ant-design/pro-components';
import { Route, Routes, useLocation } from 'react-router-dom';
import UserMenu from './components/UserMenu';
import { usePermissions } from './components/PermissionContext';
import './app.css';
import './pro-layout.css';
import './styles/workspace-glass.css';
import AuroraBackground from './components/ui/AuroraBackground';
import { menuForPath } from './components/PermissionProvider';
import { ProjectScopeProvider, ProjectSelector, useProjectScope } from './components/ProjectScope';
import { monitoringCssVariables } from './theme';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const IncidentsPage = lazy(() => import('./pages/incidents/IncidentsPage'));
const IncidentDetailPage = lazy(() => import('./pages/incidents/IncidentDetailPage'));
const ResourcesPage = lazy(() => import('./pages/ResourcesPage'));
const LegacyProjectsRoute = lazy(() =>
  import('./pages/ResourcesPage').then((module) => ({ default: module.LegacyProjectsRoute })),
);
const ServerCollectionPage = lazy(() => import('./pages/ServerCollectionPage'));
const InstanceDetailPage = lazy(() => import('./pages/InstanceDetailPage'));
const ApiMonitoringPage = lazy(() => import('./pages/ApiMonitoringPage'));
const CertificatesPage = lazy(() => import('./pages/CertificatesPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const XlogPage = lazy(() => import('./pages/XlogPage'));
const LiveLogsPage = lazy(() => import('./pages/LiveLogsPage'));
export default function App() {
  return (
    <UiProvider surface="glass">
      <AntApp>
        <ProjectScopeProvider>
          <AppLayout />
        </ProjectScopeProvider>
      </AntApp>
    </UiProvider>
  );
}

function AppLayout() {
  const { token } = antTheme.useToken();
  const screens = Grid.useBreakpoint();
  const { pathname, search } = useLocation();
  const { project } = useProjectScope();

  return (
    <div
      className="monitor-app-canvas monitor-ui ui-glass"
      style={{
        ...monitoringCssVariables(token),
        minHeight: '100vh',
        background: token.colorBgLayout,
      }}
    >
      <a className="skip-link" href="#main-content">
        본문으로 건너뛰기
      </a>
      <WorkspaceLnb>
        <header className="monitor-workspace-header" aria-label="워크스페이스 헤더">
          <div className="monitor-workspace-location">
            <span className="monitor-workspace-path">WORKSPACE / {workspacePath(pathname)}</span>
          </div>
          <div className="monitor-workspace-actions">
            <ProjectSelector id="workspace-project-select" />
            <UserMenu />
          </div>
        </header>
        <section id="main-content" tabIndex={-1}>
          <AuroraBackground />
          <PageContainer
            pageHeaderRender={pathname.startsWith('/incidents/') ? undefined : false}
            header={{
              style: {
                paddingInline: screens.lg ? 32 : token.padding,
                paddingTop: screens.lg ? 21 : 16,
                paddingBottom: 0,
              },
            }}
            childrenContentStyle={{
              paddingInline:
                pathname === '/' || pathname === '/incidents' || pathname === '/settings/thresholds'
                  ? 0
                  : screens.lg
                    ? 32
                    : token.padding,
            }}
            token={{
              paddingInlinePageContainerContent:
                pathname === '/' || pathname === '/incidents' || pathname === '/settings/thresholds'
                  ? 0
                  : screens.lg
                    ? 32
                    : token.padding,
              paddingBlockPageContainerContent: pathname.startsWith('/incidents/')
                ? token.paddingLG
                : 0,
            }}
            title={
              pathname.startsWith('/incidents/') ? (
                false
              ) : (
                <h1
                  style={{
                    fontSize: screens.lg ? (pathname === '/xlog' ? 26 : 28) : 24,
                    lineHeight: screens.lg ? '40px' : 1.3,
                    margin: 0,
                    whiteSpace: 'normal',
                  }}
                >
                  {pageTitle(pathname, search)}
                </h1>
              )
            }
          >
            {pathname !== '/' &&
              pathname !== '/settings/thresholds' &&
              !pathname.startsWith('/incidents') && <PageHeading />}
            <Suspense fallback={<div role="status">화면을 불러오는 중입니다.</div>}>
              <RouteAccess>
                <MonitoringRoutes project={project} />
              </RouteAccess>
            </Suspense>
          </PageContainer>
        </section>
      </WorkspaceLnb>
    </div>
  );
}

function MonitoringRoutes({ project }: { project: string }) {
  return (
    <Routes key={project}>
      <Route path="/" element={<DashboardPage />} />
      <Route path="/incidents" element={<IncidentsPage />} />
      <Route path="/incidents/:incidentId" element={<IncidentDetailPage />} />
      <Route path="/resources" element={<ResourcesPage />} />
      <Route path="/projects" element={<LegacyProjectsRoute />} />
      <Route path="/instances" element={<ServerCollectionPage />} />
      <Route path="/projects/:projectId" element={<LegacyProjectsRoute />} />
      <Route path="/projects/:projectId/instances/:instanceId" element={<InstanceDetailPage />} />
      <Route path="/api-monitoring" element={<ApiMonitoringPage />} />
      <Route path="/certificates" element={<CertificatesPage />} />
      <Route path="/xlog" element={<XlogPage />} />
      <Route path="/logs" element={<LiveLogsPage />} />
      <Route path="/settings/*" element={<SettingsPage />} />
    </Routes>
  );
}

// 메뉴 권한이 없는 화면은 데이터 조회 전에 차단
function RouteAccess({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { isAdmin, menus } = usePermissions();
  if (!isAdmin && !menus?.find((menu) => menu.menuId === menuForPath(pathname))?.canRead) {
    return (
      <Alert
        type="warning"
        showIcon
        message="이 화면에 접근할 권한이 없습니다."
        description="담당 관리자에게 메뉴 권한을 요청하세요."
      />
    );
  }
  return children;
}

function pageTitle(pathname: string, search: string) {
  if (pathname === '/incidents') {
    return '장애 관리대장';
  }
  if (pathname === '/instances') {
    return new URLSearchParams(search).get('collection') === 'UP'
      ? '수집 정상 서버'
      : '전체 서버 수집 현황';
  }
  const segments = pathname.split('/');
  if (segments[1] === 'projects' && segments[2]) {
    return segments[4] ? `${segments[2]} / ${segments[4]}` : `${segments[2]} 인스턴스`;
  }
  if (pathname.startsWith('/settings/')) {
    return settingsItems.find((item) => pathname === `/settings/${item.to}`)?.label ?? '설정';
  }
  return (
    navigation.find((item) => item.to === pathname)?.label ??
    navigation.find((item) => item.to !== '/' && pathname.startsWith(item.to))?.label ??
    ''
  );
}

// 화면마다 경로만 바꾸고 헤더의 구조와 정렬은 공유
function workspacePath(pathname: string) {
  if (pathname.startsWith('/incidents/')) {
    return 'INCIDENT DETAIL';
  }
  const parts = pathname.split('/');
  if (parts[1] === 'projects' && parts[4]) {
    return 'INSTANCE DETAIL';
  }
  if (parts[1] === 'settings') {
    return 'SETTINGS';
  }
  const section = parts[1];
  return (
    (
      {
        '': 'OVERVIEW',
        incidents: 'INCIDENTS',
        projects: 'RESOURCES',
        resources: 'RESOURCES',
        'api-monitoring': 'API MONITORING',
        xlog: 'XLOG',
        logs: 'LIVE LOGS',
        certificates: 'CERTIFICATES',
        settings: 'SETTINGS',
      } as Record<string, string>
    )[section] ?? 'WORKSPACE'
  );
}
