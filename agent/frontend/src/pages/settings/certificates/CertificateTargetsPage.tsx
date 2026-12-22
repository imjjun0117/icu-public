import { Modal } from 'antd';
import { RightOutlined, SearchOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getCertificates, getProjects } from '../../../api';
import { DashboardFrame } from '../../../components/DashboardFrame';
import { Failure, Loading, RefreshFailure } from '../../../components/QueryState';
import { TabButton, Button, Input, PageNavigation, Surface } from '../../../components/ui';
import type { Certificate, CertificateWrite } from '../../../generated';
import { formatDateTime } from '../../../utils/format';
import CertificateEditor from './CertificateEditor';
import CertificateResult from './CertificateResult';
import './certificate-targets.css';

const tabs = ['전체', '사용', '중지'] as const;
const pageSize = 6;

async function listTargets() {
  const first = await getCertificates();
  const items = [...first.items];
  for (let page = 1; page * first.size < first.total; page++) {
    items.push(...(await getCertificates({}, page)).items);
  }
  // 인스턴스별 임계치가 여러 개여도 수정은 인증서 대상 단위로 한다.
  return [...new Map(items.map((item) => [item.certificate_target_id, item])).values()];
}

export default function CertificateTargetsPage({ readOnly }: { readOnly: boolean }) {
  const [params] = useSearchParams();
  const [scope, setScope] = useState(params.get('project') ?? '');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<(typeof tabs)[number]>('전체');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number>();
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modal, holder] = Modal.useModal();
  const targets = useQuery({
    queryKey: ['certificates', 'settings'],
    queryFn: listTargets,
    refetchOnWindowFocus: !dirty,
  });
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const names = new Map(projects.data?.items.map((p) => [p.project_id, p.display_name]));
  const name = (id: string) => names.get(id) ?? id;
  const q = search.trim().toLowerCase();
  const matchesSearch = (c: Certificate) =>
    (!scope || scope === c.project_id) &&
    [c.hostname, c.sni_hostname, c.project_id, name(c.project_id)].some((s) =>
      s?.toLowerCase().includes(q),
    );
  const matchesTab = (c: Certificate) => tab === '전체' || c.enabled === (tab === '사용');
  const items = (targets.data ?? []).filter(matchesSearch);
  const filtered = items.filter(matchesTab);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const rows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const current = creating
    ? undefined
    : (rows.find((c) => c.certificate_target_id === selected) ?? rows[0]);

  function leave(action: () => void) {
    if (saving) return;
    function proceed() {
      setDirty(false);
      setCreating(false);
      setSelected(undefined);
      action();
    }
    if (!dirty) {
      proceed();
      return;
    }
    modal.confirm({
      title: '변경 내용을 버릴까요?',
      content: '저장하지 않은 입력 내용이 사라집니다.',
      okText: '버리고 이동',
      cancelText: '계속 편집',
      onOk: proceed,
    });
  }
  function saved(value: CertificateWrite, updated: Certificate[], id?: number) {
    const match = updated.find((c) =>
      id != null
        ? c.certificate_target_id === id
        : c.project_id === value.projectId &&
          c.hostname === value.hostname &&
          c.sni_hostname === value.sniHostname &&
          c.port === value.port,
    );
    let index = match ? updated.filter(matchesSearch).filter(matchesTab).indexOf(match) : -1;
    if (index < 0) {
      index = match ? updated.indexOf(match) : -1;
      setScope('');
      setTab('전체');
      setSearch('');
    }
    setPage(Math.max(1, Math.floor(index / pageSize) + 1));
    setSelected(match?.certificate_target_id);
    setCreating(false);
    setDirty(false);
  }
  const enabled = items.filter((c) => c.enabled).length;
  return (
    <DashboardFrame className="cert-targets" title="인증서 대상 관리" scope="none">
      {holder}
      <RefreshFailure
        visible={targets.isRefetchError}
        updatedAt={targets.dataUpdatedAt}
        retry={() => void targets.refetch()}
      />
      <Surface className="ct-work" bodyClassName="ct-grid">
        <section className="ct-directory">
          <header className="ct-bar">
            <h2>점검 대상</h2>
            {scope && (
              <Button
                type="text"
                disabled={saving}
                aria-label="프로젝트 필터 해제"
                onClick={() =>
                  leave(() => {
                    setPage(1);
                    setScope('');
                  })
                }
              >
                <span title={name(scope)}>{name(scope)}</span> ×
              </Button>
            )}
            {!readOnly && (
              <Button
                className="ct-end"
                type="primary"
                aria-label="인증서 대상 등록"
                disabled={creating || saving || !targets.data}
                onClick={() => leave(() => setCreating(true))}
              >
                대상 등록
              </Button>
            )}
          </header>
          <div className="ct-tools">
            <nav aria-label="대상 상태">
              {tabs.map((t, i) => (
                <TabButton
                  count={[items.length, enabled, items.length - enabled][i]}
                  key={t}
                  disabled={saving}
                  aria-pressed={tab === t}
                  onClick={() => {
                    if (tab !== t)
                      leave(() => {
                        setTab(t);
                        setPage(1);
                      });
                  }}
                >
                  {t}
                </TabButton>
              ))}
            </nav>
            <Input
              prefix={<SearchOutlined />}
              allowClear
              value={search}
              disabled={saving || dirty}
              aria-label="프로젝트 또는 호스트 검색"
              placeholder="프로젝트 또는 호스트 검색"
              onChange={(e) => {
                setPage(1);
                setSelected(undefined);
                setSearch(e.target.value);
              }}
            />
          </div>
          {targets.isPending ? (
            <Loading />
          ) : !targets.data ? (
            <Failure />
          ) : !rows.length ? (
            <div className="ct-empty">
              {items.length || search || scope || tab !== '전체'
                ? '조건에 맞는 점검 대상이 없습니다.'
                : '등록된 인증서 대상이 없습니다.'}
            </div>
          ) : (
            <>
              <table aria-label="인증서 대상 설정">
                <thead>
                  <tr>
                    <th>프로젝트</th>
                    <th>호스트</th>
                    <th>만료일</th>
                    <th>점검 주기</th>
                    <th>상태</th>
                    <th aria-label="선택" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => {
                    const id = c.certificate_target_id;
                    const minutes = c.check_interval_minutes ?? 360;
                    const host = c.hostname + (c.port === 443 ? '' : ':' + c.port);
                    return (
                      <tr key={id} aria-selected={current === c}>
                        <td title={name(c.project_id)}>{name(c.project_id)}</td>
                        <td title={host}>
                          <button
                            type="button"
                            aria-current={current === c}
                            disabled={saving}
                            aria-label={host + ' ' + (readOnly ? '조회' : '수정')}
                            onClick={() => {
                              if (current !== c) leave(() => setSelected(id));
                            }}
                          >
                            {host}
                          </button>
                        </td>
                        <td>
                          {c.not_after
                            ? formatDateTime(c.not_after).slice(0, 10).replaceAll('-', '.')
                            : '—'}
                        </td>
                        <td>{minutes % 60 ? minutes + '분' : minutes / 60 + '시간'}</td>
                        <td>
                          <span className="ct-status" data-enabled={c.enabled}>
                            {c.enabled ? '사용' : '중지'}
                          </span>
                        </td>
                        <td>
                          <RightOutlined />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {pages > 1 && (
                <PageNavigation
                  label="인증서 대상 페이지"
                  page={currentPage}
                  pageCount={pages}
                  disabled={saving}
                  onChange={(n) => {
                    if (n !== currentPage) leave(() => setPage(n));
                  }}
                />
              )}
            </>
          )}
        </section>
        {creating || current ? (
          <CertificateEditor
            key={current?.certificate_target_id ?? 'new'}
            target={current}
            initialProject={scope}
            projects={projects}
            readOnly={readOnly}
            onDirty={setDirty}
            onSaving={setSaving}
            onCancel={() => {
              setDirty(false);
              setCreating(false);
            }}
            onSaved={saved}
          />
        ) : (
          <div className="ct-placeholder">
            {!targets.data
              ? null
              : readOnly
                ? '조회할 대상이 없습니다.'
                : rows.length === 0 && !targets.data.length
                  ? '대상 등록에서 점검할 호스트를 추가하세요.'
                  : null}
          </div>
        )}
        {current && (
          <CertificateResult key={'result-' + current.certificate_target_id} target={current} />
        )}
      </Surface>
    </DashboardFrame>
  );
}
