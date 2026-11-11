// 실측 목록에서 계산한 네 요약값 표시
import { Card, theme } from 'antd';
import type { ReactNode } from 'react';

export type SummaryItem = {
  label: string;
  value: ReactNode;
  note: ReactNode;
  tone?: 'success' | 'error' | 'brand';
};
export default function SummaryCards({ items, label }: { items: SummaryItem[]; label: string }) {
  const { token } = theme.useToken();
  return (
    <section className="monitor-summary-cards" aria-label={label}>
      {items.map((item) => (
        <Card size="small" key={item.label}>
          <span className="monitor-summary-label">{item.label}</span>
          <strong
            style={{
              color:
                item.tone === 'success'
                  ? token.colorSuccess
                  : item.tone === 'error'
                    ? token.colorError
                    : item.tone === 'brand'
                      ? token.colorPrimary
                      : token.colorText,
            }}
          >
            {item.value}
          </strong>
          <span className="monitor-summary-note">{item.note}</span>
        </Card>
      ))}
    </section>
  );
}
