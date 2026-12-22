// 기간 차트와 독립된 전체 요청 목록을 서버 페이지로 조회
import { useEffect } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { DefaultService } from '../../generated';
import { Button, PageNavigation, Select, Surface, TextButton, Toolbar } from '../ui';
import { Empty } from '../QueryState';
import { Alert } from 'antd';
import { formatRequestTime } from './xlogTime';
import type { XlogItem } from './XlogChart';

export default function XlogRequestList({
  project,
  instance,
  minutes,
  path,
  errorsOnly,
  onSelect,
  onBlock,
}: {
  project: string;
  instance: string;
  minutes: number;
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
  const query = useQuery({
    queryKey: ['xlog-list', project, instance, minutes, path, errorsOnly, page, size],
    queryFn: () =>
      DefaultService.getXlog({
        project,
        instance,
        minutes,
        path,
        errorsOnly,
        includeTimings: false,
        page: page - 1,
        size,
      }),
    placeholderData: keepPreviousData,
    refetchInterval: page === 1 ? 5000 : false,
    retry: false,
  });
  const total = query.data?.summary.count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const changePage = (next: number) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set('page', String(next));
    setParams(nextParams);
  };
  useEffect(() => {
    if (query.data && !query.isPlaceholderData && page > pageCount) {
      const next = new URLSearchParams(params);
      next.set('page', String(pageCount));
      setParams(next, { replace: true });
    }
  }, [page, pageCount, query.data, query.isPlaceholderData, params, setParams]);
  return (
    <Surface
      className="xlog-list-panel"
      title="XLog 요청 목록"
      role="region"
      aria-label="XLog 요청 목록"
      action={
        <Toolbar className="xlog-list-tools">
          <span aria-live="polite">총 {total.toLocaleString('ko-KR')}건</span>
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
            {query.data?.items.map((item) => (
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
        {query.isPending ? (
          <p role="status">요청 목록을 불러오는 중입니다.</p>
        ) : (
          !query.isError &&
          !query.data?.items.length && <Empty>조회 조건에 맞는 요청이 없습니다.</Empty>
        )}
      </div>
      <PageNavigation
        page={page}
        pageCount={pageCount}
        disabled={query.isPending || query.isPlaceholderData || query.isError}
        onChange={changePage}
        label="XLog 요청 페이지 이동"
      />
    </Surface>
  );
}
