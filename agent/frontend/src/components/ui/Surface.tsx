// 제목·동작·본문을 동일한 기준선으로 배치하는 공통 표면
import type { HTMLAttributes, ReactNode } from 'react';
import '../../styles/ui.css';
import './compact.css';

type SurfaceProps = Omit<HTMLAttributes<HTMLElement>, 'title'> & {
  title?: ReactNode;
  action?: ReactNode;
  bodyClassName?: string;
};

export default function Surface({
  title,
  action,
  className = '',
  bodyClassName = '',
  children,
  ...attributes
}: SurfaceProps) {
  return (
    <section className={`ui-surface ${className}`} {...attributes}>
      {(title || action) && (
        <header className="ui-surface__header">
          {title && <h2 className="ui-surface__title">{title}</h2>}
          {action && <div className="ui-surface__action">{action}</div>}
        </header>
      )}
      <div className={`ui-surface__body ${bodyClassName}`}>{children}</div>
    </section>
  );
}
