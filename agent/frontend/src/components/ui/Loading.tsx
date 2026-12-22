import IcuLogo from '../IcuLogo';
import './loading.css';

export function PageLoading({ label = '화면' }: { label?: string }) {
  return (
    <div className="monitor-page-loading" data-density="compact" role="status">
      <IcuLogo alt="" />
      <span className="visually-hidden">{label} 불러오는 중</span>
    </div>
  );
}

export function PanelLoading({ label }: { label: string }) {
  return (
    <div className="monitor-panel-loading" data-density="compact" role="status">
      <span className="visually-hidden">{label} 불러오는 중</span>
    </div>
  );
}
