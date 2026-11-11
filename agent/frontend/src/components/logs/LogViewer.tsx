// 화면 조회 중에만 증분 로그를 읽고 검색·스크롤 상태를 분리
import { useEffect, useMemo, useRef, useState } from 'react';
import { SearchOutlined } from '@ant-design/icons';
import { readLog, type LogSource } from '../../api';
import { Button, Input, Surface, Toolbar } from '../ui';
import LogOutput, { appendLogText, findLogMatches } from './LogOutput';
import { messages } from './logMessages';

function formatTime(time: number) {
  return new Date(time).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
}

export default function LogViewer({
  projectId,
  instanceId,
  source,
}: {
  projectId: string;
  instanceId: string;
  source?: LogSource;
}) {
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(document.visibilityState !== 'hidden');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [retryAt, setRetryAt] = useState(0);
  const [lastRead, setLastRead] = useState<number>();
  const [lastChange, setLastChange] = useState<number>();
  const [unread, setUnread] = useState(0);
  const [search, setSearch] = useState('');
  const [matchIndex, setMatchIndex] = useState(0);
  const [wrap, setWrap] = useState(true);
  const [copyStatus, setCopyStatus] = useState('');
  const following = useRef(true);
  const canRead = Boolean(source?.enabled);
  const cursor = useRef<string | undefined>(undefined);
  const output = useRef<HTMLPreElement>(null);
  const config = `${source?.path ?? ''}/${source?.encoding ?? ''}`;
  useEffect(() => {
    cursor.current = undefined;
    setText('');
    setPlaying(false);
    setError('');
    setNotice('');
    setRetryAt(0);
    setLastRead(undefined);
    setLastChange(undefined);
    setUnread(0);
    setSearch('');
    setMatchIndex(0);
    setCopyStatus('');
    following.current = true;
    setAutoScroll(true);
  }, [config]);
  useEffect(() => {
    if (!canRead) {
      setPlaying(false);
      setText('');
      cursor.current = undefined;
    }
  }, [canRead]);
  useEffect(() => {
    const visibility = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, []);
  useEffect(() => {
    if (!playing || !visible || !source?.enabled) {
      return;
    }
    const activeSource = source;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pending: ReturnType<typeof readLog> | undefined;
    async function poll() {
      setBusy(true);
      try {
        pending = readLog(projectId, instanceId, activeSource.log_id, cursor.current);
        const result = await pending;
        if (stopped) {
          return;
        }
        if (result.code) {
          setError(messages[result.code] ?? `로그를 읽지 못했습니다 (${result.code}).`);
          setRetryAt(Date.now() + result.retry_after_seconds * 1000);
          setPlaying(false);
          return;
        }
        const hadCursor = cursor.current !== undefined;
        const readAt = Date.now();
        setLastRead(readAt);

        if (result.text.length > 0) {
          setLastChange(readAt);
          if (result.reset || following.current) {
            setUnread(0);
          } else {
            setUnread(
              (count) => count + Math.max(1, result.text.split('\n').filter(Boolean).length),
            );
          }
        }
        setError('');
        cursor.current = result.cursor;
        setText((previous) => appendLogText(previous, result.text, result.reset));
        if (result.reset && hadCursor) {
          setNotice('로그 파일이 교체되었거나 이전 위치가 만료되어 최근 내용부터 표시합니다.');
        } else if (result.limited) {
          setNotice(
            '표시 범위를 초과한 내용은 생략됩니다. 이어지는 내용은 다음 조회에서 가져옵니다.',
          );
        }
        timer = setTimeout(
          () => {
            void poll();
          },
          Math.max(activeSource.poll_interval_seconds, result.retry_after_seconds) * 1000,
        );
      } catch (failure) {
        if (!stopped) {
          const status = (failure as { status?: number }).status;
          setError(
            status === 403
              ? messages.FORBIDDEN
              : '로그 요청이 실패해 조회를 멈췄습니다. 서버 연결 상태를 확인하세요.',
          );
          setRetryAt(Date.now() + 60_000);
          setPlaying(false);
        }
      } finally {
        if (!stopped) {
          setBusy(false);
        }
      }
    }
    const delay = Math.max(0, retryAt - Date.now());
    timer = setTimeout(() => {
      void poll();
    }, delay);
    return () => {
      stopped = true;
      clearTimeout(timer);
      pending?.cancel();
      setBusy(false);
    };
    // 조회 사이에 커서와 제한된 출력을 유지하고 설정 변경 시 조회 흐름 재시작
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    playing,
    visible,
    source?.enabled,
    source?.poll_interval_seconds,
    config,
    projectId,
    instanceId,
    source?.log_id,
    retryAt,
  ]);
  useEffect(() => {
    if (autoScroll && output.current) {
      output.current.scrollTop = output.current.scrollHeight;
    }
  }, [text, autoScroll]);
  const matches = useMemo(() => findLogMatches(text, search), [text, search]);
  const currentMatch = Math.min(matchIndex, Math.max(0, matches.length - 1));
  const follow = (enabled: boolean) => {
    following.current = enabled;
    setAutoScroll(enabled);
    if (enabled) {
      setUnread(0);
    }
  };
  const bottom = () => {
    follow(true);
    if (output.current) {
      output.current.scrollTop = output.current.scrollHeight;
    }
  };
  const copy = async () => {
    try {
      if (!navigator.clipboard) {
        setCopyStatus('이 브라우저에서는 복사를 지원하지 않습니다.');
        return;
      }
      await navigator.clipboard.writeText(text);
      setCopyStatus('원문을 복사했습니다.');
    } catch {
      setCopyStatus('복사하지 못했습니다. 브라우저의 클립보드 권한을 확인하세요.');
    }
  };
  const state = error
    ? 'error'
    : !canRead || (!lastRead && !playing)
      ? 'waiting'
      : !visible
        ? 'hidden'
        : playing
          ? 'playing'
          : 'paused';
  const label = {
    error: '연결 오류',
    waiting: '대기',
    hidden: '화면 숨김',
    playing: '조회 중',
    paused: '일시 정지',
  }[state];
  const toggleLabel = playing
    ? '일시 정지'
    : error
      ? '다시 조회'
      : lastRead
        ? '조회 재개'
        : '조회 시작';
  return (
    <Surface
      className="live-log-viewer"
      bodyClassName="live-log-viewer-body"
      aria-label={`${source?.name ?? '실시간'} 로그`}
    >
      <header className="live-log-viewer-header">
        <div className="live-log-file">
          <h2>{source?.name ?? '로그 파일'}</h2>
          <p title={source?.path}>{source?.path ?? '조회할 로그 파일을 선택하세요.'}</p>
        </div>
        <span
          role="status"
          aria-label="로그 조회 상태"
          className={`live-log-status live-log-status--${state}`}
          title={busy ? '로그를 읽고 있습니다.' : undefined}
        >
          {label}
        </span>
        <Button
          intent="primary"
          disabled={!canRead}
          onClick={() => setPlaying((current) => !current)}
        >
          {toggleLabel}
        </Button>
      </header>
      <Toolbar className="live-log-viewer-tools" aria-label="로그 도구 모음">
        <Input
          className="live-log-search"
          aria-label="로그 내용 검색"
          placeholder="현재 표시된 로그에서 검색"
          suffix={<SearchOutlined aria-hidden="true" />}
          value={search}
          disabled={!text}
          title="Enter: 다음 일치 항목, Shift+Enter: 이전 일치 항목"
          onChange={(event) => {
            setSearch(event.target.value);
            setMatchIndex(0);
            follow(false);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && matches.length) {
              event.preventDefault();
              setMatchIndex(
                (currentMatch + (event.shiftKey ? -1 : 1) + matches.length) % matches.length,
              );
            }
          }}
        />
        <span className="live-log-match-count" aria-live="polite">
          {search ? `${matches.length ? currentMatch + 1 : 0} / ${matches.length}` : ''}
        </span>
        <div className="live-log-viewer-actions">
          <Button
            intent={autoScroll ? 'soft' : 'secondary'}
            aria-pressed={autoScroll}
            onClick={() => follow(!autoScroll)}
          >
            자동 스크롤 {autoScroll ? '켬' : '끔'}
          </Button>
          <Button
            intent={wrap ? 'soft' : 'secondary'}
            aria-pressed={wrap}
            onClick={() => setWrap((value) => !value)}
          >
            줄바꿈 {wrap ? '켬' : '끔'}
          </Button>
          <Button disabled={!text} onClick={() => void copy()}>
            전체 복사
          </Button>
          <Button disabled={!text} onClick={bottom}>
            맨 아래로
          </Button>
        </div>
      </Toolbar>
      {error && (
        <div className="live-log-error" role="alert">
          {error} {text && '마지막으로 수신한 내용을 유지합니다.'}
        </div>
      )}
      {notice && (
        <div className="live-log-notice" role="status">
          {notice}
        </div>
      )}
      <div className="live-log-console">
        {text ? (
          <LogOutput
            text={text}
            match={matches[currentMatch]}
            outputRef={output}
            wrap={wrap}
            onScroll={() => {
              const element = output.current;
              if (!element) {
                return;
              }
              const distance = element.scrollHeight - element.clientHeight - element.scrollTop;
              if (distance > 24 && following.current) {
                follow(false);
              } else if (distance <= 4 && !following.current && !search) {
                follow(true);
              }
            }}
          />
        ) : (
          <div className="live-log-empty" role="status">
            <strong>
              {!source
                ? '조회할 로그를 선택하세요.'
                : busy
                  ? '로그를 읽고 있습니다.'
                  : lastRead
                    ? '새 로그를 기다리고 있습니다.'
                    : '로그 조회를 시작하세요'}
            </strong>
            <p>
              {source
                ? '최근 로그와 이후 추가되는 내용을 표시합니다.'
                : '인스턴스와 사용 중인 로그 파일을 선택하세요.'}
            </p>
          </div>
        )}
        {!autoScroll && unread > 0 && (
          <div className="live-log-unread">
            <Button intent="primary" onClick={bottom}>
              새 로그 {unread.toLocaleString('ko-KR')}개 · 맨 아래로
            </Button>
          </div>
        )}
      </div>
      <footer className="live-log-footer">
        <span>최근 2,000줄까지 표시{source && ` · ${source.encoding}`}</span>
        <span className="live-log-copy-status" aria-live="polite">
          {copyStatus}
        </span>
        <span title={lastRead ? `마지막 정상 조회 ${formatTime(lastRead)}` : undefined}>
          {source && `조회 주기 ${source.poll_interval_seconds}초 · `}
          {retryAt > Date.now() && playing
            ? `재조회 대기 · ${formatTime(retryAt)} 이후`
            : lastChange
              ? `마지막 수신 ${formatTime(lastChange)}`
              : '아직 수신된 로그 없음'}
        </span>
      </footer>
    </Surface>
  );
}
