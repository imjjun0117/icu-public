// 데이터 조회와 경로 해석 없이 제목·설명·화면 동작만 배치
import type { HTMLAttributes, ReactNode } from 'react';
import './patterns.css';

export type PageTitleProps = Omit<HTMLAttributes<HTMLElement>, 'title'> & {
  as?: 'header' | 'div';
  title: ReactNode;
  breadcrumb?: ReactNode;
  description?: ReactNode;
  descriptionClassName?: string;
};

export default function PageTitle({
  as: Tag = 'header',
  title,
  breadcrumb,
  description,
  descriptionClassName,
  className = '',
  children,
  ...props
}: PageTitleProps) {
  return (
    <Tag {...props} className={`ui-page-title ${className}`}>
      {breadcrumb && <nav aria-label="현재 위치">{breadcrumb}</nav>}
      <h1>{title}</h1>
      {description && <p className={descriptionClassName}>{description}</p>}
      {children}
    </Tag>
  );
}
