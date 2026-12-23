import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Dialog, Input } from '../../../components/ui';
import { DefaultService } from '../../../generated';

export function ApiOrigins({
  projectId,
  instanceId,
  readOnly,
}: {
  projectId: string;
  instanceId: string;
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
  const save = useMutation({
    mutationFn: () =>
      DefaultService.saveApiOrigins({
        ...scope,
        requestBody: Array.from(
          new Set(
            (value ?? '')
              .split('\n')
              .map((v) => v.trim().replace(/\/$/, ''))
              .filter(Boolean),
          ),
        ),
      }),
    onSuccess: (items) => {
      client.setQueryData(queryKey, items);
      close();
    },
  });
  return (
    <>
      <Button size="small" onClick={() => setOpen(true)}>
        허용 주소
      </Button>
      <Dialog
        compact
        open={open}
        title={'API 요청 허용 주소 · ' + instanceId}
        busy={save.isPending}
        onCancel={close}
        cancelText="닫기"
        okText="저장"
        okButtonProps={{ disabled: readOnly || !origins.data || value === undefined }}
        onOk={() => save.mutate()}
      >
        <p>
          Collector가 요청할 수 있는 서버를 한 줄에 하나씩 입력하세요. 경로는 제외하고 포트가 있으면
          함께 적습니다.
        </p>
        <Input.TextArea
          rows={5}
          aria-label="허용 주소"
          placeholder="https://api.example.com"
          value={value ?? origins.data?.join('\n') ?? ''}
          disabled={readOnly || !origins.data}
          onChange={(e) => setValue(e.target.value)}
        />
        {origins.isError && <p role="alert">허용 주소를 불러오지 못했습니다.</p>}
        {save.isError && <p role="alert">저장하지 못했습니다. 주소 형식을 확인하세요.</p>}
      </Dialog>
    </>
  );
}
