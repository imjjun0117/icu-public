import { useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { App, Grid } from 'antd';
import {
  CalendarOutlined,
  DownloadOutlined,
  ExportOutlined,
  FileTextOutlined,
  PaperClipOutlined,
  RightOutlined,
  LeftOutlined,
  SearchOutlined,
  CloseOutlined,
  StarOutlined,
  StarFilled,
  ExpandOutlined,
  CompressOutlined,
  DownOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  TabButton,
  Button,
  Input,
  PageNavigation,
  PanelLoading,
  Surface,
} from '../../components/ui';
import { DashboardFrame } from '../../components/DashboardFrame';
import { usePermissions } from '../../components/PermissionContext';
import { Empty, Failure } from '../../components/QueryState';
import { DefaultService, type Notice } from '../../generated';
import './notices.css';

const PAGE_SIZE = 20;
const tabs = { all: '전체', new: '새 공지', saved: '저장' } as const;
type Tab = keyof typeof tabs;
const keys = Object.keys(tabs) as Tab[];

function useSavedNotices() {
  const { username } = usePermissions();
  const key = 'notice-stars:' + username;
  const { message } = App.useApp();
  const [saved, setSaved] = useState<number[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(key) ?? '[]');
      if (Array.isArray(ids) && ids.every((id) => Number.isSafeInteger(id) && id > 0)) return ids;
    } catch {
      /* 저장소 사용이 제한된 경우에도 공지를 조회할 수 있다. */
    }
    return [];
  });
  function toggle(id: number) {
    const next = saved.includes(id) ? saved.filter((v) => v !== id) : [...saved, id];
    if (next.length > 200) {
      void message.info('공지는 이 브라우저에 최대 200건까지 저장할 수 있습니다.');
      return;
    }
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setSaved(next);
    } catch {
      void message.error('이 브라우저에 공지를 저장할 수 없습니다.');
    }
  }
  return { saved, toggle };
}

