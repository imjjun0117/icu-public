import { Alert } from 'antd';
import { Link } from 'react-router-dom';
import { PanelLoading, Surface, UsageMeter } from '../../components/ui';
import { Empty, Failure, Stale } from '../../components/QueryState';
import type { useDashboardResources } from '../../hooks/useDashboardResources';
import { formatCount, formatPercent } from '../../utils/format';
import { safeRatio } from './presentation';

export default function DashboardPools({
  pools,
  canRead,
  detailUrl,
}: {
  pools: ReturnType<typeof useDashboardResources>['pools'];
  canRead: boolean;
  detailUrl: string;
}) {
  return (
    <Surface
      title={
        canRead ? (
          <>
            <Link to={detailUrl} title="풀 상세">
              DB 연결 풀
            </Link>
            <Stale visible={pools.data && (pools.data.stale || pools.isError)}>
              마지막 정상 데이터
            </Stale>
          </>
        ) : (
          'DB 연결 풀'
        )
      }
      className="dashboard-pool-card"
      role="region"
      aria-label="DB 연결 풀"
    >
      {!canRead ? (
        <Alert type="info" showIcon title="DB 연결 풀 조회 권한이 없습니다." />
      ) : pools.isPending ? (
        <PanelLoading label="DB 연결 풀" />
      ) : !pools.data ? (
        <Failure message="DB 연결 풀을 불러오지 못했습니다." />
      ) : !pools.data.items.length ? (
        <Empty>DB Pool 수집이 지원되지 않거나 수집된 풀이 없습니다.</Empty>
      ) : (
        <div className="dashboard-pool-grid">
          {pools.data.items.map((pool) => {
            const ratio = safeRatio(pool.active, pool.max_size);
            return (
              <section
                className="dashboard-pool"
                key={pool.pool_id}
                aria-label={pool.name.endsWith('연결 풀') ? pool.name : `${pool.name} 연결 풀`}
              >
                <header className="dashboard-pool-heading">
                  {(pools.data.items.length > 1 || ratio == null) && (
                    <b title={pool.name}>{pool.name}</b>
                  )}
                  {ratio != null && (
                    <span className="dashboard-pool-ratio" title={pool.name}>
                      사용률 <strong>{formatPercent(ratio)}</strong>
                    </span>
                  )}
                </header>
                <dl className="dashboard-pool-metrics">
                  <div>
                    <dt>사용 중 / 최대</dt>
                    <dd className="dashboard-pool-active">
                      {pool.active == null ? '미수집' : formatCount(pool.active)}
                      <span>/ {pool.max_size == null ? '미수집' : formatCount(pool.max_size)}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>유휴</dt>
                    <dd data-missing={pool.idle == null}>
                      {pool.idle == null ? '미수집' : formatCount(pool.idle)}
                    </dd>
                  </div>
                  <div>
                    <dt>대기</dt>
                    <dd data-missing={pool.waiters == null}>
                      {pool.waiters == null ? '미수집' : formatCount(pool.waiters)}
                    </dd>
                  </div>
                </dl>
                <UsageMeter
                  value={ratio == null ? null : ratio * 100}
                  label={`${pool.name} DB 연결 사용률`}
                />
              </section>
            );
          })}
        </div>
      )}
    </Surface>
  );
}
