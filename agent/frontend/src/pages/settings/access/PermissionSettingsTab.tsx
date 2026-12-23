import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DefaultService, type ManagedRole, type MenuPermission } from '../../../generated';
import { Checkbox } from '../../../components/ui';
import { Failure, Loading } from '../../../components/QueryState';

const descriptions: Record<string, string> = {
  dashboard: '서버 자원, DB 연결 풀, XLog 요약',
  incidents: '장애 내역 및 처리 결과',
  projects: 'CPU, 메모리, JVM Heap, 디스크',
  api: 'API별 점검 결과와 요청·응답 내역',
  xlog: '요청별 응답시간, HTTP 상태 코드와 수집 설정',
  logs: '인스턴스별 실시간 로그',
  certificates: 'TLS 인증서 만료일과 점검 결과',
  notices: 'KISA 보안공지',
  settings_projects: '프로젝트 정보와 XLog 수집 설정',
  settings_instances: '수집 서버 연결 및 수집 주기',
  settings_apis: '인스턴스별 API 등록, 테스트 및 자동 점검 설정',
  settings_thresholds: '장애 등록 기준과 지속 시간',
  settings_certificates: '점검 호스트, 포트, 점검 주기',
  settings_smtp: '메일 발송 서버 설정',
};
function group(id: string) {
  if (id.startsWith('settings_')) return '설정';
  if (id === 'certificates' || id === 'notices') return '보안';
  return id.startsWith('nav_') ? '바로가기' : '모니터링';
}
const order = ['모니터링', '보안', '설정', '바로가기'];
export const menuTitle = (row: MenuPermission) => row.label.replace(/^설정 · /, '');

export function useRolePermissions(role?: ManagedRole) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['permissions'],
    queryFn: () => DefaultService.listPermissions(),
  });
  const [edits, setEdits] = useState<Record<string, boolean>>({});
  const rows = query.data?.filter((row) => row.role === role?.roleId) ?? [];
  const visible = rows
    .filter((row) => row.menuId !== 'settings')
    .sort((a, b) => order.indexOf(group(a.menuId)) - order.indexOf(group(b.menuId)));
  const allowed = (row: MenuPermission) => edits[row.menuId] ?? row.canRead;
  const changed = visible.filter((row) => allowed(row) !== row.canRead);
  const save = useMutation({
    mutationFn: () =>
      DefaultService.updatePermissions({
        role: role!.roleId,
        requestBody: rows.map((row) => ({
          menuId: row.menuId,
          canRead: allowed(row),
          canWrite: allowed(row) && role?.baseRole === 'OPERATOR',
        })),
      }),
    onSuccess: async () => {
      setEdits({});
      await Promise.all(
        ['permissions', 'session', 'audit'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  function change(row: MenuPermission, value: boolean) {
    save.reset();
    const next = { ...edits };
    if (row.canRead === value) delete next[row.menuId];
    else next[row.menuId] = value;
    setEdits(next);
  }
  function reset() {
    setEdits({});
    save.reset();
  }
  return { visible, allowed, changed, change, reset, save, query, clearEdits: () => setEdits({}) };
}

export default function PermissionSettingsTab({
  editor,
  limited,
  locked,
}: {
  editor: ReturnType<typeof useRolePermissions>;
  limited: boolean;
  locked: boolean;
}) {
  const { visible, allowed, change, query, changed } = editor;
  if (query.isPending) return <Loading />;
  if (query.isError) return <Failure />;
  const rows = visible.filter((row) => !limited || !allowed(row) || changed.includes(row));
  return (
    <div className="grant-scroll">
      <table aria-label="역할별 메뉴 권한">
        <thead>
          <tr>
            <th>구분</th>
            <th>메뉴</th>
            <th>대상</th>
            <th>허용</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const id = row.menuId;
            return (
              <tr key={id} data-changed={changed.includes(row)}>
                <td>{!i || group(id) !== group(rows[i - 1].menuId) ? group(id) : ''}</td>
                <td>
                  <label htmlFor={'grant-' + id}>{menuTitle(row)}</label>
                </td>
                <td>{descriptions[id] ?? row.label}</td>
                <td>
                  <Checkbox
                    id={'grant-' + id}
                    aria-label={id + ' 메뉴 사용'}
                    checked={allowed(row)}
                    disabled={locked}
                    onChange={(e) => change(row, e.target.checked)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && (
        <p className="role-empty">
          {visible.length ? '모든 메뉴가 허용되어 있습니다.' : '설정할 메뉴가 없습니다.'}
        </p>
      )}
    </div>
  );
}
