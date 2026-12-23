import { useState } from 'react';
import { SafetyOutlined } from '@ant-design/icons';
import { Alert, Flex } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Dialog, Input } from '../../../components/ui';
import { DefaultService } from '../../../generated';

export function ApiOrigins({
  projectId,
  instanceId,
  instanceName,
  readOnly,
}: {
  projectId: string;
  instanceId: string;
  instanceName: string;
  readOnly: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<string>();
  const scope = { projectId, instanceId };
  const client = useQueryClient();
  const queryKey = ['api-origins', projectId, instanceId];
  const origins = useQuery({
    queryKey,
    queryFn: () => DefaultService.getApiOrigins(scope),
    enabled: open,
  });
  function close() {
    setOpen(false);
    setValue(undefined);
    save.reset();
  }
  const text = value ?? origins.data?.join('\n') ?? '';
  const addresses = Array.from(
    new Set(
      text
        .split('\n')
        .map((line) => line.trim().replace(/\/$/, ''))
        .filter(Boolean),
    ),
  );
  const canSave =
    !readOnly &&
    value !== undefined &&
    !!origins.data &&
    !origins.isError &&
    addresses.length <= 100 &&
    addresses.join('\n') !== origins.data.join('\n');
  const save = useMutation({
    mutationFn: () =>
      DefaultService.saveApiOrigins({
        ...scope,
        requestBody: addresses,
      }),
    onSuccess: (items) => {
      client.setQueryData(queryKey, items);
      close();
    },
  });
  return (
    <>
      <Button icon={<SafetyOutlined aria-hidden />} onClick={() => setOpen(true)}>
        허용 주소
      </Button>
      <Dialog
        compact
        open={open}
        title="API 요청 허용 주소"
        width={580}
        footer={null}
        busy={save.isPending}
        onCancel={close}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (canSave && !save.isPending) save.mutate();
          }}
        >
          <div className="settings-scroll api-origin-list">
            <Flex align="center" justify="space-between" gap="small" className="settings-context">
              <strong>{instanceName}</strong>
              {origins.data && <span>{addresses.length} / 100</span>}
            </Flex>
            <Input.TextArea
              autoSize={{ minRows: 5, maxRows: 10 }}
              aria-label="허용 주소"
              placeholder={
                origins.isPending
                  ? '불러오는 중…'
                  : 'https://api.example.com\nhttps://api.example.com:8443'
              }
              value={text}
              spellCheck={false}
              readOnly={readOnly}
              disabled={!origins.data || save.isPending}
              onChange={(e) => setValue(e.target.value)}
            />
            <p className="service-note">
              주소를 한 줄에 하나씩 입력하세요. 경로는 빼고 포트가 있으면 함께 적으세요.
            </p>
            {origins.isError && <Alert type="error" title="허용 주소를 불러오지 못했습니다." />}
            {addresses.length > 100 && (
              <Alert type="error" title="주소는 최대 100개까지 등록할 수 있습니다." />
            )}
            {save.isError && (
              <Alert type="error" title="저장하지 못했습니다. 주소 형식을 확인하세요." />
            )}
          </div>
          <Flex className="settings-footer" justify="end" gap="small">
            <Button disabled={save.isPending} onClick={close}>
              {readOnly ? '닫기' : '취소'}
            </Button>
            {!readOnly && (
              <Button
                intent="primary"
                htmlType="submit"
                loading={save.isPending}
                disabled={!canSave}
              >
                저장
              </Button>
            )}
          </Flex>
        </form>
      </Dialog>
    </>
  );
}
