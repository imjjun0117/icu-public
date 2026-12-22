import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowUpOutlined, LeftOutlined, RightOutlined, DownOutlined } from '@ant-design/icons';
import { Surface, Button } from '../../../components/ui';
import { Failure, Loading } from '../../../components/QueryState';
import type { Project, Instance, AuditEntry } from '../../../generated';
import { getAudit } from '../../../api';
import { formatDateTime } from '../../../utils/format';
import { actions, entities, fields, outcomes, valueText } from './auditPresentation';

function rowsByHeight() {
  return Math.max(3, Math.min(6, Math.floor((window.innerHeight - 700) / 42)));
}

function changeText(entry: AuditEntry) {
  const before = entry.before_values ?? {};
  const after = entry.after_values ?? {};
  const changes = Object.keys(fields).filter(
    (k) =>
      !['project_id', 'instance_id'].includes(k) &&
      before[k] !== after[k] &&
      [before[k], after[k]].every((v) => v == null || typeof v !== 'object'),
  );
  if (!changes.length || entry.outcome !== 'SUCCESS')
    return outcomes[entry.outcome] ?? entry.outcome;
  return changes
    .map((k) => fields[k] + '  ' + valueText(before[k]) + ' → ' + valueText(after[k]))
    .join(' · ');
}

export default function RecentChanges({
  project,
  instances,
}: {
  project: Project;
  instances: Instance[];
}) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(rowsByHeight);
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const resize = () => {
      const count = rowsByHeight();
      if (count !== size) {
        setSize(count);
        setPage(0);
      }
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [size]);
  const id = project.project_id;
  const query = useQuery({
    queryKey: ['audit', 'recent', id, page, size],
    queryFn: () => getAudit(page, id, '', size),
    enabled: open,
    placeholderData: keepPreviousData,
  });
  const total = query.data?.total ?? 0;
  const pages = Math.ceil(total / size);
  useEffect(() => {
    if (query.isSuccess && !query.isPlaceholderData && page >= pages && page > 0)
      setPage(Math.max(0, pages - 1));
  }, [pages, page, query.isSuccess, query.isPlaceholderData]);
  return (
    <Surface className="project-history">
      <header className="project-bar">
        <h3>
          최근 변경 이력 <small>{project.display_name}</small>
        </h3>
        <div className="project-actions">
          {open && query.data && <span>전체 {total.toLocaleString()}건</span>}
          {open && pages > 1 && (
            <>
              <Button
                type="text"
                aria-label="이전 이력"
                disabled={!page || query.isFetching}
                icon={<LeftOutlined />}
                onClick={() => setPage(page - 1)}
              />
              <span aria-live="polite">
                {page + 1} / {pages}
              </span>
              <Button
                type="text"
                aria-label="다음 이력"
                disabled={page + 1 >= pages || query.isFetching}
                icon={<RightOutlined />}
                onClick={() => setPage(page + 1)}
              />
            </>
          )}
          <Link to={'/settings/audit?' + new URLSearchParams({ project: id })}>
            전체 보기 <ArrowUpOutlined rotate={45} />
          </Link>
          <Button
            type="text"
            aria-label={open ? '변경 이력 접기' : '변경 이력 펼치기'}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            icon={<DownOutlined rotate={open ? 180 : 0} />}
          />
        </div>
      </header>
      {open && (
        <div aria-busy={query.isFetching}>
          {query.isPending ? (
            <Loading />
          ) : query.isError ? (
            <Failure />
          ) : !total ? (
            <p>변경 이력이 없습니다.</p>
          ) : (
            <table aria-label="최근 변경 이력">
              <thead>
                <tr>
                  <th>변경 시각</th>
                  <th>대상</th>
                  <th>작업</th>
                  <th>변경 내용</th>
                  <th>변경자</th>
                </tr>
              </thead>
              <tbody>
                {query.data.items.map((entry) => {
                  const target =
                    entry.entity_type === 'projects'
                      ? project.display_name
                      : (instances.find(
                          (i) =>
                            entry.entity_type === 'instances' &&
                            i.instance_id ===
                              (entry.after_values?.instance_id ??
                                entry.before_values?.instance_id ??
                                entry.target_id),
                        )?.display_name ?? entry.target_id);
                  const summary = changeText(entry);
                  return (
                    <tr key={entry.audit_id}>
                      <td>{formatDateTime(entry.occurred_at, false)}</td>
                      <td title={target}>{target}</td>
                      <td>
                        {entities[entry.entity_type] ?? entry.entity_type}{' '}
                        {actions[entry.action] ?? entry.action}
                      </td>
                      <td title={summary}>{summary}</td>
                      <td>{entry.actor}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </Surface>
  );
}
