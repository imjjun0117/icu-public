// 10개 번호와 이전·다음 묶음 이동을 제공하는 공통 목록 페이징
import {
  DoubleLeftOutlined,
  DoubleRightOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { TextButton } from './Button';
import './pagination.css';

export type PageNavigationProps = {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
  disabled?: boolean;
  label?: string;
};

export default function PageNavigation({
  page,
  pageCount,
  onChange,
  disabled = false,
  label = '페이지 이동',
}: PageNavigationProps) {
  const count = Math.max(1, pageCount);
  const current = Math.max(1, Math.min(page, count));
  const first = Math.floor((current - 1) / 10) * 10 + 1;
  const last = Math.min(first + 9, count);
  return (
    <nav className="ui-pagination" aria-label={label}>
      <div className="ui-pagination__track">
        <TextButton
          aria-label="이전 10페이지"
          disabled={disabled || first === 1}
          onClick={() => onChange(Math.max(1, first - 10))}
        >
          <DoubleLeftOutlined />
        </TextButton>
        <TextButton
          aria-label="이전 페이지"
          disabled={disabled || current === 1}
          onClick={() => onChange(current - 1)}
        >
          <LeftOutlined />
        </TextButton>
        {Array.from({ length: last - first + 1 }, (_, index) => first + index).map((number) => (
          <TextButton
            key={number}
            aria-label={`${number} 페이지`}
            aria-current={current === number ? 'page' : undefined}
            disabled={disabled}
            onClick={() => onChange(number)}
          >
            {number}
          </TextButton>
        ))}
        <TextButton
          aria-label="다음 페이지"
          disabled={disabled || current === count}
          onClick={() => onChange(current + 1)}
        >
          <RightOutlined />
        </TextButton>
        <TextButton
          aria-label="다음 10페이지"
          disabled={disabled || last === count}
          onClick={() => onChange(first + 10)}
        >
          <DoubleRightOutlined />
        </TextButton>
      </div>
    </nav>
  );
}
