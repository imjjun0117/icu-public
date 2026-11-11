import { Button, Checkbox, Form, Select } from '../../components/ui';
// 역할별 메뉴 사용 권한 설정
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DefaultService, type PermissionWrite } from '../../generated';
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { Alert, Space } from 'antd';
import { Failure, Loading } from '../../components/QueryState';
import { roleLabels } from '../../components/PermissionContext';

const menuDescriptions: Record<string, string> = {
  settings_projects: '프로젝트 설정',
  settings_instances: 'Collector 설정',
  settings_thresholds: '담당 인스턴스 규칙',
  settings_certificates: '인증서 대상 설정',
};

export default function PermissionSettingsTab({
  selectedRole,
  baseRole,
}: {
  selectedRole?: string;
  baseRole?: string;
}) {
  const client = useQueryClient();
  const [fallbackRole, setRole] = useState<'ADMIN' | 'OPERATOR' | 'VIEWER'>('OPERATOR');
  const role = selectedRole ?? fallbackRole;
  const effectiveRole = baseRole ?? role;
  const [draft, setDraft] = useState<PermissionWrite[]>();
  const query = useQuery({
    queryKey: ['permissions'],
    queryFn: () => DefaultService.listPermissions(),
  });
  const rows = query.data?.filter((row) => row.role === role) ?? [];
  const values = draft ?? rows;
  const save = useMutation({
    mutationFn: () =>
      DefaultService.updatePermissions({
        role,
        requestBody: values,
      }),
    onSuccess: async () => {
      setDraft(undefined);
      await Promise.all(
        ['permissions', 'session', 'audit'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  function change(menuId: string, allowed: boolean) {
    save.reset();
    setDraft(
      values.map((value) =>
        value.menuId === menuId
          ? { ...value, canRead: allowed, canWrite: allowed && effectiveRole === 'OPERATOR' }
          : value,
      ),
    );
  }
  const columns: ProColumns<PermissionWrite>[] = [
    {
      title: '메뉴',
      dataIndex: 'menuId',
      render: (_, value) => rows.find((row) => row.menuId === value.menuId)?.label,
    },
    {
      title: '사용',
      render: (_, value) => (
        <Checkbox
          aria-label={`${value.menuId} 메뉴 사용`}
          checked={value.canRead}
          disabled={role === 'ADMIN' || save.isPending}
          onChange={(event) => change(value.menuId, event.target.checked)}
        />
      ),
    },
    {
      title: '설명',
      render: (_, value) => menuDescriptions[value.menuId] ?? '메뉴 기능 사용',
    },
  ];
  return (
    <div className="role-permissions">
      {!selectedRole && (
        <Space wrap>
          <Form.Item label="역할" htmlFor="permission-role">
            <Select
              id="permission-role"
              aria-label="역할"
              value={role}
              disabled={save.isPending}
              onChange={(value) => {
                setRole(value as typeof fallbackRole);
                setDraft(undefined);
                save.reset();
              }}
              options={Object.entries(roleLabels).map(([value, label]) => ({ value, label }))}
            />
          </Form.Item>
        </Space>
      )}
      {effectiveRole === 'VIEWER' && (
        <Alert type="info" title="조회자 역할은 선택한 메뉴를 조회만 할 수 있습니다." />
      )}
      {save.isError && <Alert type="error" title="권한을 저장하지 못했습니다." />}
      {save.isSuccess && (
        <Alert type="success" title="권한을 저장했습니다. 기존 로그인에도 적용됩니다." />
      )}
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <Failure />
      ) : (
        <ProTable<PermissionWrite>
          aria-label="역할별 메뉴 권한"
          rowKey="menuId"
          dataSource={values.filter((value) => value.menuId !== 'settings')}
          columns={columns.map(
            (column, index): ProColumns<PermissionWrite> => ({
              ...column,
              width: `${[304, 120, 287][index] / 7.11}%`,
              align: index === 1 ? 'center' : 'left',
            }),
          )}
          search={false}
          options={false}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
      )}
      <div className="role-permission-actions">
        <Button
          type="primary"
          disabled={!draft || role === 'ADMIN'}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          저장
        </Button>
      </div>
    </div>
  );
}
