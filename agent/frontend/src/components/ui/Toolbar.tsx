// 목록 필터와 동작을 같은 기준선에서 조합하는 공통 영역
import type { HTMLAttributes } from 'react';
import './patterns.css';

export default function Toolbar({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={`ui-toolbar ${className}`} />;
}
