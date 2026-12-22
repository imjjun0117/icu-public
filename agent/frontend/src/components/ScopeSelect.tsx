import { Fragment, useRef, useState } from 'react';
import { CheckOutlined, DownOutlined, SearchOutlined } from '@ant-design/icons';
import type { RefSelectProps } from 'antd/es/select';
import { Input, Select, type SelectProps } from './ui';

type ScopeOption = {
  value: string;
  label: string;
  detail?: string;
  searchText?: string;
  disabled?: boolean;
};

export default function ScopeSelect({
  searchLabel,
  options,
  ...props
}: SelectProps<string, ScopeOption> & { searchLabel?: string }) {
  const [query, setQuery] = useState('');
  const trigger = useRef<RefSelectProps>(null);
  const search = {
    optionFilterProp: ['label', 'value', 'detail', 'searchText'],
  };
  if (!searchLabel) return <Select {...props} options={options} showSearch={search} />;

  return (
    <Select<string, ScopeOption>
      {...props}
      ref={trigger}
      options={options?.filter((option) => !option.disabled)}
      popupMatchSelectWidth={254}
      suffixIcon={<DownOutlined />}
      menuItemSelectedIcon={<CheckOutlined aria-hidden />}
      showSearch={{ ...search, searchValue: query, onSearch: setQuery }}
      onOpenChange={(open) => {
        if (!open) setQuery('');
      }}
      popupRender={(menu) => (
        <>
          <Input
            className="scope-search"
            variant="borderless"
            aria-label={searchLabel}
            placeholder={searchLabel}
            prefix={<SearchOutlined aria-hidden />}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.nativeEvent.isComposing ||
                !['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)
              )
                return;
              // 목록 이동과 선택은 원래 콤보박스의 키보드 동작을 따른다.
              event.preventDefault();
              trigger.current?.focus({ preventScroll: true });
              trigger.current?.nativeElement
                .querySelector('input')
                ?.dispatchEvent(new KeyboardEvent('keydown', event.nativeEvent));
            }}
          />
          {/* 검색창으로 포커스가 이동해도 이전 목록이 남지 않게 한다. */}
          <Fragment key={query}>{menu}</Fragment>
        </>
      )}
      optionRender={({ data }) => (
        <>
          {data.label}
          {data.detail && <small>{data.detail}</small>}
        </>
      )}
    />
  );
}
