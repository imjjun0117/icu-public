import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Field, Input, InputNumber, Select, Surface, Switch } from '../../../components/ui';
import { Failure, Loading } from '../../../components/QueryState';
import {
  DefaultService,
  type SmtpSettings,
  type SmtpSettingsWrite,
  type SmtpTestResult,
} from '../../../generated';
import {
  CloudServerOutlined,
  KeyOutlined,
  MailOutlined,
  SendOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { DashboardFrame } from '../../../components/DashboardFrame';
import IcuLogo from '../../../components/IcuLogo';
import './smtp.css';

const messages: Record<string, string> = {
  SMTP_AUTH_FAILED: 'SMTP 인증에 실패했습니다. 계정과 비밀번호를 확인해주세요.',
  SMTP_CONNECTION_FAILED: '서버에 연결할 수 없습니다. 호스트·포트·보안 연결을 확인해주세요.',
  SMTP_SEND_FAILED: '테스트 메일을 발송하지 못했습니다. 발신자와 수신 주소를 확인해주세요.',
  SMTP_TEST_SENT: '테스트 메일을 발송했습니다.',
};

function editable(settings: SmtpSettings): SmtpSettingsWrite {
  const { passwordConfigured: _passwordConfigured, ...fields } = settings;
  return { ...fields, password: '' };
}

export default function SmtpSettingsPage({ readOnly }: { readOnly: boolean }) {
  const query = useQuery({
    queryKey: ['smtp-settings'],
    queryFn: () => DefaultService.getSmtpSettings(),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  return (
    <DashboardFrame
      className="smtp-page"
      title="SMTP 설정"
      scope="none"
      actions={<small>전체 프로젝트</small>}
    >
      {query.isPending ? (
        <Loading />
      ) : query.data ? (
        <SmtpEditor saved={query.data} readOnly={readOnly} />
      ) : (
        <Failure message="SMTP 설정을 불러오지 못했습니다." />
      )}
    </DashboardFrame>
  );
}

function checkedTime(result: SmtpTestResult) {
  return new Date(result.checkedAt).toLocaleTimeString('en-GB');
}

function SmtpEditor({ saved, readOnly }: { saved: SmtpSettings; readOnly: boolean }) {
  const client = useQueryClient();
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(() => editable(saved));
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

  const locked = readOnly || Boolean(busy);
  const authFailed = connection?.code === 'SMTP_AUTH_FAILED';
  const connectionFailed = connection?.state === 'FAILED';

  function change<K extends keyof SmtpSettingsWrite>(key: K, value: SmtpSettingsWrite[K]) {
    setDraft({ ...draft, [key]: value });
    setConnection(undefined);
    setDelivery(undefined);
    setNotice('');
    setFailed(false);
  }

  async function perform(action: 'save' | 'connect' | 'send') {
    if (
      locked ||
      !form.current?.reportValidity() ||
      (action === 'send' && (!connected || !recipient))
    ) {
      return;
    }
    setBusy(action);
    setNotice('');
    setFailed(false);
    try {
      if (action === 'save') {
        const result = await DefaultService.saveSmtpSettings({ requestBody: draft });
        client.setQueryData(['smtp-settings'], result);
        setDraft(editable(result));
        setNotice('SMTP 설정을 저장했습니다.');
      } else if (action === 'connect') {
        setConnection(undefined);
        setDelivery(undefined);
        setConnection(await DefaultService.testSmtpConnection({ requestBody: draft }));
      } else {
        setDelivery(undefined);
        setDelivery(
          await DefaultService.sendSmtpTestMail({ requestBody: { settings: draft, recipient } }),
        );
      }
    } catch {
      setFailed(true);
      setNotice('요청을 처리하지 못했습니다. 입력값과 접근 권한을 확인하고 다시 시도해주세요.');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Surface className="smtp-settings" bodyClassName="smtp-grid" data-readonly={readOnly}>
      <div className="smtp-save">
        <h2>메일 발송</h2>
        <Switch
          aria-label="메일 발송"
          checked={draft.enabled}
          disabled={locked}
          onChange={(v) => change('enabled', v)}
        />
        <span>{draft.enabled ? '사용' : '중지'}</span>
        <p role={failed ? 'alert' : 'status'} data-failed={failed}>
          {notice ||
            (readOnly
              ? '조회 전용입니다.'
              : dirty
                ? '저장하지 않은 변경 사항이 있습니다.'
                : saved.host
                  ? '저장된 설정입니다.'
                  : 'SMTP 연결 정보를 입력하세요.')}
        </p>
        {!readOnly && (
          <div className="smtp-actions">
            <Button
              disabled={locked || !dirty}
              onClick={() => {
                setDraft(editable(saved));
                setConnection(undefined);
                setDelivery(undefined);
                setNotice('');
                setFailed(false);
              }}
            >
              변경 취소
            </Button>
            <Button
              type="primary"
              form="smtp-settings"
              htmlType="submit"
              loading={busy === 'save'}
              disabled={!dirty || locked}
            >
              저장
            </Button>
          </div>
        )}
      </div>
      <form
        id="smtp-settings"
        ref={form}
        aria-label="SMTP 설정"
        onSubmit={(event) => {
          event.preventDefault();
          void perform('save');
        }}
      >
        <section data-error={connectionFailed && !authFailed}>
          <h3>
            <CloudServerOutlined />
            SMTP 서버
          </h3>
          <div className="smtp-fields smtp-server">
            <Field id="smtp-host" label="SMTP 호스트" required>
              <Input
                disabled={locked}
                value={draft.host}
                required
                maxLength={253}
                onChange={(event) => change('host', event.target.value)}
              />
            </Field>
            <Field id="smtp-port" label="포트" required>
              <InputNumber
                disabled={locked}
                value={draft.port}
                required
                min={1}
                max={65535}
                precision={0}
                onChange={(value) => change('port', Number(value))}
              />
            </Field>
            <Field id="smtp-security" label="보안 연결" required>
              <Select
                disabled={locked}
                value={draft.security}
                onChange={(value) => change('security', value)}
                options={[
                  { value: 'NONE', label: '암호화 없음' },
                  { value: 'STARTTLS', label: 'STARTTLS' },
                  { value: 'SSL', label: 'SSL/TLS' },
                ]}
              />
            </Field>
          </div>
        </section>
        <section data-error={authFailed}>
          <h3>
            <KeyOutlined />
            SMTP 인증
            <label className="smtp-switch">
              인증 사용
              <Switch
                checked={draft.authentication}
                disabled={locked}
                onChange={(v) => change('authentication', v)}
              />
            </label>
          </h3>
          <div className="smtp-fields">
            <Field id="smtp-username" label="계정" required={draft.authentication}>
              <Input
                value={draft.username}
                maxLength={254}
                autoComplete="off"
                required={draft.authentication}
                disabled={locked || !draft.authentication}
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
                maxLength={4096}
                autoComplete="new-password"
                required={draft.authentication && !saved.passwordConfigured}
                disabled={locked || !draft.authentication}
                placeholder={saved.passwordConfigured ? '저장된 비밀번호 사용' : undefined}
                onChange={(event) => change('password', event.target.value)}
              />
            </Field>
          </div>
          <p>
            {!draft.authentication
              ? '계정과 비밀번호 없이 연결합니다.'
              : saved.passwordConfigured
                ? '비워 두면 저장된 비밀번호를 사용합니다.'
                : '비밀번호는 저장 후 다시 표시하지 않습니다.'}
          </p>
        </section>
        <section>
          <h3>
            <UserOutlined />
            발신자
          </h3>
          <div className="smtp-fields">
            <Field id="smtp-sender-email" label="발신자 이메일" required>
              <Input
                disabled={locked}
                type="email"
                required
                value={draft.senderEmail}
                maxLength={254}
                onChange={(event) => change('senderEmail', event.target.value)}
              />
            </Field>
            <Field id="smtp-sender-name" label="발신자 이름">
              <Input
                disabled={locked}
                value={draft.senderName}
                maxLength={100}
                onChange={(event) => change('senderName', event.target.value)}
              />
            </Field>
          </div>
          <p>받는 사람에게 표시되는 이름과 주소입니다.</p>
        </section>
      </form>
      <section className="smtp-test" aria-label="발송 테스트">
        <h3>
          발송 경로
          <small>{dirty || !saved.host ? '입력한 값으로 테스트' : '저장된 설정으로 테스트'}</small>
        </h3>
        <div className="smtp-route" role="status">
          <div>
            <span>
              <IcuLogo />
            </span>
            발신 시스템
          </div>
          <div data-state={busy === 'connect' ? 'pending' : connection?.state}>
            <span>
              <CloudServerOutlined />
            </span>
            {busy === 'connect'
              ? '연결 중'
              : connected
                ? '연결됨'
                : authFailed
                  ? '인증 실패'
                  : connectionFailed
                    ? '연결 실패'
                    : '연결 전'}
          </div>
          <div data-state={busy === 'send' ? 'pending' : delivery?.state}>
            <span>
              <MailOutlined />
            </span>
            {busy === 'send'
              ? '발송 중'
              : delivery?.state === 'SENT'
                ? '발송 완료'
                : delivery
                  ? '발송 실패'
                  : '발송 대기'}
          </div>
        </div>
        <div className="smtp-connect">
          <div>
            <strong>{draft.host ? draft.host + ':' + draft.port : 'SMTP 서버 미등록'}</strong>
            {connection && <p>최근 확인 {checkedTime(connection)}</p>}
          </div>
          <Button
            type={connected ? 'default' : 'primary'}
            disabled={locked}
            loading={busy === 'connect'}
            onClick={() => void perform('connect')}
          >
            {connection ? '다시 연결 테스트' : '연결 테스트'}
          </Button>
        </div>
        {connectionFailed && (
          <div className="smtp-error" role="alert">
            {messages[connection.code] || '서버에 연결할 수 없습니다.'}
            <Button
              type="link"
              disabled={locked}
              onClick={() =>
                document.getElementById(authFailed ? 'smtp-username' : 'smtp-host')?.focus()
              }
            >
              {authFailed ? '인증 정보 수정' : '서버 정보 수정'}
            </Button>
          </div>
        )}
        <h3>테스트 메일{delivery && <small>{checkedTime(delivery)}</small>}</h3>
        <div className="smtp-preview">
          <p>
            보낸 사람{' '}
            <b>
              {draft.senderName} {draft.senderEmail ? '<' + draft.senderEmail + '>' : '주소 미입력'}
            </b>
          </p>
          <strong>ICU 테스트 메일</strong>
          <p>ICU SMTP 설정의 테스트 메일입니다.</p>
        </div>
        <form
          className="smtp-send"
          aria-label="테스트 메일"
          onSubmit={(event) => {
            event.preventDefault();
            void perform('send');
          }}
        >
          <Field id="smtp-recipient" label="수신 이메일">
            <Input
              disabled={locked}
              type="email"
              value={recipient}
              placeholder="name@example.com"
              maxLength={254}
              onChange={(event) => {
                setRecipient(event.target.value);
                setDelivery(undefined);
              }}
            />
          </Field>
          <Button
            type="primary"
            htmlType="submit"
            icon={<SendOutlined aria-hidden="true" />}
            disabled={locked || !connected || !recipient}
            loading={busy === 'send'}
          >
            {delivery?.state === 'SENT' ? '다시 발송' : '테스트 메일 발송'}
          </Button>
        </form>
        <p role="status" data-state={delivery?.state}>
          {delivery
            ? messages[delivery.code]
            : connected
              ? '입력한 수신 주소로 테스트 메일을 보냅니다.'
              : '서버 연결을 확인한 후 발송할 수 있습니다.'}
        </p>
      </section>
    </Surface>
  );
}
