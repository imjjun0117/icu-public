import { Link, useSearchParams } from 'react-router-dom';
import { PageTitle, TextButton, Input, Select } from '../../../components/ui';

// 상단 프로젝트 범위에서 장애 규칙 목록·등록·수정·삭제를 함께 관리
import { useQueries, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Grid } from 'antd';
import { getProjects, getInstances, getInstanceThresholds } from '../../../api';
import type { InstanceThresholdMetric as Metric } from '../../../generated';
import { useProjectScope } from '../../../components/ProjectScope';
import { usePermissions } from '../../../components/PermissionContext';
import { Empty, Loading, Failure } from '../../../components/QueryState';
import Surface from '../../../components/ui/Surface';
import { LabeledField } from '../forms';
import InstanceThresholdSettings from './InstanceThresholdSettings';
import { descriptions, displayed } from './thresholdPresentation';
import '../rules/rules.css';

type Rule = Metric & { instanceId: string; instanceName: string };

export default function ThresholdLimits({ readOnly = false }: { readOnly?: boolean }) {
  const { project } = useProjectScope();
  const [params] = useSearchParams();
  // 프로젝트 변경 시 필터·편집 창을 함께 초기화해 다른 범위로 저장하지 않도록 차단
  return (
    <ProjectRules
      key={project}
      project={project}
      initialInstance={params.get('instance') ?? ''}
      readOnly={readOnly}
    />
  );
}

