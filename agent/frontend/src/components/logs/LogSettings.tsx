// 로그 등록·설정의 기존 검증과 저장 동작 공유
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ProForm } from '@ant-design/pro-components';
import { Alert, Flex } from 'antd';
import { Dialog, Button, Form, Input, Select } from '../ui';
import { saveLog, type LogSource, type LogWrite } from '../../api';

export default function LogSettings({
  projectId,
  instanceId,
  instanceName,
  source,
  onClose,
  onSaved,
}: {
  projectId: string;
  instanceId: string;
  instanceName?: string;
  source?: LogSource;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [value, setValue] = useState<LogWrite>({
    name: source?.name ?? '',
    path: source?.path ?? '',
    encoding: (source?.encoding ?? 'UTF-8') as LogWrite['encoding'],
    enabled: source?.enabled ?? false,
    pollIntervalSeconds: source?.poll_interval_seconds ?? 10,
  });
  const mutation = useMutation({
    mutationFn: () => saveLog(projectId, instanceId, value, source?.log_id),
    onSuccess: onSaved,
  });
  const intervalValid =
    Number.isInteger(value.pollIntervalSeconds) &&
    value.pollIntervalSeconds >= 5 &&
    value.pollIntervalSeconds <= 1800;
  const valid = !!value.name.trim() && !!value.path.trim() && intervalValid;
  return (
    <Dialog
      busy={mutation.isPending}
      open
      title={source ? `로그 설정 · ${source.name}` : '로그 파일 등록'}
      className="live-log-settings"
      compact
      rootClassName="live-log-dialog"
      width={560}
      onCancel={onClose}
      footer={null}
    >
      <ProForm
        id="log-settings-form"
        className="live-log-form"
        layout="vertical"
        submitter={false}
        onFinish={async () => {
          if (valid && !mutation.isPending) {
            mutation.mutate();
          }
          return false;
        }}
      >
        <div className="settings-scroll">
          {instanceName && <p className="settings-context">{instanceName}</p>}
          <Form.Item required label="로그 이름" htmlFor="log-name">
            <Input
              id="log-name"
              placeholder="예: 애플리케이션 로그"
              value={value.name}
              maxLength={120}
              required
              onChange={(event) =>
                setValue((current) => ({ ...current, name: event.target.value }))
              }
            />
          </Form.Item>
          <Form.Item
            required
            label="파일 경로"
            htmlFor="log-path"
            extra={<span id="log-settings-help">허용된 폴더의 파일만 등록할 수 있습니다.</span>}
          >
            <Input
              id="log-path"
              aria-describedby="log-settings-help"
              value={value.path}
              maxLength={1000}
              required
              placeholder="예: /var/log/app/application.log"
              onChange={(event) =>
                setValue((current) => ({ ...current, path: event.target.value }))
              }
            />
          </Form.Item>
          <div className="live-log-options">
            <Form.Item label="파일 인코딩" htmlFor="log-encoding">
              <Select
                id="log-encoding"
                value={value.encoding}
                onChange={(encoding) =>
                  setValue((current) => ({
                    ...current,
                    encoding: encoding as LogWrite['encoding'],
                  }))
                }
                options={['UTF-8', 'MS949', 'EUC-KR'].map((encoding) => ({
                  value: encoding,
                  label: encoding,
                }))}
              />
            </Form.Item>
            <Form.Item label="로그 조회" htmlFor="log-enabled">
              <Select
                id="log-enabled"
                value={String(value.enabled)}
                onChange={(enabled) =>
                  setValue((current) => ({ ...current, enabled: enabled === 'true' }))
                }
                options={[
                  { value: 'true', label: '사용' },
                  { value: 'false', label: '미사용' },
                ]}
              />
            </Form.Item>
            <Form.Item
              label="조회 주기(초)"
              htmlFor="log-interval"
              extra={!intervalValid ? '5~1,800초 사이의 정수를 입력하세요.' : undefined}
            >
              <Input
                id="log-interval"
                placeholder="5~1,800초"
                type="number"
                min={5}
                max={1800}
                value={value.pollIntervalSeconds}
                onChange={(event) =>
                  setValue((current) => ({
                    ...current,
                    pollIntervalSeconds: Number(event.target.value),
                  }))
                }
              />
            </Form.Item>
          </div>
          {value.enabled && (
            <p className="field-help">
              장애가 발생하면 이 파일의 마지막 부분을 원문 그대로 최대 24시간 보관합니다.
            </p>
          )}
          {mutation.isError && <Alert type="error" title="로그 설정을 저장하지 못했습니다." />}
        </div>
        <Flex className="settings-footer" justify="end" gap="small" wrap>
          <Button disabled={mutation.isPending} onClick={onClose}>
            취소
          </Button>
          <Button type="primary" htmlType="submit" loading={mutation.isPending} disabled={!valid}>
            {source ? '저장' : '등록'}
          </Button>
        </Flex>
      </ProForm>
    </Dialog>
  );
}
