import { useState } from 'react';
import { DeleteOutlined, SafetyOutlined, UndoOutlined } from '@ant-design/icons';
import { Alert, Flex, message } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Dialog, Input } from '../../../components/ui';
import { DefaultService } from '../../../generated';

export function ApiOrigins({
  projectId,
  projectName,
  instanceId,
  instanceName,
  readOnly,
}: {
  projectId: string;
  projectName: string;
  instanceId: string;
  instanceName: string;
  readOnly: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [removed, setRemoved] = useState<string[]>([]);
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
    setValue('');
    setRemoved([]);
    save.reset();
  }
  const saved = origins.data ?? [];
  const unique = new Set(saved.filter((address) => !removed.includes(address)));
  const duplicateLines: number[] = [];
  const invalidLines: number[] = [];
  value.split('\n').forEach((line, index) => {
    const address = line.trim().replace(/\/$/, '');
    if (!address) return;
    if (
      !/^https?:\/\/[^\s/?#@\\]+$/.test(address) ||
      address.length > 320 ||
      !URL.canParse(address)
    ) {
      invalidLines.push(index + 1);
      return;
    }
    if (unique.has(address)) duplicateLines.push(index + 1);
    else unique.add(address);
  });
  const addresses = [...unique];
  const changed = addresses.join('\n') !== origins.data?.join('\n');
  const canSave =
    !readOnly &&
    !invalidLines.length &&
    !!origins.data &&
    !origins.isError &&
    addresses.length <= 100 &&
    changed;
  const save = useMutation({
    mutationFn: () =>
      DefaultService.saveApiOrigins({
        ...scope,
        requestBody: addresses,
      }),
    onSuccess: (items) => {
      client.setQueryData(queryKey, items);
      void client.invalidateQueries({ queryKey: ['audit'] });
      message.success(instanceName + '의 허용 주소를 저장했습니다.');
      close();
    },
  });
  return (
    <>
      <Button
        size="small"
        aria-label={instanceName + ' 허용 주소'}
        icon={<SafetyOutlined aria-hidden />}
        onClick={() => setOpen(true)}
      >
        허용 주소
      </Button>
      <Dialog
        compact
        open={open}
        title="API 요청 허용 주소"
        width={560}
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
              <div>
                {projectName} / <strong>{instanceName}</strong>
              </div>
              <span>{instanceId}</span>
            </Flex>
            {!readOnly && (
              <>
                <label className="origin-entry">
                  추가할 주소
                  <Input.TextArea
                    autoSize={{ minRows: 2, maxRows: 5 }}
                    placeholder="https://api.example.com"
                    value={value}
                    spellCheck={false}
                    disabled={!origins.data || save.isPending || origins.isError}
                    onChange={(e) => setValue(e.target.value)}
                  />
                </label>
                <p className="service-note">
                  경로를 제외한 서버 주소를 한 줄에 하나씩 입력하세요. 포트가 있으면 함께 적으세요.
                </p>
              </>
            )}
            {invalidLines.length > 0 && (
              <Alert
                type="error"
                showIcon
                title={
                  invalidLines.join(', ') +
                  '행의 주소를 확인하세요. 예시 https://api.example.com:8443'
                }
              />
            )}
            {duplicateLines.length > 0 && (
              <Alert
                type="warning"
                showIcon
                title={`${duplicateLines.join(', ')}행에 중복된 주소가 있습니다.`}
                description={
                  changed
                    ? '중복된 주소는 한 번만 저장합니다.'
                    : '중복을 제외하면 저장할 변경 사항이 없습니다.'
                }
              />
            )}
            {origins.isError && <Alert type="error" title="허용 주소를 불러오지 못했습니다." />}
            {origins.isPending && <p>불러오는 중…</p>}
            {origins.data && (
              <>
                <Flex justify="space-between" align="center" className="origin-heading">
                  <strong>등록된 주소</strong>
                  <span>{saved.length} / 100</span>
                </Flex>
                {saved.length === 0 ? (
                  <p className="service-note">등록된 주소가 없습니다.</p>
                ) : (
                  <ul className="origin-servers">
                    {saved.map((address) => {
                      const deleted = removed.includes(address);
                      return (
                        <li key={address}>
                          {deleted ? <del>{address}</del> : <span>{address}</span>}
                          {!readOnly && (
                            <Button
                              intent="text"
                              size="small"
                              aria-label={address + (deleted ? ' 삭제 취소' : ' 삭제')}
                              disabled={save.isPending}
                              icon={deleted ? <UndoOutlined /> : <DeleteOutlined />}
                              onClick={() =>
                                setRemoved(
                                  deleted
                                    ? removed.filter((item) => item !== address)
                                    : [...removed, address],
                                )
                              }
                            />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
            {removed.length > 0 && (
              <Alert
                type="warning"
                showIcon
                title="주소를 삭제하면 해당 서버의 API 점검이 차단됩니다."
              />
            )}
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