function ProjectRules({
  project,
  initialInstance,
  readOnly,
}: {
  project: string;
  initialInstance: string;
  readOnly: boolean;
}) {
  const { canWrite } = usePermissions();
  const compact = !Grid.useBreakpoint().md;
  const [instance, setInstance] = useState(initialInstance);
  const [metric, setMetric] = useState('');
  const [state, setState] = useState('all');
  const [editor, setEditor] = useState<{
    instanceId: string;
    type: 'add' | 'edit' | 'delete';
    metric?: Metric;
  }>();
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const instances = useQuery({
    queryKey: ['instances', project],
    queryFn: () => getInstances(project),
    enabled: Boolean(project),
  });
  const rules = useQueries({
    queries: (instances.data?.items ?? []).map((item) => ({
      queryKey: ['instance-thresholds', project, item.instance_id],
      queryFn: () => getInstanceThresholds(project, item.instance_id),
      retry: false,
    })),
  });
  const rows: Rule[] = rules.flatMap((query, index) =>
    (query.data?.metrics ?? []).map((rule) => ({
      ...rule,
      instanceId: instances.data!.items[index].instance_id,
      instanceName: instances.data!.items[index].display_name,
    })),
  );
  const visible = rows.filter(
    (row) => (!instance || row.instanceId === instance) && (!metric || row.metricKey === metric),
  );
  const projectName =
    projects.data?.items.find((item) => item.project_id === project)?.display_name ?? project;
  const loading = Boolean(project) && (instances.isPending || rules.some((rule) => rule.isPending));
  const failed =
    projects.isError ||
    (Boolean(project) && instances.isError) ||
    rules.some((rule) => rule.isError);
  const writable = canWrite && !readOnly;
  const actions = (row: Rule) => (
    <div className="rule-row-actions">
      <TextButton
        type="button"
        disabled={!writable}
        aria-label={`${descriptions[row.metricKey].name} 수정`}
        onClick={() => setEditor({ instanceId: row.instanceId, type: 'edit', metric: row })}
      >
        <span>수정</span>
      </TextButton>
      <TextButton
        type="button"
        className="rule-delete-action"
        disabled={!writable}
        aria-label={`${descriptions[row.metricKey].name} 삭제`}
        onClick={() => setEditor({ instanceId: row.instanceId, type: 'delete', metric: row })}
      >
        <span>삭제</span>
      </TextButton>
    </div>
  );

  return (
    <div className="rules-page ui-page ui-page--fluid ui-page--start">
      <PageTitle
        className="rules-page-heading"
        title="장애 규칙 등록"
        description="선택한 프로젝트의 인스턴스별 경고·위험 기준과 알림 수신자를 관리합니다."
      />
      {readOnly && (
        <Alert
          type="info"
          title="모바일에서는 조회만 지원합니다. 설정 변경은 태블릿 또는 데스크톱에서 진행해 주세요."
        />
      )}
      {!canWrite && <Alert type="info" title="조회 전용 계정입니다. 설정을 변경할 수 없습니다." />}
      <aside className="rules-feature-note" aria-label="지원 기능 안내">
        <strong>
          <Link
            to={`?project=${encodeURIComponent(project)}&instance=${encodeURIComponent(instance)}`}
          >
            장애 등록 조건으로 돌아가기
          </Link>
        </strong>
        <p>
          표시 임계치와 수신 이메일을 관리합니다. 별도 저장한 서버 자원 장애 등록 조건에는 영향을
          주지 않습니다.
        </p>
      </aside>
      <div className="rules-filters" role="region" aria-label="장애 규칙 필터">
        <LabeledField id="threshold-metric-filter" label="측정 항목">
          <Select
            id="threshold-metric-filter"
            aria-label="측정 항목"
            value={metric}
            onChange={setMetric}
            options={[
              { value: '', label: '전체 항목' },
              ...Object.entries(descriptions).map(([value, item]) => ({ value, label: item.name })),
            ]}
          />
        </LabeledField>
        <LabeledField id="threshold-instance" label="인스턴스">
          <Select
            id="threshold-instance"
            aria-label="인스턴스"
            value={instance}
            onChange={setInstance}
            disabled={!project || instances.isPending || instances.isError}
            options={[
              { value: '', label: '전체 인스턴스' },
              ...(instances.data?.items ?? []).map((item) => ({
                value: item.instance_id,
                label: item.display_name,
              })),
            ]}
          />
        </LabeledField>
        <LabeledField id="threshold-rule-state" label="상태">
          <Select
            id="threshold-rule-state"
            aria-label="규칙 상태"
            value={state}
            onChange={setState}
            options={[
              { value: 'all', label: '전체' },
              { value: 'active', label: '사용 중' },
              { value: 'stopped', label: '중지 · 미지원', disabled: true },
            ]}
          />
        </LabeledField>
        <TextButton
          type="button"
          className="ui-control ui-control--selected rules-register"
          disabled={!writable || loading || !instances.data?.items.length}
          onClick={() =>
            setEditor({ instanceId: instance || instances.data!.items[0].instance_id, type: 'add' })
          }
        >
          <span>규칙 등록</span>
        </TextButton>
        <p className="rules-count">등록된 규칙 · {visible.length}개</p>
      </div>
      {failed && (
        <Failure message="일부 장애 규칙을 불러오지 못했습니다. 조회된 규칙은 유지합니다." />
      )}
      {loading ? (
        <Loading />
      ) : (
        <Surface className="rules-list" role="region" aria-label="장애 규칙 목록">
          {!visible.length ? (
            <Empty>
              {project
                ? '선택한 조건의 등록된 규칙이 없습니다.'
                : '상단에서 프로젝트를 선택하세요.'}
            </Empty>
          ) : compact ? (
            <div className="rule-mobile-cards">
              {visible.map((row) => (
                <article
                  className="ui-surface rule-mobile-card"
                  key={`${row.instanceId}/${row.metricKey}`}
                >
                  <strong>{descriptions[row.metricKey].name}</strong>
                  <p>
                    {projectName} / {row.instanceName}
                  </p>
                  <p>{ruleCriteria(row)}</p>
                  <p>{row.certificateTargetLabel}</p>
                  <p>
                    {row.recipientEmails.length
                      ? `수신자 ${row.recipientEmails.length}명`
                      : '수신자 미설정'}{' '}
                    · 사용 중
                  </p>
                  {actions(row)}
                </article>
              ))}
            </div>
          ) : (
            <div
              className="rules-table-scroll"
              tabIndex={0}
              role="region"
              aria-label="규칙 표 스크롤"
            >
              <table className="rules-table" aria-label="장애 규칙">
                <colgroup>
                  <col className="rule-col-name" />
                  <col className="rule-col-scope" />
                  <col />
                  <col className="rule-col-notification" />
                  <col className="rule-col-state" />
                  <col className="rule-col-actions" />
                </colgroup>
                <thead>
                  <tr>
                    {['규칙', '적용 범위', '경고·위험 기준', '알림', '상태', '작업'].map(
                      (label) => (
                        <th scope="col" key={label}>
                          {label}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => (
                    <tr key={`${row.instanceId}/${row.metricKey}`}>
                      <td className="rule-name">
                        <strong>{descriptions[row.metricKey].name}</strong>
                        <span>
                          {row.metricKey === 'CERTIFICATE_DAYS'
                            ? '인증서 대상 · 남은 일수'
                            : row.metricKey === 'API_LATENCY_MS'
                              ? '응답시간 · 사용자 기준'
                              : `자원 지표 · ${row.useDefault ? '기본 기준' : '사용자 기준'}`}
                        </span>
                      </td>
                      <td className="rule-scope">
                        <span>{projectName}</span>
                        <span>
                          {row.instanceName}
                          {row.certificateTargetLabel ? ` · ${row.certificateTargetLabel}` : ''}
                        </span>
                      </td>
                      <td className="rule-criteria">{ruleCriteria(row)}</td>
                      <td className="rule-notification">
                        <span>
                          {row.recipientEmails.length
                            ? `수신자 ${row.recipientEmails.length}명`
                            : '미설정'}
                        </span>
                        <small>발송 미연결</small>
                      </td>
                      <td className="rule-state">사용 중</td>
                      <td className="rule-actions-cell">{actions(row)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <footer className="rules-list-footer">
            <span>등록된 규칙 {visible.length}개 · 기준값과 수신 이메일을 관리합니다.</span>
            <span>{visible.length ? '1 / 1' : '0 / 0'}</span>
          </footer>
        </Surface>
      )}
      {editor && (
        <InstanceThresholdSettings
          key={`${project}/${editor.instanceId}/${editor.type}`}
          projectId={project}
          instanceId={editor.instanceId}
          editorAction={editor}
          onEditorClose={() => setEditor(undefined)}
          scopeFields={
            <>
              <LabeledField id="rule-project" label="현재 프로젝트">
                <Input id="rule-project" readOnly value={projectName} />
              </LabeledField>
              <LabeledField id="rule-instance" label="인스턴스">
                <Select
                  id="rule-instance"
                  aria-label="규칙 인스턴스"
                  value={editor.instanceId}
                  disabled={editor.type !== 'add'}
                  onChange={(instanceId) => setEditor({ ...editor, instanceId })}
                  options={(instances.data?.items ?? []).map((item) => ({
                    value: item.instance_id,
                    label: item.display_name,
                  }))}
                />
              </LabeledField>
            </>
          }
        />
      )}
    </div>
  );
}

function ruleCriteria(row: Metric) {
  const { unit } = descriptions[row.metricKey];
  const compare = row.metricKey === 'CERTIFICATE_DAYS' ? ' 이하' : '';
  return `경고 ${displayed(row.warningValue, row.metricKey)}${unit}${compare} · 위험 ${displayed(row.criticalValue, row.metricKey)}${unit}${compare}`;
}
