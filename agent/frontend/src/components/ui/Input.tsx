// 일반 입력의 ref와 Password·TextArea·Search 공개 API 유지
import { forwardRef } from 'react';
import { Input as AntInput, type InputProps, type InputRef } from 'antd';

const TextInput = forwardRef<InputRef, InputProps>(function Input(props, ref) {
  return <AntInput {...props} ref={ref} data-ui="input" />;
});

export const Input = Object.assign(TextInput, {
  Password: AntInput.Password,
  TextArea: AntInput.TextArea,
  Search: AntInput.Search,
  Group: AntInput.Group,
  OTP: AntInput.OTP,
});

export type { InputProps, InputRef };
