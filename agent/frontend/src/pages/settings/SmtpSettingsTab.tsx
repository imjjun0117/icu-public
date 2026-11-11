import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Field, Input, InputNumber, Select, Surface } from '../../components/ui';
import { Failure, Loading } from '../../components/QueryState';
import {
  DefaultService,
  type SmtpSettings,
  type SmtpSettingsWrite,
  type SmtpTestResult,
} from '../../generated';
import './smtp.css';

const messages: Record<string, string> = {
  SMTP_CONNECTED: 'SMTP 서버에 연결했습니다.',
  SMTP_AUTH_FAILED: 'SMTP 인증에 실패했습니다. 계정과 비밀번호를 확인해주세요.',
  SMTP_CONNECTION_FAILED: '서버에 연결할 수 없습니다. 호스트·포트·보안 연결을 확인해주세요.',
  SMTP_SEND_FAILED: '테스트 메일을 발송하지 못했습니다. 발신자와 수신 주소를 확인해주세요.',
  SMTP_TEST_SENT: '테스트 메일을 발송했습니다.',
};

function editable(settings: SmtpSettings): SmtpSettingsWrite {
  const { passwordConfigured: _passwordConfigured, ...fields } = settings;
  return { ...fields, password: '' };
}

export default function SmtpSettingsTab() {
  const query = useQuery({
    queryKey: ['smtp-settings'],
    queryFn: () => DefaultService.getSmtpSettings(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  if (query.isPending) {
    return <Loading />;
  }
  if (!query.data) {
    return <Failure message="SMTP 설정을 불러오지 못했습니다." />;
  }
  return <SmtpEditor settings={query.data} />;
}

function SmtpEditor({ settings }: { settings: SmtpSettings }) {
  const [saved, setSaved] = useState(settings);
  const [draft, setDraft] = useState(() => editable(settings));
  const [recipient, setRecipient] = useState('');
  const [connection, setConnection] = useState<SmtpTestResult>();
  const [delivery, setDelivery] = useState<SmtpTestResult>();
  const [busy, setBusy] = useState<'save' | 'connect' | 'send'>();
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const dirty =
    JSON.stringify({ ...draft, password: '' }) !== JSON.stringify(editable(saved)) ||
    Boolean(draft.password);
  const connected = connection?.state === 'CONNECTED';

  function change<K extends keyof SmtpSettingsWrite>(key: K, value: SmtpSettingsWrite[K]) {
    setDraft({ ...draft, [key]: value });
    setConnection(undefined);
    setDelivery(undefined);
    setNotice('');
    setFailed(false);
  }

  async function perform(action: 'save' | 'connect' | 'send', form: HTMLFormElement) {
    if (busy || !form.reportValidity() || (action === 'send' && (!connected || !recipient))) {
      return;
    }
    setBusy(action);
    setNotice('');
    setFailed(false);
    try {
      if (action === 'save') {
        const result = await DefaultService.saveSmtpSettings({ requestBody: draft });
        setSaved(result);
        setDraft(editable(result));
        setNotice('SMTP 설정을 저장했습니다.');
      } else if (action === 'connect') {
        setDelivery(undefined);
        setConnection(await DefaultService.testSmtpConnection({ requestBody: draft }));
      } else {
        setDelivery(
          await DefaultService.sendSmtpTestMail({ requestBody: { settings: draft, recipient } }),
        );
      }
    } catch {
      if (action === 'connect') {
        setConnection(undefined);
      }
      setFailed(true);
      setNotice('요청을 처리하지 못했습니다. 입력값과 접근 권한을 확인하고 다시 시도해주세요.');
    } finally {
      setBusy(undefined);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void perform('save', event.currentTarget);
  }

  return (
    <form className="smtp-settings" onSubmit={submit} aria-label="SMTP 설정">
      <fieldset className="smtp-grid" disabled={Boolean(busy)}>
        <Surface className="smtp-card" aria-label="SMTP 연결">
          <div className="smtp-card-top">
            <h2>SMTP 연결</h2>
            <div className="smtp-fields smtp-fields--server">
              <Field id="smtp-host" label="SMTP 호스트" required>
                <Input
                  value={draft.host}
                  required
                  maxLength={253}
                  onChange={(event) => change('host', event.target.value)}
                />
              </Field>
              <Field id="smtp-port" label="포트" required>
                <InputNumber
                  value={draft.port}
                  required
                  min={1}
                  max={65535}
                  precision={0}
                  onChange={(value) => change('port', Number(value))}
                />
              </Field>
            </div>
            <div className="smtp-fields">
              <Field id="smtp-security" label="보안 연결" required>
                <Select
                  value={draft.security}
                  onChange={(value) => change('security', value)}
                  options={[
                    { value: 'NONE', label: '암호화 없음' },
                    { value: 'STARTTLS', label: 'STARTTLS' },
                    { value: 'SSL', label: 'SSL/TLS' },
                  ]}
                />
              </Field>
              <Field id="smtp-auth" label="SMTP 인증">
                <Select
                  value={draft.authentication}
                  onChange={(value) => change('authentication', value)}
                  options={[
                    { value: true, label: '사용' },
                    { value: false, label: '미사용' },
                  ]}
                />
              </Field>
            </div>
          </div>
          <div className="smtp-meta">
            <span>최근 확인</span>
            <time>
              {connection
                ? new Date(connection.checkedAt).toLocaleTimeString('ko-KR', { hour12: false })
                : '—'}
            </time>
          </div>
        </Surface>
        <Surface className="smtp-card" aria-label="인증·연결 확인">
          <div className="smtp-card-top">
            <h2>인증·연결 확인</h2>
            <div className="smtp-fields">
              <Field id="smtp-username" label="계정" required={draft.authentication}>
                <Input
                  value={draft.username}
                  autoComplete="off"
                  required={draft.authentication}
                  disabled={!draft.authentication}
                  onChange={(event) => change('username', event.target.value)}
                />
              </Field>
              <Field
                id="smtp-password"
                label="비밀번호"
                required={draft.authentication && !saved.passwordConfigured}
              >
                <Input.Password
                  value={draft.password}
                  autoComplete="new-password"
                  required={draft.authentication && !saved.passwordConfigured}
                  disabled={!draft.authentication}
                  placeholder={saved.passwordConfigured ? '저장된 비밀번호 사용' : undefined}
                  onChange={(event) => change('password', event.target.value)}
                />
              </Field>
            </div>
            <p className="smtp-hint">비밀번호는 저장 후 다시 표시하지 않습니다.</p>
          </div>
          <div className="smtp-card-bottom">
            <div className="smtp-action-row">
              <strong className="smtp-state" data-state={connection?.state}>
                {connected
                  ? '연결됨'
                  : connection?.state === 'FAILED'
                    ? '연결 실패'
                    : saved.host
                      ? '확인 전'
                      : '미등록'}
              </strong>
              <Button
                loading={busy === 'connect'}
                onClick={(event) => void perform('connect', event.currentTarget.closest('form')!)}
              >
                {connection ? '다시 연결 테스트' : '연결 테스트'}
              </Button>
            </div>
            <div className="smtp-result" role="status" data-state={connection?.state}>
              {connection && messages[connection.code]}
            </div>
          </div>
        </Surface>
        <Surface className="smtp-card" aria-label="발신자">
          <div className="smtp-card-top">
            <h2>발신자</h2>
            <Field id="smtp-sender-email" label="발신자 이메일" required>
              <Input
                type="email"
                required
                value={draft.senderEmail}
                maxLength={254}
                onChange={(event) => change('senderEmail', event.target.value)}
              />
            </Field>
            <div className="smtp-fields smtp-fields--sender">
              <Field id="smtp-sender-name" label="발신자 이름">
                <Input
                  value={draft.senderName}
                  maxLength={100}
                  onChange={(event) => change('senderName', event.target.value)}
                />
              </Field>
              <Field id="smtp-enabled" label="메일 발송">
                <Select
                  value={draft.enabled}
                  onChange={(value) => change('enabled', value)}
                  options={[
                    { value: true, label: '사용' },
                    { value: false, label: '미사용' },
                  ]}
                />
              </Field>
            </div>
          </div>
          <p className="smtp-hint">발송 메일의 보낸 사람으로 표시됩니다.</p>
        </Surface>
        <Surface className="smtp-card" aria-label="테스트 메일">
          <div className="smtp-card-top">
            <h2>테스트 메일</h2>
            <Field id="smtp-recipient" label="수신 이메일">
              <Input
                type="email"
                value={recipient}
                maxLength={254}
                onChange={(event) => {
                  setRecipient(event.target.value);
                  setDelivery(undefined);
                }}
              />
            </Field>
          </div>
          <div className="smtp-card-bottom">
            <div className="smtp-action-row smtp-action-row--end">
              <Button
                disabled={!connected || !recipient}
                loading={busy === 'send'}
                onClick={(event) => void perform('send', event.currentTarget.closest('form')!)}
              >
                {delivery?.state === 'SENT' ? '다시 발송' : '테스트 메일 발송'}
              </Button>
            </div>
            <div className="smtp-result" role="status" data-state={delivery?.state}>
              {delivery ? (
                <>
                  {messages[delivery.code]}
                  <br />
                  {recipient}
                </>
              ) : connected ? (
                '입력한 설정으로 테스트 메일을 보냅니다.'
              ) : (
                '연결 확인 후 발송할 수 있습니다.'
              )}
            </div>
          </div>
        </Surface>
      </fieldset>
      <Surface className="smtp-save">
        <p role={failed ? 'alert' : 'status'} data-failed={failed}>
          {notice ||
            (dirty
              ? '변경 사항이 있습니다.'
              : saved.host
                ? '저장된 설정입니다.'
                : 'SMTP 연결 정보를 입력해주세요.')}
        </p>
        <div className="smtp-save-actions">
          <Button
            disabled={Boolean(busy)}
            onClick={() => {
              setDraft(editable(saved));
              setConnection(undefined);
              setDelivery(undefined);
              setNotice('');
              setFailed(false);
            }}
          >
            초기화
          </Button>
          <Button
            type="primary"
            htmlType="submit"
            loading={busy === 'save'}
            disabled={!dirty || Boolean(busy)}
          >
            저장
          </Button>
        </div>
      </Surface>
    </form>
  );
}
