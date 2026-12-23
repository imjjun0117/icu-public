import ScopeSelect from './ScopeSelect';
// 상단 프로젝트 범위와 URL을 동기화하여 메뉴 이동 시 선택 유지
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Grid } from 'antd';
import { getProjects } from '../api';

const Scope = createContext<{
  project: string;
  select: (project: string, replace?: boolean) => void;
} | null>(null);
export function useProjectScope() {
  const value = useContext(Scope);
  const [project, select] = useState('');
  return value ?? { project, select };
}

export function ProjectScopeProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  // 설정에서 편집할 프로젝트를 바꿔도 모니터링 화면의 조회 대상은 유지한다. 장애 규칙은 헤더 선택을 따른다.
  const explicit =
    location.pathname.startsWith('/settings/') && location.pathname !== '/settings/thresholds'
      ? null
      : new URLSearchParams(location.search).get('project');
  const pathProject = location.pathname.match(/^\/projects\/([^/]+)/)?.[1];
  const [remembered, remember] = useState(() => {
    try {
      return sessionStorage.getItem('project-scope') ?? '';
    } catch {
      return '';
    }
  });
  const project = pathProject ? decodeURIComponent(pathProject) : (explicit ?? remembered);
  useEffect(() => {
    remember(project);
    try {
      sessionStorage.setItem('project-scope', project);
    } catch {
      // 저장소 제한 시 현재 화면의 선택만 유지
    }
  }, [project]);
  const select = (value: string, replace = false) => {
    remember(value);
    const params = new URLSearchParams(location.search);
    params.set('project', value);
    if (replace && !project) {
      navigate({ search: params.toString() }, { replace: true });
      return;
    }
    params.delete('instance');
    params.delete('page');
    params.delete('check');
    params.delete('checkInstance');
    params.delete('certificate');
    params.delete('disk');
    params.delete('pool');
    const path = pathProject
      ? value
        ? `/projects/${encodeURIComponent(value)}`
        : '/projects'
      : location.pathname.startsWith('/incidents/')
        ? '/incidents'
        : location.pathname;
    navigate(`${path}?${params}`, { replace });
  };
  return <Scope.Provider value={{ project, select }}>{children}</Scope.Provider>;
}

export function isRuleEditor(pathname: string, search: string) {
  return (
    pathname === '/settings/thresholds' && new URLSearchParams(search).get('mode') !== 'limits'
  );
}

export function isIncidentInbox(pathname: string, search: string) {
  return pathname === '/incidents' && !new URLSearchParams(search).has('state');
}

export function ProjectSelector({
  beforeChange,
  id = 'global-project-select',
  ariaLabel = '프로젝트 선택',
}: {
  id?: string;
  ariaLabel?: string;
  beforeChange?: () => boolean;
}) {
  const screens = Grid.useBreakpoint();
  const { project, select } = useProjectScope();
  const query = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const items = query.data?.items ?? [];
  useEffect(() => {
    if (items.length && !items.some((item) => item.project_id === project)) {
      select(items[0].project_id, true);
    }
  }, [query.data, project]);
  return (
    <div className="global-project-selector">
      <label className="visually-hidden" htmlFor={id}>
        프로젝트
      </label>
      <ScopeSelect
        id={id}
        aria-label={ariaLabel}
        placement="bottomLeft"
        listHeight={screens.lg ? 256 : 160}
        searchLabel="프로젝트명·ID 검색"
        value={project || undefined}
        placeholder={query.isError ? '프로젝트 조회 실패' : '프로젝트 선택'}
        onChange={(value) => {
          if (!beforeChange || beforeChange()) select(value);
        }}
        disabled={!items.length}
        options={items.map((item) => ({
          value: item.project_id,
          label: item.display_name,
          detail: item.project_id,
        }))}
      />
    </div>
  );
}
