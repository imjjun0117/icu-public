// 모바일에서 요약을 유지한 채 상세 콘텐츠만 접기·펼치기
import { useId, useState, type ReactNode } from 'react';
import { DownOutlined } from '@ant-design/icons';
import { Grid } from 'antd';

export default function Disclosure({
  title,
  value,
  action,
  children,
}: {
  title: string;
  value: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const desktop = Grid.useBreakpoint().md;
  const id = useId();

  return (
    <div className="ui-disclosure" data-expanded={expanded}>
      <button
        type="button"
        className="ui-disclosure__toggle ui-glass-card"
        aria-expanded={Boolean(desktop || expanded)}
        aria-controls={id}
        onClick={() => setExpanded(!expanded)}
      >
        <span>{title}</span>
        <strong>{value}</strong>
        <DownOutlined aria-hidden="true" />
      </button>
      <div id={id} className="ui-disclosure__body">
        {action && !desktop && expanded && <div className="ui-disclosure__action">{action}</div>}
        {children}
      </div>
    </div>
  );
}
