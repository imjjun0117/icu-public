// 화면 조회 중에만 증분 로그를 읽고 검색·스크롤 상태를 분리
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  SearchOutlined,
  BarChartOutlined,
  CodeOutlined,
  TableOutlined,
  CloseOutlined,
  FullscreenOutlined,
  FullscreenExitOutlined,
  CopyOutlined,
  VerticalAlignBottomOutlined,
  UpOutlined,
  DownOutlined,
  PauseOutlined,
  PlayCircleOutlined,
  BarsOutlined,
  FileSearchOutlined,
} from '@ant-design/icons';
import { readLog, type LogSource } from '../../api';
import { Button, Input, Surface, Toolbar } from '../ui';
import LogOutput from './LogOutput';
import { emptyBuffer, receiveLog, parseLogs, findLogMatches } from './logEntries';
import LogTrend, { formatTime } from './LogTrend';
import { Modal, type InputRef } from 'antd';
import { messages } from './logMessages';

export default function LogViewer({
  projectId,
  instanceId,
  source,
  instanceName,
  children,
  recent,
  onRead,
  terminal,
  setTerminal,
}: {
  projectId: string;
  instanceId: string;
  source?: LogSource;
  instanceName: string;
  children: ReactNode;
  recent: ReactNode[] | undefined;
  onRead: (id: number) => void;
  terminal: boolean;
  setTerminal: (value: boolean) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const [visible, setVisible] = useState(document.visibilityState !== 'hidden');
  const [buffer, setBuffer] = useState(emptyBuffer);
  const { text } = buffer;
  const [color, setColor] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [trends, setTrends] = useState({ terminal: false, table: true });
  const mode = terminal ? 'terminal' : 'table';
  const [selected, setSelected] = useState<number>();
  const [level, setLevel] = useState('');
  const [batch, setBatch] = useState<number>();
  const remember = useEffectEvent(onRead);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [retryAt, setRetryAt] = useState(0);
  const [lastRead, setLastRead] = useState<number>();
  const [lastChange, setLastChange] = useState<number>();
  const [unreadFrom, setUnreadFrom] = useState<number>();
  const [search, setSearch] = useState('');
  const [matchIndex, setMatchIndex] = useState(0);
  const [wrap, setWrap] = useState(true);
  const [copyStatus, setCopyStatus] = useState('');
  useEffect(() => {
    if (!copyStatus) return;
    const timer = setTimeout(() => setCopyStatus(''), 3000);
    return () => clearTimeout(timer);
  }, [copyStatus]);
  const following = useRef(true);
  const canRead = Boolean(source?.enabled);
  const cursor = useRef<string | undefined>(undefined);
  const output = useRef<HTMLDivElement>(null);
  const searchInput = useRef<InputRef>(null);
  const returnToTable = useRef<{
    id: number;
    level: string;
    batch?: number;
    search: string;
    matchIndex: number;
    offset: number;
  }>(undefined);
  const anchor = useRef<number>(undefined);
  const reading = useRef<{ id: number; offset: number }>(undefined);
  // 앞쪽 행이 버퍼에서 빠져도 현재 읽는 행을 같은 높이에 둔다.
  const saveReadingPosition = useEffectEvent(() => {
    const element = output.current;
    if (!element || following.current) return;
    const top = element.scrollTop;
    const active = element.querySelector<HTMLElement>('.log-selected');
    const row =
      active && active.offsetTop >= top && active.offsetTop < top + element.clientHeight
        ? active
        : Array.from(element.querySelectorAll<HTMLElement>('[data-entry]')).find(
            (item) => item.offsetTop + item.offsetHeight > top + (terminal ? 0 : 34),
          );
    if (row) reading.current = { id: Number(row.dataset.entry), offset: row.offsetTop - top };
  });
  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (
        event.key !== '/' ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing ||
        event.defaultPrevented ||
        (event.target instanceof Element &&
          event.target.closest('input,textarea,select,[contenteditable="true"]')) ||
        (!expanded && event.target instanceof Element && event.target.closest('[role="dialog"]'))
      )
        return;
      if (!searchInput.current?.input || searchInput.current.input.disabled) return;
      event.preventDefault();
      searchInput.current.focus({ cursor: 'all' });
    };
    document.addEventListener('keydown', focusSearch);
    return () => document.removeEventListener('keydown', focusSearch);
  }, [expanded]);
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
        if (!hadCursor) remember(activeSource.log_id);

        if (result.text.length > 0) {
          setLastChange(readAt);
        }
        setError('');
        cursor.current = result.cursor;
        if (result.reset) {
          returnToTable.current = undefined;
          setSelected(undefined);
          setBatch(undefined);
          setMatchIndex(0);
          setUnreadFrom(undefined);
          anchor.current = undefined;
          reading.current = undefined;
        } else if (result.text) {
          saveReadingPosition();
        }
        setBuffer((previous) => receiveLog(previous, result.text, result.reset, readAt));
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
  }, [
    playing,
    visible,
    source?.enabled,
    source?.poll_interval_seconds,
    projectId,
    instanceId,
    source?.log_id,
    retryAt,
  ]);
  const entries = useMemo(() => parseLogs(buffer), [buffer]);
  const counts = useMemo(() => {
    const totals = new Map<string, number>();
    for (const entry of entries) {
      const name = entry.level || '기타';
      totals.set(name, (totals.get(name) ?? 0) + 1);
    }
    return totals;
  }, [entries]);
  const activeBatch = buffer.batches.find((item) => item.start === batch);
  const filtered = useMemo(
    () =>
      entries.filter(
        (row) =>
          (!level || (row.level || '기타') === level) &&
          (!activeBatch || row.batch === activeBatch.start),
      ),
    [entries, level, activeBatch],
  );
  const matches = useMemo(() => findLogMatches(filtered, search), [filtered, search]);
  const rows = useMemo(() => {
    if (!search) return filtered;
    const ids = new Set(matches.map((match) => match.id));
    return filtered.filter((row) => ids.has(row.id));
  }, [filtered, matches, search]);
  const partial = rows.length !== entries.length;
  const unread = unreadFrom === undefined ? 0 : rows.filter((row) => row.id >= unreadFrom).length;
  const selectedIndex = rows.findIndex((row) => row.id === selected);
  const entry = rows[selectedIndex];
  const currentMatch = Math.min(matchIndex, Math.max(0, matches.length - 1));
  const hit = matches[currentMatch];
  const jump = (id?: number) => {
    const element = output.current;
    if (!element || id === undefined) return;
    const row = element.querySelector<HTMLElement>('[data-entry="' + id + '"]');
    if (row)
      element.scrollTop =
        row.offsetTop - Math.max(terminal ? 0 : 34, (element.clientHeight - row.offsetHeight) / 2);
  };
  useLayoutEffect(() => {
    const element = output.current;
    if (!element) return;
    if (autoScroll) element.scrollTop = element.scrollHeight;
    else if (anchor.current !== undefined) {
      jump(anchor.current);
      anchor.current = undefined;
    } else if (reading.current) {
      const { id, offset } = reading.current;
      const row = element.querySelector<HTMLElement>('[data-entry="' + id + '"]');
      if (row) {
        const visibleOffset = Math.min(
          offset,
          Math.max(0, element.clientHeight - row.offsetHeight),
        );
        element.scrollTop = row.offsetTop - visibleOffset;
      } else element.scrollTop = 0;
    }
    reading.current = undefined;
  }, [rows, autoScroll, terminal, expanded, wrap, trends, selected, unread]);
  useLayoutEffect(() => {
    if (hit && !following.current && (!entry || terminal)) {
      jump(hit.id);
      output.current
        ?.querySelector('mark')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [hit?.id, hit?.start, search]);
  const follow = useCallback(
    (enabled: boolean) => {
      following.current = enabled;
      setAutoScroll(enabled);
      setUnreadFrom((previous) => (enabled ? undefined : (previous ?? buffer.start + text.length)));
    },
    [buffer.start, text.length],
  );
  const selectRow = useCallback(
    (id: number) => {
      follow(false);
      if (!terminal && id !== selected) anchor.current = id;
      if (matches.length && id !== hit?.id) {
        const index = matches.findIndex((match) => match.id === id);
        if (index >= 0) setMatchIndex(index);
      }
      setSelected(id);
    },
    [follow, terminal, selected, matches, hit?.id],
  );
  const handleScroll = useCallback(() => {
    const element = output.current;
    if (
      element &&
      element.scrollHeight - element.clientHeight - element.scrollTop > 24 &&
      following.current
    )
      follow(false);
  }, [follow]);
  const rememberPosition = () => {
    const element = output.current;
    if (element && !following.current) {
      const first = Array.from(element.querySelectorAll<HTMLElement>('[data-entry]')).find(
        (row) => row.offsetTop + row.offsetHeight > element.scrollTop + element.clientHeight / 2,
      );
      anchor.current = entry?.id ?? hit?.id ?? (first ? Number(first.dataset.entry) : undefined);
    }
  };
  const changeMode = (raw: boolean, context = false) => {
    if (raw === terminal) return;
    rememberPosition();
    const saved = returnToTable.current;
    returnToTable.current = undefined;
    if (context && entry) {
      const element = output.current;
      const row = element?.querySelector<HTMLElement>('.log-selected');
      returnToTable.current = {
        id: entry.id,
        level,
        batch: activeBatch?.start,
        search,
        matchIndex: currentMatch,
        offset: element && row ? row.offsetTop - element.scrollTop : 34,
      };
      setLevel('');
      setBatch(undefined);
      setSearch('');
      setMatchIndex(0);
    } else if (!raw && saved && saved.id === entry?.id) {
      setLevel(saved.level);
      setBatch(saved.batch);
      setSearch(saved.search);
      setMatchIndex(saved.matchIndex);
      anchor.current = undefined;
      reading.current = saved;
    }
    setTerminal(raw);
  };
  const filter = (name: string, start?: number) => {
    returnToTable.current = undefined;
    setSelected(undefined);
    setMatchIndex(0);
    setBatch(start);
    setLevel(name);
    setCopyStatus('');
    follow(!search && start === undefined);
  };
  const bottom = () => {
    returnToTable.current = undefined;
    setSelected(undefined);
    setBatch(undefined);
    follow(true);
    if (output.current) {
      output.current.scrollTop = output.current.scrollHeight;
    }
  };
  const changeSearch = (value: string) => {
    returnToTable.current = undefined;
    setSearch(value);
    setMatchIndex(0);
    setSelected(undefined);
    follow(false);
  };
  const moveMatch = (step: number) => {
    if (!matches.length) return;
    follow(false);
    const index = (currentMatch + step + matches.length) % matches.length;
    setMatchIndex(index);
    if (entry) {
      anchor.current = matches[index].id;
      setSelected(matches[index].id);
    } else if (index === currentMatch) jump(hit.id);
  };
  const copy = async (raw: string) => {
    try {
      if (!navigator.clipboard) {
        setCopyStatus('이 브라우저에서는 복사를 지원하지 않습니다.');
        return;
      }
      await navigator.clipboard.writeText(raw);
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
  const viewer = (
    <>
      <header
        className="ui-surface live-log-viewer-header live-log-scope"
        aria-label="로그 조회 범위"
      >
        {!expanded && children}
        <div className="live-log-file">
          {expanded && <h2>{source?.name ?? '로그 파일'}</h2>}
          <p title={source?.path}>
            {expanded && instanceName + ' · '}
            {source?.path}
          </p>
        </div>
        <span
          role="status"
          aria-label="로그 조회 상태"
          className={'live-log-status live-log-status--' + state}
          title={busy ? '로그를 읽고 있습니다.' : undefined}
        >
          {label}
        </span>
        <Button
          intent="soft"
          icon={
            playing ? (
              <PauseOutlined aria-hidden="true" />
            ) : (
              <PlayCircleOutlined aria-hidden="true" />
            )
          }
          disabled={!canRead}
          onClick={() => setPlaying((current) => !current)}
        >
          {toggleLabel}
        </Button>
      </header>
      <Surface
        className={
          'live-log-viewer ' +
          (terminal ? 'is-terminal' : 'is-table') +
          (expanded ? ' is-expanded' : '')
        }
        bodyClassName="live-log-viewer-body"
        aria-label={source?.name ?? '실시간 로그'}
      >
        {text && (
          <>
            <div className="log-mode-bar">
              <div className="log-mode" role="group" aria-label="로그 보기 방식">
                <button type="button" aria-pressed={!terminal} onClick={() => changeMode(false)}>
                  <TableOutlined aria-hidden="true" />표 보기
                </button>
                <button type="button" aria-pressed={terminal} onClick={() => changeMode(true)}>
                  <CodeOutlined aria-hidden="true" />
                  터미널
                </button>
              </div>
              <div className="log-filters" role="group" aria-label="로그 레벨">
                {['', 'INFO', 'WARN', 'ERROR', 'FATAL', 'DEBUG', 'TRACE', '기타']
                  .filter((name) => !name || counts.has(name) || level === name)
                  .map((name) => (
                    <button
                      key={name}
                      type="button"
                      data-level={name}
                      aria-pressed={level === name}
                      onClick={() => filter(name, activeBatch?.start)}
                    >
                      {name || '전체'} <b>{name ? (counts.get(name) ?? 0) : entries.length}</b>
                    </button>
                  ))}
              </div>
              <span className="log-trend-label">최근 {buffer.batches.length}회 수신</span>
              {activeBatch && (
                <button type="button" className="log-clear" onClick={() => filter(level)}>
                  {formatTime(activeBatch.time)} 수신 해제 <CloseOutlined aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                className="log-chart-button"
                disabled={!text}
                aria-expanded={!!text && trends[mode]}
                onClick={() => setTrends({ ...trends, [mode]: !trends[mode] })}
              >
                <BarChartOutlined aria-hidden="true" />
                수신 추이{' '}
                {text && trends[mode] ? (
                  <UpOutlined aria-hidden="true" />
                ) : (
                  <DownOutlined aria-hidden="true" />
                )}
              </button>
            </div>
            {text && trends[mode] && (
              <LogTrend
                entries={entries}
                batches={buffer.batches}
                selected={activeBatch?.start}
                onSelect={(start) => filter(level, start)}
              />
            )}
            <Toolbar className="live-log-viewer-tools" aria-label="로그 도구 모음">
              <Input
                ref={searchInput}
                className="live-log-search"
                aria-label="로그 내용 검색"
                placeholder="수신 로그 검색"
                prefix={<SearchOutlined aria-hidden="true" />}
                allowClear
                value={search}
                disabled={!text}
                title="/ 검색 · Enter 다음 결과 · Shift+Enter 이전 결과"
                aria-keyshortcuts="/"
                suffix={
                  search ? (
                    <>
                      <span className="live-log-match-count" aria-live="polite">
                        {(hit ? currentMatch + 1 : 0) + ' / ' + matches.length}
                      </span>
                      <button
                        type="button"
                        aria-label="이전 검색 결과"
                        disabled={!hit}
                        onClick={() => moveMatch(-1)}
                      >
                        <UpOutlined aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label="다음 검색 결과"
                        disabled={!hit}
                        onClick={() => moveMatch(1)}
                      >
                        <DownOutlined aria-hidden="true" />
                      </button>
                    </>
                  ) : (
                    <kbd>/</kbd>
                  )
                }
                onChange={(event) => changeSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && search && !event.nativeEvent.isComposing) {
                    event.stopPropagation();
                    changeSearch('');
                  }
                  if (event.key === 'Enter' && matches.length && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    moveMatch(event.shiftKey ? -1 : 1);
                  }
                }}
              />
              <div className="live-log-viewer-actions">
                {terminal && (
                  <button
                    type="button"
                    className="log-toggle"
                    aria-pressed={color}
                    onClick={() => setColor(!color)}
                  >
                    색상 강조
                  </button>
                )}
                <button
                  type="button"
                  className="log-toggle"
                  aria-pressed={autoScroll}
                  onClick={() => (autoScroll ? follow(false) : bottom())}
                >
                  자동 스크롤
                </button>
                <button
                  type="button"
                  className="log-toggle"
                  aria-pressed={wrap}
                  onClick={() => setWrap(!wrap)}
                >
                  줄바꿈
                </button>
                <button
                  type="button"
                  disabled={!rows.length}
                  onClick={() => void copy(partial ? rows.map((row) => row.raw).join('') : text)}
                >
                  <CopyOutlined aria-hidden="true" />
                  {partial ? '결과 복사' : '전체 복사'}
                </button>
                <button type="button" disabled={!text} onClick={bottom}>
                  <VerticalAlignBottomOutlined aria-hidden="true" />맨 아래로
                </button>
                <button
                  type="button"
                  aria-label={expanded ? '전체 화면 닫기' : '전체 화면'}
                  onClick={() => {
                    rememberPosition();
                    setExpanded(!expanded);
                  }}
                >
                  {expanded ? (
                    <FullscreenExitOutlined aria-hidden="true" />
                  ) : (
                    <FullscreenOutlined aria-hidden="true" />
                  )}
                </button>
              </div>
            </Toolbar>
          </>
        )}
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
            <div className="log-workspace">
              <LogOutput
                entries={rows}
                terminal={terminal}
                color={color}
                selected={selected}
                onSelect={selectRow}
                match={hit}
                outputRef={output}
                wrap={wrap}
                onScroll={handleScroll}
                onReset={() => {
                  setSearch('');
                  filter('');
                  follow(true);
                }}
              />
              {!terminal && entry && (
                <section className="log-detail" aria-label="로그 상세">
                  <div className="log-detail-heading">
                    <h3>
                      로그 상세 <small>#{entry.number}</small>
                    </h3>
                    {[-1, 1].map((step) => (
                      <button
                        type="button"
                        key={step}
                        aria-label={step < 0 ? '이전 로그' : '다음 로그'}
                        disabled={!rows[selectedIndex + step]}
                        onClick={() => {
                          const id = rows[selectedIndex + step].id;
                          selectRow(id);
                        }}
                      >
                        {step < 0 ? (
                          <UpOutlined aria-hidden="true" />
                        ) : (
                          <DownOutlined aria-hidden="true" />
                        )}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-label="상세 닫기"
                      onClick={() => {
                        anchor.current = selected;
                        setSelected(undefined);
                      }}
                    >
                      <CloseOutlined aria-hidden="true" />
                    </button>
                  </div>
                  <div className="log-detail-title" data-level={entry.level}>
                    <b className="log-severity">{entry.level || '기타'}</b>
                    {entry.logger}
                  </div>
                  <dl>
                    <dt>시각</dt>
                    <dd>{entry.stamp || '—'}</dd>
                    <dt>인스턴스</dt>
                    <dd>{instanceName}</dd>
                    <dt>스레드</dt>
                    <dd>{entry.thread || '—'}</dd>
                    <dt>파일</dt>
                    <dd>{source?.path.split(/[\\/]/).pop()}</dd>
                  </dl>
                  <div className="log-detail-heading">
                    <h3>로그 원문</h3>
                    <button type="button" onClick={() => void copy(entry.raw)}>
                      <CopyOutlined aria-hidden="true" />
                      원문 복사
                    </button>
                  </div>
                  <pre>{entry.raw.split('\n', 1)[0]}</pre>
                  {entry.raw.trimEnd().includes('\n') && (
                    <>
                      <h3>스택 트레이스</h3>
                      <pre>{entry.raw.slice(entry.raw.indexOf('\n') + 1).trimEnd()}</pre>
                    </>
                  )}
                  <Button intent="soft" onClick={() => changeMode(true)}>
                    <CodeOutlined aria-hidden="true" />
                    터미널에서 보기
                  </Button>
                  <Button onClick={() => changeMode(true, true)}>
                    <BarsOutlined aria-hidden="true" />
                    앞뒤 원문 보기
                  </Button>
                </section>
              )}
            </div>
          ) : (
            <div className="live-log-empty" role="status">
              <FileSearchOutlined aria-hidden="true" />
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
              {!lastRead && !playing && !!recent?.length && (
                <div className="log-recent">최근 조회{recent}</div>
              )}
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
          <span>
            {text &&
              rows.length.toLocaleString() + ' / ' + entries.length.toLocaleString() + '건 · '}
            최근 2,000줄까지 표시{source && ' · ' + source.encoding}
          </span>
          <span className="live-log-copy-status" aria-live="polite">
            {copyStatus}
          </span>
          <span title={lastRead ? '마지막 정상 조회 ' + formatTime(lastRead) : undefined}>
            {source && '조회 주기 ' + source.poll_interval_seconds + '초 · '}
            {retryAt > Date.now() && playing
              ? '재조회 대기 · ' + formatTime(retryAt) + ' 이후'
              : lastChange
                ? '마지막 수신 ' + formatTime(lastChange)
                : '아직 수신된 로그 없음'}
          </span>
        </footer>
      </Surface>
    </>
  );
  return expanded ? (
    <Modal
      open
      centered
      getContainer={false}
      width="100vw"
      title="실시간 로그 전체 화면"
      className="log-fullscreen"
      closable={false}
      footer={null}
      transitionName=""
      maskTransitionName=""
      styles={{
        container: { padding: 0 },
        header: { position: 'absolute', clipPath: 'inset(50%)' },
      }}
      onCancel={() => {
        rememberPosition();
        setExpanded(false);
      }}
    >
      {viewer}
    </Modal>
  ) : (
    viewer
  );
}
