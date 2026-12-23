import {
  ApiOutlined,
  CodeOutlined,
  FileTextOutlined,
  FolderOutlined,
  GlobalOutlined,
} from '@ant-design/icons';
import './CheckLabel.css';

export const checkTypes = [
  { value: 'HTTP', label: 'HTTP API', icon: <GlobalOutlined aria-hidden /> },
  { value: 'TCP', label: 'TCP 연결', icon: <ApiOutlined aria-hidden /> },
  { value: 'FILE', label: '파일 · 로그', icon: <FileTextOutlined aria-hidden /> },
  { value: 'DIRECTORY', label: '폴더', icon: <FolderOutlined aria-hidden /> },
  { value: 'SDK', label: '프로젝트 전용', icon: <CodeOutlined aria-hidden /> },
];

export function CheckTypeIcon({ method }: { method?: string | null }) {
  const type =
    checkTypes.find((entry) => entry.value === method) ??
    (method ? checkTypes[0] : { label: '기존 점검', icon: <CodeOutlined aria-hidden /> });
  return (
    <span className="check-type-icon" role="img" aria-label={type.label} title={type.label}>
      {type.icon}
    </span>
  );
}

export function CheckLabel({ name, method }: { name: string; method?: string | null }) {
  return (
    <span className="check-label" title={name}>
      {name}
      {method && ['GET', 'POST', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(method) && (
        <b data-verb={method}>{method}</b>
      )}
    </span>
  );
}
