import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Modal } from 'antd';
import { getInstances, getProjects } from '../../api';
import { ApiError, DefaultService, type IpBlockWrite } from '../../generated';
import { Button, Form, Input, PageNavigation } from '../ui';
import '../checks/ApiSettingsDialog.css';
import './XlogIpBlocks.css';

export type IpBlockTarget = {
  projectId: string;
  instanceId: string;
  label?: string;
  ip?: string;
};

const pageSize = 10;

export default function XlogIpBlocks({
  target,
  onClose,
}: {
  target: IpBlockTarget;
  onClose: () => void;
}) {
  const { projectId, instanceId } = target;
  const projects = useQuery({ queryKey: ['projects'], queryFn: getProjects, enabled: false });
  const instances = useQuery({
    queryKey: ['instances', projectId],
    queryFn: () => getInstances(projectId),
    enabled: false,
  });
  const projectName =
    projects.data?.items.find((project) => project.project_id === projectId)?.display_name ||
    projectId;
  const instanceName =
    instances.data?.items.find((item) => item.instance_id === instanceId)?.display_name ||
    instanceId;
  const label = target.label || [projectName, instanceName].filter(Boolean).join(' / ');
  const [view, setView] = useState<'list' | 'register' | 'reason' | 'remove'>(
    target.ip ? 'register' : 'list',
  );
  const [fromRequest, setFromRequest] = useState(Boolean(target.ip));
  const [ip, setIp] = useState(target.ip ?? '');
  const [requester, setRequester] = useState('');
  const [reason, setReason] = useState('');
  const [reasonIp, setReasonIp] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const client = useQueryClient();
  const queryKey = ['xlog-ip-blocks', projectId, instanceId];
  const query = useQuery({
    queryKey,
    queryFn: () => DefaultService.getIpBlocks({ projectId, instanceId }),
    enabled: Boolean(projectId && instanceId),
    refetchInterval: 5000,
    retry: false,
  });
  const change = useMutation({
    mutationFn: (requestBody: IpBlockWrite) =>
      DefaultService.updateIpBlock({ projectId, instanceId, requestBody }),
    onSuccess: async (next, request) => {
      await client.cancelQueries({ queryKey });
      client.setQueryData(queryKey, next);
      if (request.blocked) {
        setSearch('');
        setPage(Math.max(1, Math.ceil(next.ips.length / pageSize)));
      }
      setView('list');
      await client.invalidateQueries({ queryKey });
    },
  });
  const state = query.data;
  const ready = Boolean(state?.available && !query.isError);
  const filtered =
    state?.ips.filter((address) => address.toLowerCase().includes(search.trim().toLowerCase())) ??
    [];
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const queryError = query.isError && (
    <Alert type="error" title="차단 목록을 확인하지 못했습니다." />
  );
  const feedback = change.isError && (
    <Alert
      type="error"
      title={
        change.error instanceof ApiError && change.error.status === 409
          ? '연결 상태와 차단 목록 한도(100개)를 확인해 주세요.'
          : change.error instanceof ApiError && change.error.status === 400
            ? 'IPv4 또는 IPv6 주소 한 개와 요청자, 사유를 확인해 주세요.'
            : '차단 목록을 저장하지 못했습니다.'
      }
    />
  );

  const [open, setOpen] = useState(true);
  const register = view === 'register';
  const remove = view === 'remove';
  const duplicate = state?.ips.some((address) => address.toLowerCase() === ip.trim().toLowerCase());
  const close = () => {
    if (change.isPending) return;
    if (view === 'list' || (register && fromRequest)) setOpen(false);
    else {
      change.reset();
      setView('list');
    }
  };
  const details = state?.details?.[reasonIp];
  const valid = register
    ? ready && !duplicate && !!ip.trim() && !!requester.trim() && !!reason.trim()
    : remove && !query.isError && state?.ips.includes(reasonIp);
  return (
    <Modal
      open={open}
      afterClose={onClose}
      transitionName="xl-dialog"
      maskTransitionName="xl-dialog"
      centered
      data-density="compact"
      rootClassName="api-settings-dialog xl-block-dialog"
      title={
        {
          list: 'IP 차단 관리',
          register: '차단 IP 등록',
          reason: '차단 사유',
          remove: 'IP 차단 해제',
        }[view]
      }
      width={view === 'list' ? 620 : 480}
      mask={{ closable: false }}
      keyboard={!change.isPending}
      closable={!change.isPending}
      onCancel={close}
      footer={null}
    >
      <div className="settings-scroll" key={view}>
        {view === 'list' ? (
          <>
            <div className="xl-block-scope">
              <strong>{label}</strong>
              {state && !query.isError && (
                <span role="status" data-applied={state.applied}>
                  {state.applied
                    ? '대상 WAS에 적용됨'
                    : state.available
                      ? '대상 WAS 적용 대기 중'
                      : 'Collector 연결 또는 차단 활성화 필요'}
                </span>
              )}
            </div>
            {instanceId && query.isPending && <p role="status">차단 목록을 불러오는 중입니다.</p>}
            {state && (
              <>
                <div className="xl-block-tools">
                  <strong>차단 목록 {filtered.length}건</strong>
                  <Input
                    aria-label="IP 검색"
                    placeholder="IP 검색"
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value);
                      setPage(1);
                    }}
                  />
                  <Button
                    intent="primary"
                    disabled={!ready || change.isPending}
                    onClick={() => {
                      change.reset();
                      setFromRequest(false);
                      setIp('');
                      setRequester('');
                      setReason('');
                      setView('register');
                    }}
                  >
                    차단 IP 등록
                  </Button>
                </div>
                {filtered.length ? (
                  <table className="xl-block-table" aria-label="차단 IP 목록">
                    <thead>
                      <tr>
                        <th>차단 IP</th>
                        <th>사유</th>
                        <th>요청자</th>
                        <th aria-label="관리" />
                      </tr>
                    </thead>
                    <tbody>
                      {filtered
                        .slice((currentPage - 1) * pageSize, currentPage * pageSize)
                        .map((address) => {
                          const detail = state.details?.[address];
                          return (
                            <tr key={address}>
                              <td>{address}</td>
                              <td>
                                <button
                                  aria-label={address + ' 차단 사유'}
                                  title={detail?.reason}
                                  onClick={() => {
                                    setReasonIp(address);
                                    setView('reason');
                                  }}
                                >
                                  {detail?.reason || '미기록'}
                                </button>
                              </td>
                              <td>{detail?.requester || '—'}</td>
                              <td>
                                <button
                                  aria-label={address + ' 차단 해제'}
                                  disabled={change.isPending || query.isError}
                                  onClick={() => {
                                    setReasonIp(address);
                                    setView('remove');
                                  }}
                                >
                                  해제
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                ) : (
                  <p className="xl-block-empty">
                    {search.trim() ? '검색 결과가 없습니다.' : '등록한 차단 IP가 없습니다.'}
                  </p>
                )}
                {pageCount > 1 && (
                  <PageNavigation
                    page={currentPage}
                    pageCount={pageCount}
                    onChange={setPage}
                    label="차단 IP 페이지 이동"
                  />
                )}
              </>
            )}
          </>
        ) : (
          <>
            <p className="settings-context">{label}</p>
            {register ? (
              <>
                {query.isPending && <p role="status">대상 WAS를 확인하는 중입니다.</p>}
                {state && !state.available && (
                  <Alert type="warning" title="Collector 연결 또는 차단 활성화 필요" />
                )}
                <Form.Item layout="vertical" label="차단 IP" htmlFor="xlog-block-ip">
                  <Input
                    id="xlog-block-ip"
                    value={ip}
                    maxLength={64}
                    readOnly={fromRequest}
                    placeholder="IPv4 또는 IPv6 주소"
                    onChange={(e) => setIp(e.target.value)}
                  />
                  {duplicate && <p role="alert">이미 등록된 IP입니다.</p>}
                </Form.Item>
                <Form.Item layout="vertical" label="요청자" htmlFor="xlog-block-requester">
                  <Input
                    id="xlog-block-requester"
                    value={requester}
                    maxLength={80}
                    onChange={(e) => setRequester(e.target.value)}
                  />
                </Form.Item>
                <Form.Item layout="vertical" label="차단 사유" htmlFor="xlog-block-reason">
                  <Input.TextArea
                    id="xlog-block-reason"
                    rows={3}
                    maxLength={500}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </Form.Item>
                <div className="xl-block-note">
                  이 IP의 새 요청은 HTTP 403으로 차단됩니다. 공유 IP라면 다른 사용자에게도 영향을
                  줍니다.
                </div>
              </>
            ) : (
              <>
                <strong>{reasonIp}</strong>
                <p>요청자 {details?.requester || '미기록'}</p>
                <p className="xl-block-reason">{details?.reason || '등록된 사유가 없습니다.'}</p>
                {remove && <p>이 IP의 차단을 해제하시겠습니까?</p>}
              </>
            )}
          </>
        )}
        {queryError}
        {feedback}
      </div>
      <div className="settings-footer">
        <Button disabled={change.isPending} onClick={close}>
          {register || remove ? '취소' : '닫기'}
        </Button>
        {(register || remove) && (
          <Button
            intent={register ? 'primary' : 'danger'}
            disabled={!valid || change.isPending}
            loading={change.isPending}
            onClick={() =>
              change.mutate(
                register
                  ? {
                      ip: ip.trim(),
                      blocked: true,
                      requester: requester.trim(),
                      reason: reason.trim(),
                    }
                  : { ip: reasonIp, blocked: false },
              )
            }
          >
            {register ? '저장' : '차단 해제'}
          </Button>
        )}
      </div>
    </Modal>
  );
}
