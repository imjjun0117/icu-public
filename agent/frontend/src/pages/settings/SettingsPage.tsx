// 설정 메뉴와 관리 화면 구성
import { usePermissions } from '../../components/PermissionContext';
import { Alert, ConfigProvider } from 'antd';
import { DashboardFrame } from '../../components/DashboardFrame';
import { lazy, Suspense, useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { isRuleEditor } from '../../components/ProjectScope';
import { PageLoading } from '../../components/ui';
import './settings.css';

const ApiRequestsPage = lazy(() => import('./apis/ApiRequestsPage'));
const ProjectSettingsPage = lazy(() => import('./projects/ProjectSettingsPage'));
const CertificateTargetsPage = lazy(() => import('./certificates/CertificateTargetsPage'));
const SmtpSettingsPage = lazy(() => import('./smtp/SmtpSettingsPage'));
const UserSettingsPage = lazy(() => import('./access/UserSettingsPage'));
const AuditHistoryPage = lazy(() => import('./audit/AuditHistoryPage'));
const MenuSettingsPage = lazy(() => import('./access/MenuSettingsPage'));
const RoleManager = lazy(() => import('./access/RoleManager'));
const IncidentRulesPage = lazy(() => import('./rules/IncidentRulesPage'));
const ThresholdLimits = lazy(() => import('./thresholds/ThresholdLimits'));

export default function SettingsPage() {
  return (
    <ConfigProvider
      theme={{ token: { fontSize: 13 } }}
      modal={{ classNames: { root: 'project-modal' } }}
    >
      <Suspense fallback={<PageLoading />}>
        <SettingsSection />
      </Suspense>
    </ConfigProvider>
  );
}

function SettingsSection() {
  const { pathname, search } = useLocation();
  const section = pathname.split('/').at(-1) ?? 'projects';
  const mobileReadonly = useMobileReadonly();
  const { isAdmin, canWrite, menus } = usePermissions();
  if (section === 'settings' || !section) {
    const first = isAdmin
      ? '/settings/projects'
      : menus?.find((menu) => menu.menuId.startsWith('settings_') && menu.canRead)?.route;
    return first ? (
      <Navigate to={first} replace />
    ) : (
      <Alert type="warning" title="설정 메뉴 접근 권한이 없습니다." />
    );
  }
  if (!isAdmin && ['users', 'menus', 'permissions', 'roles', 'audit'].includes(section)) {
    return <Navigate to="/settings/instances" replace />;
  }
  if (section === 'apis') return <ApiRequestsPage readOnly={mobileReadonly || !canWrite} />;
  if (section === 'users') return <UserSettingsPage readOnly={mobileReadonly} />;
  if (section === 'audit') return <AuditHistoryPage />;
  if (section === 'menus') return <MenuSettingsPage readOnly={mobileReadonly || !canWrite} />;
  // 기존 인스턴스 링크도 프로젝트 관리 화면에서 열고 수정 권한은 각 메뉴별로 확인한다.
  if (section === 'projects' || section === 'instances')
    return <ProjectSettingsPage readOnly={mobileReadonly} />;
  if (section === 'certificates')
    return <CertificateTargetsPage readOnly={mobileReadonly || !canWrite} />;
  if (section === 'smtp') return <SmtpSettingsPage readOnly={mobileReadonly || !canWrite} />;
  if (isRuleEditor(pathname, search)) {
    return <IncidentRulesPage readOnly={mobileReadonly} />;
  }
  if (section === 'thresholds') {
    return (
      <DashboardFrame title="장애 규칙 등록" scope="project">
        <ThresholdLimits readOnly={mobileReadonly} />
      </DashboardFrame>
    );
  }
  if (section === 'permissions') return <Navigate to="/settings/roles" replace />;
  if (section !== 'roles') return null;
  return (
    <DashboardFrame className="project-management role-admin" title="역할·권한 관리" scope="none">
      <RoleManager readOnly={mobileReadonly || !canWrite} />
    </DashboardFrame>
  );
}

function useMobileReadonly() {
  const query = '(max-width: 767px)';
  const [matches, setMatches] = useState(
    () => typeof matchMedia === 'function' && matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof matchMedia !== 'function') {
      return undefined;
    }
    const media = matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return matches;
}
