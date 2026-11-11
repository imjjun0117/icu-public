// 검색·다중 선택·ref를 보존하고 기본 팝업 너비를 입력과 일치
import { forwardRef } from 'react';
import { Select as AntSelect, type SelectProps } from 'antd';
import type { RefSelectProps } from 'antd/es/select';

const SelectControl = forwardRef<RefSelectProps, SelectProps>(function Select(props, ref) {
  return <AntSelect popupMatchSelectWidth {...props} ref={ref} data-ui="select" />;
});

// 라이브러리의 값·옵션 제네릭 추론과 기존 정적 속성을 그대로 제공
export const Select = Object.assign(SelectControl, {
  Option: AntSelect.Option,
  OptGroup: AntSelect.OptGroup,
  SECRET_COMBOBOX_MODE_DO_NOT_USE: AntSelect.SECRET_COMBOBOX_MODE_DO_NOT_USE,
  _InternalPanelDoNotUseOrYouWillBeFired: AntSelect._InternalPanelDoNotUseOrYouWillBeFired,
}) as typeof AntSelect;

export type { SelectProps };
