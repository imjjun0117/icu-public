import { Button, PageTitle } from './ui';
// Figma 화면별 경로·제목·설명을 공통 헤더 아래 같은 기준선에 배치

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import { LogRegistrationButton } from './LogPanel';
import { getInstances, getProjects } from '../api';

const settings: Record<string, [string, string]> = {
  projects: ['프로젝트 관리', '프로젝트와 공통 XLog 수집 설정을 관리합니다.'],
  instances: ['인스턴스 관리', '프로젝트별 Collector와 수집 동작을 관리합니다.'],
  thresholds: [
    '장애 규칙 등록',
    '선택한 프로젝트의 인스턴스별 경고·위험 기준과 알림 수신자를 관리합니다.',
  ],
  certificates: ['인증서 대상 관리', 'TLS 인증서 점검 대상을 관리합니다.'],
  smtp: ['SMTP 설정', '장애 알림 메일을 발송할 서버와 발신자 정보를 설정합니다.'],
  users: ['사용자 관리', '계정, 역할과 담당 프로젝트를 관리합니다.'],
  roles: ['역할·권한 관리', '메뉴 권한과 사용자 배정을 관리합니다.'],
  permissions: ['역할·권한 관리', '메뉴 권한과 사용자 배정을 관리합니다.'],
  menus: ['메뉴 관리', '메뉴 표시명·순서·사용 여부를 관리합니다.'],
  audit: ['변경 이력', '접근 및 설정 변경 기록을 조회합니다.'],
};
const pages: Record<string, [string, string, string]> = {
  '/resources': [
    '자원 / 자원 현황',
    '자원 현황',
    '선택한 프로젝트의 인스턴스 자원과 DB 연결 상태를 자세히 확인합니다.',
  ],
  '/instances': [
    '자원 / 서버 수집 현황',
    '서버 수집 현황',
    '프로젝트 전체 서버의 Collector 수집 상태를 확인합니다.',
  ],
  '/api-monitoring': [
    '점검 / API 모니터링',
    'API 모니터링 · 점검 상세',
    '필터 → 상태 → 요청·응답 근거 → 재점검 순서로 확인합니다.',
  ],
  '/certificates': [
    '점검 / 인증서 관리',
    '인증서 관리 · 상세',
    '만료 예정 대상과 인증서 검증 결과를 함께 확인합니다.',
  ],
  '/xlog': ['증적 / XLog', 'XLog', '요청 경로와 기간으로 지연·오류 원인을 좁힙니다.'],
  '/logs': [
    '증적 / 실시간 로그',
    '실시간 로그',
    '선택한 톰캣의 로그 원문과 새로 추가되는 내용을 확인합니다.',
  ],
};

export default function PageHeading() {
  const { pathname, search } = useLocation();
  const client = useQueryClient();
  const parts = pathname.split('/');
  const projectId = parts[1] === 'projects' ? decodeURIComponent(parts[2] ?? '') : '';
  const instanceId = decodeURIComponent(parts[4] ?? '');
  const projects = useQuery({
    queryKey: ['projects'],
    queryFn: getProjects,
    enabled: Boolean(projectId),
    staleTime: 15_000,
  });
  const instances = useQuery({
    queryKey: ['instances', projectId],
    queryFn: () => getInstances(projectId),
    enabled: Boolean(projectId),
    staleTime: 15_000,
  });
  const projectName =
    projects.data?.items.find((item) => item.project_id === projectId)?.display_name ?? projectId;
  const instanceName =
    instances.data?.items.find((item) => item.instance_id === instanceId)?.display_name ??
    instanceId;
  const setting = parts[1] === 'settings' ? settings[parts[2]] : undefined;
  const [breadcrumb, title, description] = setting
    ? [`설정 / ${setting[0]}`, ...setting]
    : projectId
      ? [
          instanceId ? `자원 / ${projectName} / ${instanceId}` : `자원 / 프로젝트 / ${projectName}`,
          instanceId ? instanceName : '프로젝트 인스턴스',
          instanceId
            ? 'CPU·메모리·디스크 사용률과 JVM 실행 정보를 조사합니다.'
            : `${projectName}의 서버 수집 현황과 상세 지표로 이동합니다.`,
        ]
      : (pages[pathname] ?? ['', '', '']);
  return (
    <PageTitle
      as="div"
      className={`monitor-page-heading${setting ? ' monitor-settings-heading' : ''}${pathname === '/xlog' ? ' monitor-xlog-heading' : ''}${pathname === '/logs' ? ' monitor-logs-heading' : ''}${pathname === '/resources' ? ' monitor-resources-heading' : ''}${pathname === '/api-monitoring' ? ' monitor-api-heading' : ''}${pathname === '/certificates' ? ' monitor-certificates-heading' : ''}`}
      breadcrumb={setting && parts[2] === 'smtp' ? undefined : breadcrumb}
      title={title}
      description={description}
      data-section={setting ? parts[2] : undefined}
    >
      {setting && parts[2] === 'smtp' && <span className="smtp-scope-badge">전체 프로젝트</span>}
      {(pathname === '/projects' || projectId) && (
        <Link className="monitor-page-shortcut" to="/instances">
          서버 수집 현황 →
        </Link>
      )}
      {instanceId && new URLSearchParams(search).get('tab') === 'log-history' ? (
        <div className="monitor-page-register">
          <LogRegistrationButton projectId={projectId} instanceId={instanceId} />
        </div>
      ) : (
        !setting && (
          <Button
            className="monitor-page-refresh"
            type="text"
            onClick={() => void client.invalidateQueries()}
          >
            새로고침
          </Button>
        )
      )}
    </PageTitle>
  );
}
