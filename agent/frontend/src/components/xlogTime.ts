// 목록·상세에서 같은 한국어 24시간 표기 사용
export function formatRequestTime(startedAt: number) {
  return new Date(startedAt).toLocaleTimeString('ko-KR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
}

export function formatRequestDateTime(startedAt: number) {
  return `${new Date(startedAt).toLocaleDateString('ko-KR')} ${formatRequestTime(startedAt)}`;
}