export default function NoticesPage() {
  const { noticeId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const desktop = Grid.useBreakpoint().lg ?? window.innerWidth >= 992;
  const [expanded, setExpanded] = useState(false);
  const { saved, toggle } = useSavedNotices();
  const requested = Number(params.get('page'));
  const page =
    Number.isSafeInteger(requested) && requested > 0 && requested <= 2147483647 / PAGE_SIZE
      ? requested
      : 0;
  const tab = keys.find((t) => t === params.get('tab')) ?? 'all';
  const ascending = params.get('sort') === 'asc';
  const keyword = params.get('keyword') || undefined;
  const start = params.get('start') || undefined;
  const end = params.get('end') || undefined;
  const queries = useQueries({
    queries: keys.map((t) => {
      const active = t === tab;
      const options = {
        page: active ? page : 0,
        size: active ? PAGE_SIZE : 1,
        keyword,
        start,
        end,
        sort: active && ascending ? 'date,asc' : undefined,
        newOnly: t === 'new' || undefined,
        ids: t === 'saved' ? saved : undefined,
      };
      return {
        queryKey: ['notices', options],
        queryFn: () => DefaultService.listNotices(options),
        enabled: t !== 'saved' || saved.length > 0,
        staleTime: 30000,
      };
    }),
  });
  const query = queries[keys.indexOf(tab)];
  const emptySaved = tab === 'saved' && !saved.length;
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const pageCount = Math.ceil(total / PAGE_SIZE);
  const edge = params.get('edge');
  const listOnly = params.get('view') === 'list' || (!desktop && !noticeId && !edge);
  const id = listOnly
    ? undefined
    : noticeId
      ? Number(noticeId)
      : edge === 'last'
        ? items.at(-1)?.id
        : items[0]?.id;
  const index = items.findIndex((item) => item.id === id);
  const position = page * PAGE_SIZE + index + 1;
  const detail = id !== undefined;
  const loadingDetail = !listOnly && query.isPending && !emptySaved && !detail;
  const wide = detail && expanded && desktop;
  const list = useRef<HTMLUListElement>(null);
  const reader = useRef<HTMLDivElement>(null);
  const previousSelection = useRef<number | undefined>(undefined);
  const search = new URLSearchParams(params);
  search.delete('edge');
  search.delete('view');
  const toNotice = (item: Notice) => ({
    pathname: '/notices/' + item.id,
    search: search.toString(),
  });
  const back = new URLSearchParams(search);
  back.set('view', 'list');

  function changePage(number: number, boundary?: 'first' | 'last') {
    const next = new URLSearchParams(search);
    next.set('page', String(number - 1));
    if (boundary) next.set('edge', boundary);
    else if (listOnly) next.set('view', 'list');
    navigate({ pathname: '/notices', search: next.toString() });
  }
  function step(offset: number) {
    const item = items[index + offset];
    if (item) navigate(toNotice(item));
    else if (offset > 0) changePage(page + 2, 'first');
    else changePage(page, 'last');
  }
  function filter(field: 'tab' | 'sort', value: string) {
    const next = new URLSearchParams(search);
    next.delete('page');
    if (value) next.set(field, value);
    else next.delete(field);
    navigate({ pathname: '/notices', search: next.toString() });
  }
  function star(value: number, title: string, withText = false) {
    const on = saved.includes(value);
    const label = on ? '저장 해제' : '공지 저장';
    return (
      <button
        type="button"
        className="notice-star"
        aria-label={title + ' ' + label}
        title={label}
        aria-pressed={on}
        onClick={() => {
          if (on && tab === 'saved' && (id === value || items.length === 1)) {
            if (items.length === 1 && page > 0) changePage(page);
            else if (detail)
              navigate({ pathname: '/notices', search: search.toString() }, { replace: true });
          }
          toggle(value);
        }}
      >
        {on ? <StarFilled /> : <StarOutlined />}
        {withText && (on ? '저장됨' : label)}
      </button>
    );
  }
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [page, keyword, start, end, ascending, tab]);
  useLayoutEffect(() => {
    if (reader.current) reader.current.scrollTop = 0;
    document.documentElement.scrollTop = 0;
    if (listOnly && previousSelection.current) {
      list.current
        ?.querySelector<HTMLAnchorElement>(`[data-notice-id="${previousSelection.current}"]`)
        ?.focus();
    }
    previousSelection.current = id;
    const row = list.current?.querySelector('[aria-current="true"]');
    if (row && list.current) {
      const box = list.current.getBoundingClientRect(),
        rect = row.getBoundingClientRect();
      if (rect.top < box.top + 32) list.current.scrollTop += rect.top - box.top - 32;
      else if (rect.bottom > box.bottom) list.current.scrollTop += rect.bottom - box.bottom;
    }
  }, [id, noticeId, index, wide, listOnly]);
  useEffect(() => {
    if (!detail) return;
    const close = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.target instanceof HTMLInputElement ||
        document.querySelector('.ant-drawer-open,.ant-modal-wrap')
      )
        return;
      if (wide) setExpanded(false);
      else navigate({ pathname: '/notices', search: back.toString() });
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  });
  const counts = keys.map((t, i) => (t === 'saved' && !saved.length ? 0 : queries[i].data?.total));
  return (
    <DashboardFrame
      className="notice-page"
      title="보안공지"
      scope="none"
      actions={<small>KISA 보호나라</small>}
    >
      <div className="notice-workspace" data-split={(detail || loadingDetail) && desktop && !wide}>
        <Surface
          className="notice-panel"
          hidden={wide || (!desktop && (detail || loadingDetail))}
          title="공지 목록"
          action={
            <div className="notice-tabs">
              {keys.map((t, i) => (
                <TabButton
                  count={counts[i]}
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => filter('tab', t)}
                >
                  {tabs[t]}
                </TabButton>
              ))}
            </div>
          }
        >
          <NoticeFilters
            key={JSON.stringify([keyword, start, end])}
            ascending={ascending}
            onSort={() => filter('sort', ascending ? '' : 'asc')}
          />
          {query.isPending && !emptySaved ? (
            <PanelLoading label="공지 목록" />
          ) : query.isError ? (
            <Failure />
          ) : !items.length ? (
            <Empty>
              {keyword || start || end
                ? '조건에 맞는 보안공지가 없습니다.'
                : tab === 'saved'
                  ? '저장한 공지가 없습니다.'
                  : tab === 'new'
                    ? '새 공지가 없습니다.'
                    : '등록된 보안공지가 없습니다.'}
            </Empty>
          ) : (
            <ul ref={list} className="notice-list" aria-label="KISA 보안공지">
              {items.map((item, i) => (
                <li key={item.id}>
                  {items[i - 1]?.publishedOn !== item.publishedOn && (
                    <div className="notice-day">
                      <time dateTime={item.publishedOn}>
                        {new Date(item.publishedOn + 'T00:00:00').toLocaleDateString('ko-KR', {
                          year: 'numeric',
                          month: 'long',
                          day: 'numeric',
                          weekday: 'short',
                        })}
                      </time>
                    </div>
                  )}
                  <div className="notice-row" data-active={id === item.id}>
                    <Link
                      to={toNotice(item)}
                      data-notice-id={item.id}
                      aria-label={item.title}
                      aria-current={id === item.id}
                      aria-description={`${item.isNew ? '새 공지, ' : ''}게시일 ${item.publishedOn}`}
                    >
                      <FileTextOutlined aria-hidden />
                      <span className="notice-title">{item.title}</span>
                      {item.isNew && <span className="notice-new">NEW</span>}
                    </Link>
                    {star(item.id, item.title)}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {pageCount > 1 && (
            <footer className="notice-pages">
              <span>
                전체 {total.toLocaleString()}건
                {items.length > 0 &&
                  ` 중 ${page * PAGE_SIZE + 1}–${page * PAGE_SIZE + items.length}건`}
              </span>
              <PageNavigation page={page + 1} pageCount={pageCount} onChange={changePage} />
            </footer>
          )}
        </Surface>
        {loadingDetail && (
          <Surface className="notice-detail" title="공지 상세">
            <PanelLoading label="공지 상세" />
          </Surface>
        )}
        {detail && (
          <Surface
            className="notice-detail"
            title="공지 상세"
            action={
              <>
                {index >= 0 && (
                  <>
                    {star(id, items[index].title, true)}
                    <span className="notice-position">
                      {position} / {total}
                    </span>
                    <button
                      className="dashboard-icon"
                      aria-label="이전 공지"
                      disabled={position <= 1}
                      onClick={() => step(-1)}
                    >
                      <LeftOutlined />
                    </button>
                    <button
                      className="dashboard-icon"
                      aria-label="다음 공지"
                      disabled={position >= total}
                      onClick={() => step(1)}
                    >
                      <RightOutlined />
                    </button>
                  </>
                )}
                {desktop && (
                  <button
                    className="dashboard-icon"
                    aria-label={wide ? '목록 표시' : '본문 넓게 보기'}
                    onClick={() => setExpanded(!wide)}
                  >
                    {wide ? <CompressOutlined /> : <ExpandOutlined />}
                  </button>
                )}
                <Link
                  className="dashboard-icon"
                  aria-label="보안공지 목록"
                  title="상세 닫기"
                  to={{ pathname: '/notices', search: back.toString() }}
                  onClick={() => setExpanded(false)}
                >
                  <CloseOutlined />
                </Link>
              </>
            }
          >
            <div className="notice-reader" ref={reader}>
              <NoticeDetail id={id} key={id} />
            </div>
            {index >= 0 && position < total && (
              <button className="notice-following" onClick={() => step(1)}>
                다음 공지<span>{items[index + 1]?.title ?? '다음 페이지 첫 공지'}</span>
                <RightOutlined />
              </button>
            )}
          </Surface>
        )}
      </div>
    </DashboardFrame>
  );
}
function NoticeFilters({ ascending, onSort }: { ascending: boolean; onSort: () => void }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [keyword, setKeyword] = useState(params.get('keyword') ?? '');
  const [start, setStart] = useState(params.get('start') ?? '');
  const [end, setEnd] = useState(params.get('end') ?? '');
  const [showDates, setShowDates] = useState(Boolean(start || end));

  function apply(filters: Record<string, string>) {
    const next = new URLSearchParams();
    const project = params.get('project');
    if (project) {
      next.set('project', project);
    }
    for (const [field, value] of Object.entries(filters)) {
      if (value) {
        next.set(field, value);
      }
    }
    for (const key of ['sort', 'tab']) {
      const v = params.get(key);
      if (v) next.set(key, v);
    }
    navigate({ pathname: '/notices', search: next.toString() });
  }

  return (
    <form
      className="notice-filters"
      onSubmit={(event) => {
        event.preventDefault();
        apply({ keyword: keyword.trim(), start, end });
      }}
    >
      <div className="notice-search">
        <Input
          aria-label="제목·본문 검색"
          placeholder="제목·본문 검색"
          prefix={<SearchOutlined aria-hidden="true" />}
          maxLength={200}
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          onClear={() => {
            if (params.has('keyword')) {
              apply({ start: params.get('start') ?? '', end: params.get('end') ?? '' });
            }
          }}
          allowClear
        />
        <Button
          icon={<CalendarOutlined aria-hidden="true" />}
          aria-expanded={showDates}
          intent={showDates || start || end ? 'soft' : 'secondary'}
          onClick={(event) => {
            if (!showDates || event.currentTarget.closest('form')?.reportValidity()) {
              setShowDates(!showDates);
            }
          }}
        >
          게시일
        </Button>
        <Button htmlType="submit" intent="primary">
          검색
        </Button>
        <button type="button" className="notice-sort" onClick={onSort}>
          {ascending ? '오래된순' : '최신순'}
          {ascending ? <UpOutlined /> : <DownOutlined />}
        </button>
      </div>
      {(showDates || start || end) && (
        <div className="notice-range">
          {showDates ? (
            <>
              <Input
                aria-label="게시 시작일"
                type="date"
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
              <span>~</span>
              <Input
                aria-label="게시 종료일"
                type="date"
                min={start}
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            </>
          ) : (
            <span>
              {start} ~ {end}
            </span>
          )}
          <Button
            intent="text"
            onClick={() => {
              setKeyword('');
              setStart('');
              setEnd('');
              setShowDates(false);
              apply({});
            }}
          >
            초기화
          </Button>
        </div>
      )}
    </form>
  );
}

function NoticeDetail({ id }: { id: number }) {
  const valid = Number.isSafeInteger(id) && id > 0;
  const query = useQuery({
    queryKey: ['notices', id],
    queryFn: () => DefaultService.getNotice({ id }),
    enabled: valid,
  });
  const notice = query.data;
  return (
    <>
      {!valid || query.isError ? (
        <Failure message="보안공지를 불러올 수 없습니다." />
      ) : !notice ? (
        <PanelLoading label="공지 상세" />
      ) : (
        <div className="notice-copy">
          <div className="notice-heading">
            <h2>{notice.title}</h2>
            <a href={notice.sourceUrl} target="_blank" rel="noopener noreferrer">
              원문 보기 <ExportOutlined />
            </a>
          </div>
          <p>
            KISA 보호나라 · <time>{notice.publishedOn}</time>
          </p>
          {notice.attachments.length > 0 && (
            <section className="notice-files" aria-labelledby="notice-files-title">
              <h2 id="notice-files-title">
                <PaperClipOutlined aria-hidden="true" /> 첨부파일 {notice.attachments.length}건
              </h2>
              {notice.attachments.map((file) => (
                <a key={file.url} href={file.url} target="_blank" rel="noopener noreferrer">
                  <span>{file.name}</span>
                  <DownloadOutlined aria-hidden="true" />
                </a>
              ))}
            </section>
          )}
          {notice.bodyHtml ? (
            <article
              className="notice-body"
              dangerouslySetInnerHTML={{ __html: notice.bodyHtml }}
            />
          ) : (
            <p>본문을 아직 불러오지 못했습니다. 원문 보기에서 확인해 주세요.</p>
          )}
        </div>
      )}
    </>
  );
}
