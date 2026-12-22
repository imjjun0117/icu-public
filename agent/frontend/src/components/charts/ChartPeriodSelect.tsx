import { ClockCircleOutlined, CheckOutlined } from '@ant-design/icons';
import { Select } from '../ui';
import { chartPeriods, chartRefreshMs, type ChartPeriod } from '../../utils/chartPeriod';

const options = Object.entries(chartPeriods).map(([value, label]) => ({ value, label }));

export default function ChartPeriodSelect({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: ChartPeriod;
  onChange: (period: ChartPeriod) => void;
}) {
  return (
    <div className="dashboard-period">
      <Select
        prefix={<ClockCircleOutlined aria-hidden />}
        variant="borderless"
        popupMatchSelectWidth={132}
        menuItemSelectedIcon={<CheckOutlined aria-hidden />}
        id={id}
        aria-label={label}
        aria-describedby={id + '-help'}
        value={value}
        onChange={onChange}
        options={options}
      />
      <span id={id + '-help'} className="visually-hidden">
        서버 자원 조회 기간, {chartRefreshMs(value) / 1000}초마다 갱신
      </span>
    </div>
  );
}
