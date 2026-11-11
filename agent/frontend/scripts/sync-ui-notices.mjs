import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// 차트 표시의 TailAdmin 계보를 배포물에서도 고지한다.
const output = resolve('public/assets');
mkdirSync(output, { recursive: true });
copyFileSync(resolve('THIRD_PARTY_NOTICES.md'), resolve(output, 'THIRD_PARTY_NOTICES.txt'));

// 시안과 같은 Pretendard를 외부 요청 없이 제공
const fonts = resolve(output, 'fonts');
rmSync(fonts, { recursive: true, force: true });
mkdirSync(fonts, { recursive: true });
for (const name of ['PretendardVariable.woff2', 'Pretendard-LICENSE.txt', 'JetBrainsMono-Regular.woff2', 'JetBrainsMono-LICENSE.txt']) {
  copyFileSync(resolve('fonts', name), resolve(fonts, name));
}
writeFileSync(resolve(fonts, 'fonts.css'), `@font-face {
  font-family: 'Pretendard Variable';
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src: url('./PretendardVariable.woff2') format('woff2');
}
@font-face {
  font-family: 'JetBrains Mono';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url('./JetBrainsMono-Regular.woff2') format('woff2');
}
`);
