import { Button, Input, PageNavigation, Select } from '../../components/ui';
// 사용자 접근 및 설정 변경 이력 조회 화면
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { Collapse } from 'antd';
import { DownOutlined } from '@ant-design/icons';
import type { AuditEntry } from '../../generated';
import { getAudit, getProjects } from '../../api';
import { Empty, Failure, Loading, RefreshFailure } from '../../components/QueryState';
import { roleLabels } from '../../components/PermissionContext';
import { LabeledField } from './forms';
import { useProjectScope } from '../../components/ProjectScope';
import { formatDateTime } from '../../utils/format';

const entities: Record<string, string> = {
  projects: '프로젝트',
  instances: '인스턴스',
  check_definitions: '점검 설정',
  thresholds: '임계치',
  certificate_targets: '인증서 대상',
  app_users: '계정',
  app_roles: '역할',
  app_menus: '메뉴',
  role_menu_permissions: '메뉴 권한',
  user_project_access: '프로젝트 권한',
  log_sources: '로그 설정',
  LOG_VIEW: '서버 로그',
  REQUEST: '요청 처리',
};
const actions: Record<string, string> = {
  INSERT: '등록',
  UPDATE: '수정',
  DELETE: '삭제',
  POST: '실행·등록 요청',
  PUT: '변경 요청',
  READ: '조회',
};
const outcomes: Record<string, string> = {
  SUCCESS: '완료',
  ACCEPTED: '접수',
  FAILED: '실패',
  DENIED: '권한 없음',
};
const fields: Record<string, string> = {
  project_id: '프로젝트',
  instance_id: '인스턴스',
  check_id: '점검',
  username: '계정',
  role: '역할',
  role_id: '역할 ID',
  base_role: '기준 권한',
  builtin: '기본 역할',
  description: '설명',
  enabled: '사용',
  display_name: '표시명',
  monitoring_enabled: '점검 사용',
  automatic_enabled: '자동 실행',
  check_interval_seconds: '점검 주기(초)',
  poll_interval_seconds: '수집 주기(초)',
  warning_value: '경고 기준',
  critical_value: '위험 기준',
  password_changed: '비밀번호 변경',
  token_changed: '토큰 변경',
  service_profile_changed: '서비스 설정 변경',
  environment: '환경',
  agent_base_url: 'Collector 주소',
  api_checks_enabled: 'API 점검',
  hostname: '도메인',
  sni_hostname: '인증 도메인',
  port: '포트',
  check_interval_minutes: '점검 주기(분)',
  scope: '적용 범위',
  metric_key: '지표',
  name: '이름',
  category: '종류',
  direction: '점검 구분',
  certificate_target_id: '인증서 대상 ID',
};
function valueText(value: unknown) {
  return value == null
    ? '없음'
    : typeof value === 'boolean'
      ? value
        ? '예'
        : '아니오'
      : typeof value === 'string'
        ? (roleLabels[value] ?? value)
        : JSON.stringify(value);
}
export default function AuditSettingsTab() {
  const { project } = useProjectScope();
  const [page, setPage] = useState(0);
  const [draft, setDraft] = useState({ project, actor: '' });
  const [filters, setFilters] = useState(draft);
  const query = useQuery({
    queryKey: ['audit', page, filters],
    queryFn: () => getAudit(page, filters.project, filters.actor),
    refetchInterval: 15_000,
  });
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const columns: ProColumns<AuditEntry>[] = [
    {
      title: '시각',
      dataIndex: 'occurred_at',
      render: (_, entry) => (
        <time dateTime={entry.occurred_at}>{formatDateTime(entry.occurred_at, false)}</time>
      ),
    },
    { title: '변경자', dataIndex: 'actor' },
    {
      title: '항목',
      dataIndex: 'entity_type',
      renderText: (entity) => entities[String(entity)] ?? entity,
    },
    { title: '대상', dataIndex: 'target_id' },
    {
      title: '작업',
      dataIndex: 'action',
      renderText: (action) => actions[String(action)] ?? action,
    },
    {
      title: '결과·변경 내용',
      dataIndex: 'outcome',
      render: (_, entry) => {
        const before = entry.before_values ?? {};
        const after = entry.after_values ?? {};
        const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
          (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
        );
        return (
          <>
            {keys.length === 0 && (outcomes[entry.outcome] ?? entry.outcome)}
            {keys.length > 0 && (
              <Collapse
                expandIconPlacement="end"
                expandIcon={({ isActive }) => <DownOutlined rotate={isActive ? 180 : 0} />}
                items={[
                  {
                    key: 'diff',
                    label: `${outcomes[entry.outcome] ?? entry.outcome} · 변경 내용 ${keys.length}건`,
                    children: (
                      <dl>
                        {keys.map((key) => (
                          <div key={key}>
                            <dt>{fields[key] ?? key}</dt>
                            <dd>
                              {valueText(before[key])} → {valueText(after[key])}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ),
                  },
                ]}
              />
            )}
          </>
        );
      },
    },
  ];
  return (
    <>
      <form
        className="monitor-settings-toolbar"
        onSubmit={(event) => {
          event.preventDefault();
          setPage(0);
          setFilters({ ...draft });
        }}
      >
        <LabeledField id="audit-project" label="프로젝트">
          <Select
            id="audit-project"
            aria-label="프로젝트"
            value={draft.project}
            onChange={(project) => setDraft({ ...draft, project })}
            options={[
              { value: '', label: '전체 프로젝트' },
              ...(projects.data?.items ?? []).map((project) => ({
                value: project.project_id,
                label: project.display_name,
              })),
            ]}
          />
        </LabeledField>
        <LabeledField id="audit-actor" label="변경자">
          <Input
            id="audit-actor"
            value={draft.actor}
            placeholder="계정 ID"
            onChange={(event) => setDraft({ ...draft, actor: event.target.value })}
          />
        </LabeledField>
        <Button className="settings-search" htmlType="submit">
          검색
        </Button>
        <span className="settings-audit-refresh">15초마다 갱신</span>
      </form>
      <RefreshFailure
        visible={query.isError && Boolean(query.data)}
        updatedAt={query.dataUpdatedAt}
        retry={() => void query.refetch()}
      />
      {query.isPending ? (
        <Loading />
      ) : query.isError && !query.data ? (
        <Failure />
      ) : !query.data?.items.length ? (
        <Empty>변경 이력이 없습니다.</Empty>
      ) : (
        <>
          <ProTable<AuditEntry>
            className="settings-list-table"
            aria-label="변경 이력"
            rowKey="audit_id"
            dataSource={query.data.items}
            columns={columns.map((column, index) => ({
              ...column,
              width: `${[186, 150, 147, 200, 145, 324][index] / 11.52}%`,
            }))}
            search={false}
            options={false}
            pagination={false}
            scroll={{ x: 1152 }}
            tableLayout="fixed"
          />
          <p className="settings-help">
            전체 {query.data.total.toLocaleString('ko-KR')}건 · 페이지당 {query.data.size}건
          </p>
          <PageNavigation
            page={page + 1}
            pageCount={Math.max(1, Math.ceil(query.data.total / query.data.size))}
            onChange={(next) => setPage(next - 1)}
            disabled={query.isFetching || query.isError}
            label="변경 이력 페이지 이동"
          />
          <p className="settings-audit-note">변경 건수를 열어 전후 값과 실패 사유 확인</p>
        </>
      )}
    </>
  );
}
