// 자원·API 상세의 이름과 값을 같은 기준선에 배치
import type { ReactNode } from 'react';
import './facts.css';

export default function FactList({ items }: { items: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="ui-facts">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
