import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CloseOutlined } from '@ant-design/icons';
import { DefaultService, type XlogSettings } from '../../generated';
import { Button, Checkbox, Dialog, PanelLoading, Radio, Switch } from '../ui';
import './XlogSettingsDialog.css';

const defaults = 'css js png jpg jpeg gif svg ico woff woff2 ttf webp'
  .split(' ')
  .map((ext) => '*.' + ext);

function choices(path: string) {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return [
    { label: '이 경로만', value: path },
    ...(slash > 0 ? [{ label: '하위 경로', value: path.slice(0, slash + 1) + '*' }] : []),
    ...(dot > slash && dot < path.length - 1
      ? [{ label: '같은 확장자', value: '*' + path.slice(dot) }]
      : []),
  ];
}

type Props = {
  project: string;
  instance: string;
  editable: boolean;
  requestPath?: string;
  onClose: () => void;
};

export default function XlogSettingsDialog({
  project,
  instance,
  editable,
  requestPath,
  onClose,
}: Props) {
  const client = useQueryClient();
  const target = { projectId: project, instanceId: instance };
  const query = useQuery({
    queryKey: ['xlog-settings', project, instance],
    queryFn: () => DefaultService.getXlogSettings(target),
    refetchOnWindowFocus: false,
    retry: false,
    gcTime: 0,
  });
  const [draft, setDraft] = useState<XlogSettings>();
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [pick, setPick] = useState(requestPath);
  const [confirm, setConfirm] = useState(false);
  const save = useMutation({
    mutationFn: (requestBody: XlogSettings) =>
      DefaultService.saveXlogSettings({ ...target, requestBody }),
    onSuccess: () => {
      for (const key of ['xlog-settings', 'instances', 'xlog', 'audit', 'connection']) {
        void client.invalidateQueries({ queryKey: [key] });
      }
      onClose();
    },
    onError: () => setError('저장하지 못했습니다. 권한과 Collector 연결 상태를 확인하세요.'),
  });
  const current = draft ?? query.data;
  if (!current)
    return (
      <Dialog compact open title="XLog 수집 설정" onCancel={onClose} footer={null}>
        <div className="settings-scroll">
          {query.isError ? (
            <p role="alert">수집 설정을 불러오지 못했습니다.</p>
          ) : (
            <PanelLoading label="수집 설정" />
          )}
        </div>
      </Dialog>
    );
  const value = current;
  const supported = value.support === 'SUPPORTED';
  const writable = editable && !save.isPending;
  const patterns = value.exclusions ?? [];
  const name = value.instance_name || instance;
  const disabled = !writable || !value.enabled || !supported;

  function change(changes: Partial<XlogSettings>) {
    setDraft({ ...value, ...changes });
    setError('');
  }
  function merge(items: string[], clearInput = false) {
    const next = [...new Set([...patterns, ...items])];
    if (next.some((p) => !/^[/*]/.test(p) || /[?#\s\p{Cc}]/u.test(p) || p.length > 512)) {
      setError('패턴은 / 또는 *로 시작하고 쿼리와 공백 없이 512자 이내로 입력하세요.');
      return;
    }
    if (next.length > 100 || new TextEncoder().encode(JSON.stringify(next)).length > 12000) {
      setError('패턴은 최대 100개, 전체 12,000바이트까지 등록할 수 있습니다.');
      return;
    }
    change({ exclusions: next });
    if (clearInput) setInput('');
    return next;
  }
  function add(text: string) {
    return merge(
      text
        .split(/[\r\n\t]+/)
        .map((p) => p.trim())
        .filter(Boolean),
      true,
    );
  }
  function submit() {
    if (!writable) return;
    const exclusions = supported ? add(input) : undefined;
    if (supported && !exclusions) return;
    if (
      value.enabled &&
      !confirm &&
      (exclusions ?? patterns).some((p) => /^(?:\*+|\**\/\*+)$/.test(p))
    ) {
      setConfirm(true);
      return;
    }
    save.mutate({
      enabled: value.enabled,
      ...(supported ? { exclusions, keep_errors: !!value.keep_errors } : {}),
    });
  }
  const picking = !!pick && !!requestPath && supported && editable;
  const title = confirm ? '전체 경로 제외' : picking ? '수집 제외 범위' : 'XLog 수집 설정';
  const cancel = confirm ? () => setConfirm(false) : onClose;
  return (
    <Dialog
      compact
      open
      title={title}
      width={confirm ? 408 : picking ? 496 : 558}
      rootClassName="xl-config"
      onCancel={cancel}
      busy={save.isPending}
      footer={null}
    >
      <div className="settings-scroll">
        {confirm ? (
          <p>
            <strong>{name}</strong>의{' '}
            {value.keep_errors
              ? 'HTTP 4xx·5xx 오류만 수집합니다.'
              : '모든 요청이 XLog 수집에서 제외됩니다.'}{' '}
            기존 기록은 유지됩니다. 이대로 저장할까요?
          </p>
        ) : picking ? (
          <Radio.Group
            value={pick}
            onChange={(e) => setPick(e.target.value)}
            aria-label="수집 제외 범위"
          >
            {choices(requestPath).map((option) => (
              <Radio key={option.value} value={option.value}>
                <b>{option.label}</b>
                {option.value}
              </Radio>
            ))}
          </Radio.Group>
        ) : (
          <>
            <div className="xl-config-row xl-config-target">
              <div>
                <small>{value.project_name || project}</small>
                <strong>{name}</strong>
              </div>
              <span>{value.enabled ? '수집 사용' : '수집 미사용'}</span>
              <Switch
                aria-label="XLog 수집"
                checked={value.enabled}
                disabled={!writable}
                onChange={(enabled) => change({ enabled })}
              />
            </div>
            {!supported && (
              <p className="xl-config-note">
                {value.support === 'LEGACY'
                  ? 'Collector 업데이트 필요 · 현재 버전에서는 제외 패턴을 적용할 수 없습니다.'
                  : 'Collector 연결 후 제외 패턴을 설정할 수 있습니다.'}
              </p>
            )}
            {(supported || patterns.length > 0) && (
              <>
                <div className="xl-config-row xl-config-heading">
                  <strong>
                    수집 제외 패턴 <span>{patterns.length}</span>
                  </strong>
                  {editable && supported && (
                    <button disabled={disabled} onClick={() => merge(defaults)}>
                      기본 패턴 불러오기
                    </button>
                  )}
                </div>
                <div className="xl-config-tags">
                  {patterns.map((p) => (
                    <span key={p}>
                      {p}
                      {editable && supported && (
                        <button
                          aria-label={p + ' 삭제'}
                          disabled={disabled}
                          onClick={() => change({ exclusions: patterns.filter((v) => v !== p) })}
                        >
                          <CloseOutlined />
                        </button>
                      )}
                    </span>
                  ))}
                  {editable && supported ? (
                    <div className="xl-config-row">
                      <input
                        aria-label="제외 패턴 입력"
                        disabled={disabled}
                        placeholder="예) *.png, /static/*"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onPaste={(e) => {
                          const text = e.clipboardData.getData('text');
                          if (/[\n\r\t]/.test(text)) {
                            e.preventDefault();
                            const joined = [input, text].join('\n');
                            add(joined);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (!e.nativeEvent.isComposing && e.key === 'Enter') {
                            e.preventDefault();
                            add(input);
                          }
                        }}
                      />
                      <button disabled={disabled || !input.trim()} onClick={() => add(input)}>
                        추가
                      </button>
                    </div>
                  ) : (
                    !patterns.length && <small>등록된 패턴이 없습니다.</small>
                  )}
                </div>
                {editable && supported && (
                  <small className="xl-config-help">
                    여러 패턴을 한 번에 붙여넣을 수 있습니다. *는 하위 경로까지 포함합니다.
                  </small>
                )}
                <Checkbox
                  checked={!!value.keep_errors}
                  disabled={disabled}
                  onChange={(e) => change({ keep_errors: e.target.checked })}
                >
                  오류 요청은 제외하지 않고 수집 <small>HTTP 4xx · 5xx</small>
                </Checkbox>
              </>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="settings-footer xl-config-row">
        {!picking && !confirm && (
          <small>{editable ? '저장 후 새 요청부터 적용됩니다.' : '조회 전용'}</small>
        )}
        <Button disabled={save.isPending} onClick={cancel}>
          {confirm ? '돌아가기' : editable ? '취소' : '닫기'}
        </Button>
        {editable && (
          <Button
            intent="primary"
            loading={save.isPending}
            onClick={() => {
              if (picking) {
                if (merge([pick])) setPick(undefined);
              } else submit();
            }}
          >
            {picking ? '설정에서 확인' : confirm ? '제외하고 저장' : '저장'}
          </Button>
        )}
      </div>
    </Dialog>
  );
}
