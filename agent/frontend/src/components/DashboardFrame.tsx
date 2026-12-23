import type { ReactNode } from 'react';
import { Grid } from 'antd';
import { MoonOutlined, SunOutlined } from '@ant-design/icons';
import { usePermissions } from './PermissionContext';
import { Link, useSearchParams } from 'react-router-dom';
import { getInstances, getProjects } from '../api';
import { useIsFetching, useQuery } from '@tanstack/react-query';
import { Form, PageLoading } from './ui';
import { Empty } from './QueryState';
import { ProjectSelector, useProjectScope } from './ProjectScope';
import InstanceScope from './InstanceScope';
import UserMenu from './UserMenu';
import { setTheme, useTheme } from '../theme';
import './dashboard-layout.css';

type HeaderProps = {
  title: string;
  scopeLabel?: string;
  scope?: 'instance' | 'project' | 'none';
  actions?: ReactNode;
  beforeScopeChange?: () => boolean;
};

export function DashboardFrame({
  className = '',
  children,
  ...header
}: HeaderProps & { className?: string; children: ReactNode }) {
  return (
    <div className={`dashboard-frame ui-page ui-page--fluid ui-page--start ${className}`}>
      <DashboardHeader {...header} />
      {children}
    </div>
  );
}

function DashboardHeader({
  title,
  scopeLabel = '조회 대상',
  scope = 'instance',
  actions,
  beforeScopeChange,
}: HeaderProps) {
  const { project } = useProjectScope();
  const [params, setParams] = useSearchParams();
  const instance = params.get('instance') ?? '';
  const instances = useQuery({
    queryKey: ['instances', project],
    queryFn: () => getInstances(project),
    enabled: scope === 'instance' && Boolean(project),
    refetchInterval: 10000,
    retry: false,
  });
  const selected =
    scope === 'instance' && project && !instances.isError
      ? instances.data?.items.find((item) => item.instance_id === instance)
      : undefined;
  const status = selected?.collection_status;
  const seen = selected?.last_seen_at;
  const screens = Grid.useBreakpoint();
  const dark = useTheme() === 'dark';
  const themeLabel = dark ? '라이트 모드로 전환' : '다크 모드로 전환';
  return (
    <header className="dashboard-top">
      <h1>{title}</h1>
      {scope !== 'none' && (
        <Form layout="vertical" className="dashboard-scope-toolbar" aria-label={scopeLabel}>
          <Form.Item
            className="dashboard-project-filter"
            label="프로젝트"
            htmlFor="dashboard-project-select"
          >
            <ProjectSelector
              beforeChange={beforeScopeChange}
              id="dashboard-project-select"
              ariaLabel={
                screens.lg || scope === 'project' ? '프로젝트 선택' : '대시보드 프로젝트 필터'
              }
            />
          </Form.Item>
          {scope !== 'project' && (
            <InstanceScope
              key={project}
              items={instances.data?.items}
              error={instances.isError}
              instance={instance}
              onChange={(value) => {
                if (instance && value !== instance && beforeScopeChange && !beforeScopeChange())
                  return;
                params.set('project', project);
                if (value) params.set('instance', value);
                else params.delete('instance');
                params.delete('disk');
                params.delete('pool');
                if (instance && instance !== value) {
                  params.delete('check');
                  params.delete('checkInstance');
                  params.delete('certificate');
                  params.delete('page');
                }
                setParams(params, { replace: true });
              }}
            />
          )}
        </Form>
      )}
      <div className="dashboard-account">
        <button
          className="dashboard-icon"
          type="button"
          onClick={() => setTheme(dark ? 'light' : 'dark')}
          aria-label={themeLabel}
          title={themeLabel}
        >
          {dark ? <SunOutlined /> : <MoonOutlined />}
        </button>
        {screens.md && <UserMenu />}
      </div>
      {(status || actions) && (
        <div
          className="dashboard-summary"
          aria-label={scope === 'instance' ? '선택 인스턴스 요약' : '화면 도구'}
        >
          {status && (
            <>
              <span data-status={status}>
                수집 {{ UP: '정상', WARN: '지연', DOWN: '중단', UNKNOWN: '전' }[status]}
              </span>
              {seen && (
                <time dateTime={seen} title={seen}>
                  {new Date(seen).toLocaleTimeString('en-GB', { hourCycle: 'h23' })}
                </time>
              )}
            </>
          )}
          {actions}
        </div>
      )}
    </header>
  );
}

export function DashboardScopeState({ project }: { project: string }) {
  const { isAdmin } = usePermissions();
  // 헤더에서 요청한 목록을 구독해 첫 조회 중에는 빈 화면이 잠깐 보이지 않게 한다.
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects, enabled: false });
  const resolvingScope = useIsFetching({
    queryKey: project ? ['instances', project] : ['projects'],
    predicate: (entry) => entry.state.status === 'pending',
  });
  if (!resolvingScope && projects.isSuccess && !projects.data.items.length)
    return (
      <Empty>
        {isAdmin ? (
          <>
            등록된 프로젝트가 없습니다. <Link to="/settings/projects?create=1">프로젝트 등록</Link>
          </>
        ) : (
          '조회 가능한 프로젝트가 없습니다.'
        )}
      </Empty>
    );
  return resolvingScope ? (
    <PageLoading label="조회 대상" />
  ) : (
    <Empty>프로젝트와 인스턴스를 선택하세요.</Empty>
  );
}
