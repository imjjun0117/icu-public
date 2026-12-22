// 기간 차트와 독립된 전체 요청 목록을 서버 페이지로 조회
import { useEffect } from 'react';
import { useXlogPage, type XlogChartData } from '../../hooks/useXlog';
import { useSearchParams } from 'react-router-dom';
import { Button, PageNavigation, Select, Surface, TextButton, Toolbar } from '../ui';
import { Empty } from '../QueryState';
import { Alert } from 'antd';
import { formatRequestTime } from './xlogTime';
import type { XlogItem, XlogZoom } from './XlogChart';

export default function XlogRequestList({
  project,
  instance,
  data,
  zoom,
  path,
  errorsOnly,
  onSelect,
  onBlock,
}: {
  project: string;
  instance: string;
  data: XlogChartData;
  zoom?: XlogZoom;
  path: string;
  errorsOnly: boolean;
  onSelect: (item: XlogItem) => void;
  onBlock?: (item: XlogItem) => void;
}) {
  const [params, setParams] = useSearchParams();
  const requestedPage = Number(params.get('page') ?? 1);
  const page =
    Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 2147483647
      ? requestedPage
      : 1;
  const requestedSize = Number(params.get('size') ?? 20);
  const size = requestedSize === 50 ? 50 : requestedSize === 100 ? 100 : 20;
  const total = zoom
    ? data.items.filter(({ payload: p }) => p.started_at >= zoom.start && p.started_at <= zoom.end)
        .length
    : data.summary.count;
  const query = useXlogPage({ project, instance, path, errorsOnly }, data, total, page, size, zoom);
  const { pageCount } = query;
  const changePage = (next: number) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set('page', String(next));
    setParams(nextParams);
  };
  useEffect(() => {
    if (page > pageCount) {
      const next = new URLSearchParams(params);
      next.set('page', String(pageCount));
      setParams(next, { replace: true });
    }
  }, [page, pageCount, params, setParams]);
  return (
    <Surface
      className="xlog-list-panel"
      title="XLog 요청 목록"
      role="region"
      aria-label="XLog 요청 목록"
      action={
        <Toolbar className="xlog-list-tools">
          <span aria-live="polite">총 {query.total.toLocaleString('ko-KR')}건</span>
          <label htmlFor="xlog-page-size">표시 개수</label>
          <Select
            id="xlog-page-size"
            aria-label="XLog 표시 개수"
            value={size}
            onChange={(next) => {
              const nextParams = new URLSearchParams(params);
              nextParams.set('size', String(next));
              nextParams.delete('page');
              setParams(nextParams);
            }}
            options={[20, 50, 100].map((value) => ({ value, label: `${value}개` }))}
          />
        </Toolbar>
      }
    >
      {query.isError && (
        <Alert
          type="error"
          title="요청 목록을 불러오지 못했습니다."
          action={<Button onClick={() => void query.refetch()}>목록 다시 조회</Button>}
        />
      )}
      <div className="xlog-table-scroll" aria-busy={query.isFetching}>
        <table className="xlog-request-table" aria-label="XLog 요청 목록">
          <colgroup>
            <col />
            <col />
            <col />
            <col />
            <col />
            {onBlock && <col className="xlog-request-action" />}
          </colgroup>
          <thead>
            <tr>
              <th scope="col">시각</th>
              <th scope="col">요청 IP</th>
              <th scope="col">요청</th>
              <th scope="col">응답시간</th>
              <th scope="col">HTTP</th>
              {onBlock && <th scope="col">관리</th>}
            </tr>
          </thead>
          <tbody>
            {query.rows.map((item) => (
              <tr key={item.id}>
                <td>
                  <TextButton
                    className="xlog-request-time"
                    title="요청 정보"
                    onClick={() => onSelect(item)}
                  >
                    {formatRequestTime(item.payload.started_at)}
                  </TextButton>
                </td>
                <td>{item.payload.client_ip || '미수집'}</td>
                <td>
                  <TextButton className="xlog-request-path" onClick={() => onSelect(item)}>
                    {item.payload.method} {item.payload.path}
                  </TextButton>
                </td>
                <td>{item.payload.duration_ms.toLocaleString('ko-KR')} ms</td>
                <td className={item.payload.status >= 400 ? 'xlog-http-error' : undefined}>
                  {item.payload.status}
                </td>
                {onBlock && (
                  <td>
                    {item.payload.client_ip && (
                      <Button
                        size="small"
                        aria-label={`${item.payload.client_ip} 차단`}
                        disabled={query.isPlaceholderData}
                        onClick={() => onBlock(item)}
                      >
                        차단
                      </Button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {query.loading ? (
          <p role="status">요청 목록을 불러오는 중입니다.</p>
        ) : (
          !query.isError && !query.rows.length && <Empty>조회 조건에 맞는 요청이 없습니다.</Empty>
        )}
      </div>
      <PageNavigation
        page={page}
        pageCount={pageCount}
        disabled={query.loading || query.isPlaceholderData || query.isError}
        onChange={changePage}
        label="XLog 요청 페이지 이동"
      />
    </Surface>
  );
}
