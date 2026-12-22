import { Form } from './ui';
import ScopeSelect from './ScopeSelect';
// 선택 프로젝트 내에서 인스턴스명·ID·호스트 검색
import { useEffect } from 'react';
import type { Instance } from '../generated';

export default function InstanceScope({
  items,
  error,
  instance,
  onChange,
}: {
  items?: Instance[];
  error: boolean;
  instance: string;
  onChange: (value: string) => void;
}) {
  const id = 'instance-scope-select';
  useEffect(() => {
    if (!items || items.some((item) => item.instance_id === instance)) return;
    const first = items[0]?.instance_id ?? '';
    if (first !== instance) onChange(first);
  }, [items, instance]);
  return (
    <Form.Item
      className="instance-scope"
      layout="vertical"
      label="인스턴스"
      htmlFor={id}
      style={{ marginBottom: 0 }}
    >
      <ScopeSelect
        id={id}
        aria-label="인스턴스 선택"
        searchLabel="인스턴스명·호스트 검색"
        value={instance || undefined}
        placeholder={error ? '인스턴스를 불러오지 못했습니다' : '인스턴스 선택'}
        disabled={!items?.length}
        onChange={onChange}
        options={items?.map((item) => ({
          value: item.instance_id,
          label: item.display_name,
          detail: item.host_name || item.instance_id,
          searchText: `${item.environment ?? ''} ${item.host_name ?? ''}`,
        }))}
      />
    </Form.Item>
  );
}
