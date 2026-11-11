// 가입 신청 목록과 관리자 심사 처리
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ProTable, type ProColumns } from '@ant-design/pro-components';
import { Alert, Tag } from 'antd';
import { Button, Dialog, Form, Input, PageNavigation, Select, Toolbar } from '../../components/ui';
import { DefaultService, type RegistrationApplication } from '../../generated';
import { getProjects } from '../../api';
import { Failure, Loading, RefreshFailure } from '../../components/QueryState';
import { formatDateTime } from '../../utils/format';
import { registrationError } from '../../utils/registration';

const labels: Record<string, string> = { PENDING: '승인 대기', APPROVED: '승인', REJECTED: '반려' };
export const registrationQuery = (page = 0, status = 'PENDING', q = '') => ({
  queryKey: ['registrations', page, status, q],
  queryFn: () => DefaultService.listRegistrations({ page, size: 50, status, q }),
});

export default function RegistrationRequestsTab() {
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('PENDING');
  const applications = useQuery(registrationQuery(page, status, q));
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => DefaultService.listRoles() });
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects });
  const [selected, setSelected] = useState<RegistrationApplication>();
  const [role, setRole] = useState<string>();
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [notice, setNotice] = useState<string>();
  const client = useQueryClient();
  const review = useMutation({
    mutationFn: ({ id, reject }: { id: number; reject: boolean }) =>
      reject
        ? DefaultService.rejectRegistration({ id, requestBody: { reason: reason.trim() } })
        : DefaultService.approveRegistration({ id, requestBody: { role: role!, projectIds } }),
    onSuccess: async (_, value) => {
      setSelected(undefined);
      setRejecting(false);
      setNotice(
        value.reject
          ? '가입 신청을 반려했습니다.'
          : '가입 신청을 승인했습니다. 계정과 담당 프로젝트가 적용되었습니다.',
      );
      await Promise.all(
        ['registrations', 'users', 'roles', 'role-users', 'audit'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  function open(item: RegistrationApplication) {
    setSelected(item);
    setRole(
      (roles.data ?? []).find(
        (entry) => entry.enabled && entry.baseRole !== 'ADMIN' && entry.roleId === 'OPERATOR',
      )?.roleId,
    );
    setProjectIds([]);
    setReason('');
    setRejecting(false);
    setNotice(undefined);
    review.reset();
  }
  const columns: ProColumns<RegistrationApplication>[] = [
    { title: '이름', dataIndex: 'name' },
    { title: '아이디', dataIndex: 'username' },
    { title: '이메일', dataIndex: 'email' },
    {
      title: '신청일',
      dataIndex: 'createdAt',
      render: (_, item) => <time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>,
    },
    {
      title: '상태',
      dataIndex: 'status',
      render: (_, item) => (
        <Tag
          color={
            item.status === 'PENDING' ? 'purple' : item.status === 'APPROVED' ? 'green' : 'red'
          }
        >
          {labels[item.status]}
        </Tag>
      ),
    },
    {
      title: '관리',
      valueType: 'option',
      render: (_, item) => (
        <Button onClick={() => open(item)}>{item.status === 'PENDING' ? '검토' : '상세'}</Button>
      ),
    },
  ];
  return (
    <div className="registration-requests">
      {notice && <Alert role="status" title={notice} type="success" showIcon closable />}
      <Toolbar className="monitor-settings-toolbar registration-toolbar">
        <Form.Item label="신청자 검색" layout="vertical">
          <Input
            aria-label="신청자 검색"
            placeholder="이름·아이디·이메일"
            maxLength={254}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onPressEnter={() => {
              setQ(search);
              setPage(0);
            }}
          />
        </Form.Item>
        <Form.Item label="상태" layout="vertical">
          <Select
            aria-label="가입 신청 상태"
            value={status}
            onChange={(next) => {
              setStatus(next);
              setPage(0);
            }}
            options={[
              { value: '', label: '전체 상태' },
              ...Object.entries(labels).map(([value, label]) => ({ value, label })),
            ]}
          />
        </Form.Item>
        <Button
          onClick={() => {
            setQ(search);
            setPage(0);
            void applications.refetch();
          }}
        >
          검색
        </Button>
      </Toolbar>
      <p className="monitor-settings-count">
        가입 신청 {applications.data?.total ?? 0}건 · 승인 대기{' '}
        {applications.data?.pendingCount ?? 0}건
      </p>
      <RefreshFailure
        visible={applications.isError && Boolean(applications.data)}
        updatedAt={applications.dataUpdatedAt}
        retry={() => void applications.refetch()}
      />
      {applications.isPending ? (
        <Loading />
      ) : applications.isError && !applications.data ? (
        <Failure />
      ) : (
        <>
          <ProTable<RegistrationApplication>
            className="settings-list-table registration-list-table"
            aria-label="가입 신청 목록"
            rowKey="id"
            dataSource={applications.data?.items ?? []}
            columns={columns.map((column, index) => ({
              ...column,
              width: `${[150, 190, 280, 206, 120, 206][index] / 11.52}%`,
            }))}
            search={false}
            options={false}
            pagination={false}
            scroll={{ x: 1152 }}
            tableLayout="fixed"
            locale={{ emptyText: '가입 신청 내역이 없습니다.' }}
          />
          <PageNavigation
            page={page + 1}
            pageCount={Math.ceil((applications.data?.total ?? 0) / 50)}
            onChange={(next) => setPage(next - 1)}
            disabled={applications.isFetching || applications.isError}
            label="가입 신청 페이지 이동"
          />
          <p className="settings-list-note">페이지당 50건 표시</p>
        </>
      )}
      {selected && (
        <Dialog
          open
          width={rejecting ? 480 : 640}
          title={
            rejecting
              ? '가입 신청 반려'
              : selected.status === 'PENDING'
                ? '가입 신청 검토'
                : '가입 신청 상세'
          }
          busy={review.isPending}
          className="registration-review"
          onCancel={() => {
            setSelected(undefined);
            review.reset();
          }}
          footer={
            rejecting ? (
              <>
                <Button
                  disabled={review.isPending}
                  onClick={() => {
                    setRejecting(false);
                    review.reset();
                  }}
                >
                  취소
                </Button>
                <Button
                  danger
                  type="primary"
                  loading={review.isPending}
                  disabled={!reason.trim()}
                  onClick={() => review.mutate({ id: selected.id, reject: true })}
                >
                  반려
                </Button>
              </>
            ) : (
              <>
                <Button disabled={review.isPending} onClick={() => setSelected(undefined)}>
                  닫기
                </Button>
                {selected.status === 'PENDING' && (
                  <>
                    <Button
                      danger
                      type="primary"
                      disabled={review.isPending}
                      onClick={() => {
                        setRejecting(true);
                        review.reset();
                      }}
                    >
                      반려
                    </Button>
                    <Button
                      type="primary"
                      loading={review.isPending}
                      disabled={
                        !role ||
                        !projectIds.length ||
                        roles.isError ||
                        projects.isError ||
                        roles.isPending ||
                        projects.isPending
                      }
                      onClick={() => review.mutate({ id: selected.id, reject: false })}
                    >
                      승인
                    </Button>
                  </>
                )}
              </>
            )
          }
        >
          <div className="registration-applicant">
            <div>
              <strong>
                {selected.name} · {selected.username}
              </strong>
              <span>{selected.email}</span>
              <span>신청일 {formatDateTime(selected.createdAt)}</span>
            </div>
            <Tag color="purple">{labels[selected.status]}</Tag>
          </div>
          {review.isError && (
            <Alert type="error" role="alert" title={registrationError(review.error)} showIcon />
          )}
          {rejecting ? (
            <Form.Item label="반려 사유" layout="vertical" required>
              <Input.TextArea
                aria-label="반려 사유"
                autoFocus
                rows={4}
                maxLength={500}
                showCount
                value={reason}
                disabled={review.isPending}
                onChange={(event) => setReason(event.target.value)}
              />
              <p className="field-help">반려 사유는 신청자에게 표시됩니다.</p>
            </Form.Item>
          ) : selected.status === 'PENDING' ? (
            <>
              {(roles.isError || projects.isError) && (
                <Failure message="역할 또는 프로젝트를 불러오지 못했습니다. 창을 닫고 다시 시도해주세요." />
              )}
              <div className="registration-assignments">
                <Form.Item label="역할" layout="vertical" required>
                  <Select
                    aria-label="승인 역할"
                    value={role}
                    disabled={review.isPending || roles.isPending || roles.isError}
                    placeholder="역할 선택"
                    onChange={setRole}
                    options={(roles.data ?? [])
                      .filter((item) => item.enabled && item.baseRole !== 'ADMIN')
                      .map((item) => ({ value: item.roleId, label: item.name }))}
                  />
                </Form.Item>
                <Form.Item label="담당 프로젝트" layout="vertical" required>
                  <Select
                    aria-label="승인 담당 프로젝트"
                    mode="multiple"
                    value={projectIds}
                    disabled={review.isPending || projects.isPending || projects.isError}
                    placeholder="프로젝트 선택"
                    onChange={setProjectIds}
                    options={(projects.data?.items ?? [])
                      .filter((item) => item.enabled)
                      .map((item) => ({ value: item.project_id, label: item.display_name }))}
                  />
                </Form.Item>
                <p className="field-help">승인 시 선택한 역할과 프로젝트가 적용됩니다.</p>
              </div>
            </>
          ) : (
            <div className="registration-outcome">
              <p>
                처리자 {selected.reviewedBy} ·{' '}
                {selected.reviewedAt && formatDateTime(selected.reviewedAt)}
              </p>
              {selected.rejectionReason && (
                <>
                  <strong>반려 사유</strong>
                  <p>{selected.rejectionReason}</p>
                </>
              )}
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
