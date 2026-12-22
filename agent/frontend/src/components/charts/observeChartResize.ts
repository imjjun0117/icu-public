// 폭 전환 중 매 프레임 다시 그리지 않고 크기가 안정된 뒤 한 번 반영
export function observeChartResize(
  element: HTMLElement,
  resize: () => void,
  onResizing?: (pending: boolean) => void,
) {
  let timer: number | undefined;
  const observer = new ResizeObserver(() => {
    onResizing?.(true);
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      try {
        resize();
      } finally {
        onResizing?.(false);
      }
    }, 80);
  });
  observer.observe(element);
  return () => {
    observer.disconnect();
    window.clearTimeout(timer);
    onResizing?.(false);
  };
}
