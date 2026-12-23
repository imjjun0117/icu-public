import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import { DefaultService, XlogSettings } from '../../generated';
import XlogSettingsDialog from './XlogSettingsDialog';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function show(editable = true, requestPath?: string, support = XlogSettings.support.SUPPORTED) {
  vi.spyOn(DefaultService, 'getXlogSettings').mockResolvedValue({
    enabled: true,
    support,
    exclusions: [],
    keep_errors: false,
  });
  const save = vi.spyOn(DefaultService, 'saveXlogSettings').mockResolvedValue({ enabled: true });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <XlogSettingsDialog
        project="sample"
        instance="dev"
        editable={editable}
        requestPath={requestPath}
        onClose={vi.fn()}
      />
    </QueryClientProvider>,
  );
  return save;
}

test('패턴을 여러 줄 붙여넣고 중복 제거 후 전체 제외를 확인한다', async () => {
  const save = show();
  const input = await screen.findByLabelText('제외 패턴 입력');
  fireEvent.paste(input, { clipboardData: { getData: () => '*.css\n/res/*\n*.css' } });
  expect(screen.getAllByText('*.css')).toHaveLength(1);
  fireEvent.click(screen.getByLabelText('/res/* 삭제'));
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.change(input, { target: { value: '*' } });
  fireEvent.click(screen.getByText('저장'));
  expect(screen.getByText(/오류만 수집합니다/)).toBeVisible();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('돌아가기'));
  fireEvent.click(screen.getByText('저장'));
  fireEvent.click(screen.getByText('제외하고 저장'));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({
      projectId: 'sample',
      instanceId: 'dev',
      requestBody: { enabled: true, exclusions: ['*.css', '*'], keep_errors: true },
    }),
  );
});

test('요청 상세에서 폴더 선택 후 검토하고 저장한다', async () => {
  const save = show(true, '/res/js/main.js');
  fireEvent.click(await screen.findByText('하위 경로'));
  fireEvent.click(screen.getByText('설정에서 확인'));
  expect(screen.getByText('/res/js/*')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('기본 패턴 불러오기'));
  expect(screen.getByText('*.woff2')).toBeVisible();
  fireEvent.change(screen.getByLabelText('제외 패턴 입력'), {
    target: { value: '/test?key=something' },
  });
  fireEvent.click(screen.getByText('저장'));
  expect(screen.getByRole('alert')).toBeVisible();
  expect(save).not.toHaveBeenCalled();
});

test('파일명에 쉼표가 들어간 요청도 한 경로로 등록한다', async () => {
  show(true, '/vod/CA-600,%20Maintenance.mp4');
  fireEvent.click(await screen.findByText('설정에서 확인'));
  expect(screen.getByLabelText('/vod/CA-600,%20Maintenance.mp4 삭제')).toBeVisible();
});

test('루트 파일에서는 전체 경로로 넓히지 않는다', async () => {
  show(true, '/main.js');
  expect(await screen.findByText('같은 확장자')).toBeVisible();
  expect(screen.queryByText('하위 경로')).toBeNull();
});

test('조회 전용은 저장하거나 수정할 수 없다', async () => {
  show(false);
  expect(await screen.findByRole('switch')).toBeDisabled();
  expect(screen.queryByText('저장')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('구버전은 수집 스위치만 변경한다', async () => {
  const save = show(true, undefined, XlogSettings.support.LEGACY);
  expect(await screen.findByText(/Collector 업데이트 필요/)).toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('switch'));
  fireEvent.click(screen.getByText('저장'));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({
      projectId: 'sample',
      instanceId: 'dev',
      requestBody: { enabled: false },
    }),
  );
});
