// 로그인 사용자 권한에 따라 Pro 레이아웃 메뉴 및 화면 경로 구성
import { lazy, Suspense, type ReactNode } from 'react';
import { Alert, App as AntApp, theme as antTheme } from 'antd';
import UiProvider from './components/ui/UiProvider';
import WorkspaceLnb from './components/WorkspaceLnb';
import { PageLoading } from './components/ui';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { DashboardFrame } from './components/DashboardFrame';
import { usePermissions } from './components/PermissionContext';
import './app.css';
import './pro-layout.css';
import { menuForPath } from './components/PermissionProvider';
import { isIncidentInbox, ProjectScopeProvider, useProjectScope } from './components/ProjectScope';
import { monitoringCssVariables } from './theme';

const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage'));
const IncidentInbox = lazy(() => import('./pages/incidents/IncidentInbox'));
const IncidentLedgerPage = lazy(() => import('./pages/incidents/IncidentLedgerPage'));
const IncidentDetailPage = lazy(() => import('./pages/incidents/IncidentDetailPage'));
const ResourcesPage = lazy(() => import('./pages/resources/ResourcesPage'));
const LegacyProjectsRoute = lazy(() =>
  import('./pages/resources/ResourcesPage').then((module) => ({
    default: module.LegacyProjectsRoute,
  })),
);
const ServerCollectionPage = lazy(() => import('./pages/instances/ServerCollectionPage'));
const InstanceDetailPage = lazy(() => import('./pages/instances/InstanceDetailPage'));
const ApiMonitoringPage = lazy(() => import('./pages/api/ApiMonitoringPage'));
const CertificatesPage = lazy(() => import('./pages/certificates/CertificatesPage'));
const NoticesPage = lazy(() => import('./pages/notices/NoticesPage'));
const SettingsPage = lazy(() => import('./pages/settings/SettingsPage'));
const XlogPage = lazy(() => import('./pages/xlog/XlogPage'));
const LiveLogsPage = lazy(() => import('./pages/logs/LiveLogsPage'));
export default function App() {
  return (
    <UiProvider>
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
  return (
    <div
      className="monitor-app-canvas monitor-ui"
      data-density="compact"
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
        <section id="main-content" tabIndex={-1}>
          <RouteAccess>
            <Suspense fallback={<PageLoading />}>
              <MonitoringRoutes />
            </Suspense>
          </RouteAccess>
        </section>
      </WorkspaceLnb>
    </div>
  );
}

function MonitoringRoutes() {
  const { pathname, search } = useLocation();
  const { project } = useProjectScope();
  const { username } = usePermissions();
  const collectionUp = new URLSearchParams(search).get('collection') === 'UP';
  return (
    <Routes>
      <Route path="/" element={<DashboardPage />} />
      <Route
        path="/incidents"
        element={
          isIncidentInbox(pathname, search) ? (
            <IncidentInbox />
          ) : (
            <DashboardFrame title="장애 관리대장" scope="project">
              <IncidentLedgerPage key={project} />
            </DashboardFrame>
          )
        }
      />
      <Route
        path="/incidents/:incidentId"
        element={
          <DashboardFrame title="장애 상세" scope="project">
            <IncidentDetailPage key={project} />
          </DashboardFrame>
        }
      />
      <Route path="/resources" element={<ResourcesPage />} />
      <Route path="/projects" element={<LegacyProjectsRoute />} />
      <Route
        path="/instances"
        element={
          <DashboardFrame
            title={collectionUp ? '수집 정상 서버' : '전체 서버 수집 현황'}
            scope="project"
          >
            <ServerCollectionPage key={project} />
          </DashboardFrame>
        }
      />
      <Route path="/projects/:projectId" element={<LegacyProjectsRoute />} />
      <Route
        path="/projects/:projectId/instances/:instanceId"
        element={<InstanceDetailPage key={pathname} />}
      />
      <Route path="/settings/apis" element={<Navigate replace to={'/api-monitoring' + search} />} />
      <Route path="/api-monitoring" element={<ApiMonitoringPage />} />
      <Route path="/certificates" element={<CertificatesPage />} />
      <Route path="/notices/:noticeId?" element={<NoticesPage key={username} />} />
      <Route path="/xlog" element={<XlogPage />} />
      <Route path="/logs" element={<LiveLogsPage />} />
      <Route path="/settings/*" element={<SettingsPage key={pathname} />} />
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
