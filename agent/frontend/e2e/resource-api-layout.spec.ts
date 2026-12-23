import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

for (const theme of ['light','dark']) {
  test(`자원·API ${theme}: 시안 배치·상세·범위·원문·실행`, async ({ page, context }) => {
    test.setTimeout(120_000);
    const errors: string[]=[];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(v => localStorage.setItem('monitoring.theme',v),theme);
    await context.addCookies([{name:'XSRF-TOKEN',value:'ui-test',url:'http://127.0.0.1:5173'}]);
    const now=Date.now();
    const history=Array.from({length:10},(_,i)=>({sampled_at:new Date(now-(9-i)*60000).toISOString(),system_cpu_ratio:.54+i*.02,process_cpu_ratio:.18,heap_used_bytes:8.2*1024**3,heap_max_bytes:10*1024**3,physical_memory_used_bytes:10.2*1024**3,physical_memory_total_bytes:16*1024**3}));
    const latest={...history.at(-1),java_version:'21.0.2',central_received_at:new Date(now).toISOString(),non_heap_used_bytes:312*1024**2,thread_live_count:124,thread_peak_count:183,gc_count:41,gc_time_ms:2410,uptime_ms:86400000,pid:4216};
    const disks=[{path_id:'data',path_display:'/data',used_bytes:510*1024**3,total_bytes:1000*1024**3},{path_id:'logs',path_display:'/var/log',used_bytes:82*1024**3,total_bytes:100*1024**3}];
    let writes=0;
    const checks=Array.from({length:25},(_,i)=>({ project_id:'example',instance_id:'prod',instance_name:'API 서버 01',check_id:'check-'+i,name:`결제 승인 ${i}`,category:'API',direction:'EXTERNAL',status:i%3?'UP':'DOWN',duration_ms:i%3?42:1284,checked_at:new Date(now).toISOString(),result_code:'HTTP_503',monitoring_enabled:true,history:[],http:{method:'GET',url:'https://example.com/health',expected:'HTTP 200',status_code:503,response_bytes:45,response_headers:{'Content-Type':'application/json'},response_body:'{"status":"<script>literal</script>"}'}}));
    await page.route('**/api/v1/**',async route=>{
      const url=new URL(route.request().url());
      let json: object={items:[],total:0,page:0,size:200};
      if(url.pathname.endsWith('/session/me')) { json={username:'운영자',role:'ADMIN'}; }
      else if(url.pathname.endsWith('/projects')) { json={items:[{project_id:'example',display_name:'예시 프로젝트',enabled:true}],total:1}; }
      else if(url.pathname.endsWith('/instances')) { json={items:[{project_id:'example',instance_id:'prod',display_name:'API 서버 01',host_name:'api-node-01',poll_interval_seconds:15,enabled:true}],total:1}; }
      else if(url.pathname.endsWith('/resources')) { json={latest,history,disks,disk_history:disks.flatMap(d=>history.map(p=>({...p,...d}))),stale:false}; }
      else if(url.pathname.endsWith('/db-pools')) { json={items:[{pool_id:'primary',name:'primary',active:12,idle:10,max_size:24,waiters:2,max_wait_ms:430}],history:history.map(p=>({...p,pool_id:'primary',active:12,idle:10,max_size:24})),stale:false}; }
      else if(url.pathname.endsWith('/run')) { writes++;json={}; }
      else if(url.pathname.endsWith('/api-checks')) { const items=checks.filter(c=>(!url.searchParams.get('instance')||c.instance_id===url.searchParams.get('instance'))&&(!url.searchParams.get('status')||c.status===url.searchParams.get('status')));json={items,total:items.length,page:0,size:200}; }
      await route.fulfill({json});
    });
    await page.setViewportSize({width:1440,height:1180});
    await page.goto('/resources?project=example&instance=prod');
    await expect(page.getByRole('heading',{name:'자원 현황',exact:true})).toBeVisible();
    await expect(page.locator('.resource-summary-grid .ui-metric')).toHaveCount(5);
    await expect(page.locator('.resource-summary-grid .ui-title-icon')).toHaveCount(5);
    await expect(
      page.getByRole('navigation', { name: '자원 분류' }).getByRole('button', { name: '요약', exact: true }),
    ).toHaveAttribute('aria-current','page');
    await expect(page.getByRole('region',{name:'자원 조회 범위'}).getByText('프로젝트',{exact:true})).toHaveCount(0);
    mkdirSync('../../.run/resource-api',{recursive:true});
    const tabs=page.getByRole('navigation', {name:'자원 분류'});
    const cpu = tabs.getByRole('button',{name:'CPU',exact:true});
    await cpu.hover();
    await expect(cpu).toHaveCSS('box-shadow','none');
    await expect(cpu).toHaveCSS('border-width','0px');
    const highlight = theme === 'dark' ? 'rgb(41, 62, 84)' : 'rgb(234, 241, 251)';
    await expect(cpu).toHaveCSS('background-color', highlight);
    await expect(tabs.locator('[aria-current="page"]')).toHaveCSS('background-color', highlight);
    const metrics=await page.evaluate(()=>{const box=(s:string)=>{const r=document.querySelector(s)!.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};return {scope:box('.resource-scope'),tabs:box('.resource-tabs'),summary:box('.resource-summary-grid')};});
    writeFileSync(`../../.run/resource-api/metrics-${theme}.json`,JSON.stringify(metrics,null,2));
    const header = (await page.locator('.dashboard-top').boundingBox())!;
    expect(header.height).toBe(52);
    expect(metrics.scope.x).toBeCloseTo(header.x + 1440 * 0.0135, 1);
    expect(metrics.scope.width).toBe(metrics.summary.width);
    expect(metrics.summary.x).toBe(metrics.scope.x);
    expect(metrics.tabs.height).toBe(30);
    await expect(page.getByRole('progressbar',{name:'DB 연결 풀 사용률'})).toHaveAttribute('aria-valuenow','50');
    await expect(page.getByRole('combobox', { name: '조회 기간' })).toBeVisible();
    await expect(page.locator('.monitor-workspace-header')).toHaveCount(0);
    await expect(page.locator('.dashboard-top').getByRole('button', { name: '새로고침' })).toHaveCount(0);
    await expect(page.locator('.resource-summary-grid canvas')).toHaveCount(5);
    await page.screenshot({path:`../../.run/resource-api/resources-summary-${theme}.png`,fullPage:true,animations:'disabled'});
    for(const [tab,label] of [['cpu','CPU'],['memory','메모리'],['jvm','JVM'],['disk','디스크'],['db','DB']]) {
      await page.getByRole('navigation',{name:'자원 분류'}).getByRole('button',{name:label,exact:true}).click();
      await expect(page).toHaveURL(new RegExp('tab='+tab));
      await expect(page.locator('.resource-detail-chart')).toBeVisible();
      await expect(page.locator('.resource-detail-chart')).toHaveCSS('height', '420px');
      await expect(page.locator('.resource-detail-chart canvas')).toHaveCount(1);
      await page.screenshot({path:`../../.run/resource-api/resources-${tab}-${theme}.png`,fullPage:true,animations:'disabled'});
    }
    await page.getByRole('navigation',{name:'자원 분류'}).getByRole('button',{name:'JVM',exact:true}).click();
    await expect(page.getByText('21.0.2',{exact:true})).toBeVisible();
    await page.getByRole('navigation',{name:'자원 분류'}).getByRole('button',{name:'디스크',exact:true}).click();
    await page.getByRole('combobox',{name:'디스크 경로'}).click();
    await page.locator('.ant-select-item-option[title="/var/log"]').click();
    await expect(page).toHaveURL(/disk=logs/);
    await expect(page.locator('.resource-scope')).toHaveCSS('height', '44px');
    await page.getByRole('combobox', { name: '조회 기간' }).click();
    const periodSelect = page.locator('.resource-scope .dashboard-period .ant-select');
    const accent = theme === 'dark' ? 'rgb(166, 199, 238)' : 'rgb(36, 95, 166)';
    await expect(periodSelect).toHaveCSS('outline-color', accent);
    await page.locator('.ui-compact-menu:visible .ant-select-item-option[title="한 달"]').click();
    await expect(periodSelect).toHaveCSS('outline-color', accent);
    await page.getByRole('combobox', { name: '조회 기간' }).press('ArrowDown');
    await expect(periodSelect).toHaveCSS('outline-color', accent);
    await page.locator('.ui-compact-menu:visible .ant-select-item-option[title="최근 1시간"]').click();
    await expect(page).toHaveURL(/period=1h/);
    await expect(page).toHaveURL(/disk=logs/);
    await expect(page.locator('.resource-detail-chart canvas')).toHaveCount(1);
    for (const width of [390, 1024, 1920]) {
      await page.setViewportSize({width, height:900});
      await expect(page.getByRole('combobox', { name: '디스크 경로' })).toBeVisible();
      await expect(page.getByRole('combobox', { name: '조회 기간' })).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    await page.setViewportSize({width:1440,height:1180});
    await page.goto('/projects/example?instance=prod&tab=db');
    await expect(page).toHaveURL(/\/resources\?/);
    await expect(page.locator('.resource-detail-chart')).toBeVisible();
    await page.getByRole('menu',{name:'주 메뉴',exact:true}).getByRole('link',{name:'점검 현황',exact:true}).click();
    const table=page.getByRole('table',{name:'점검 목록'});
    await expect(table.locator('tbody tr[aria-selected]')).toHaveCount(20);
    await expect(page.locator('.api-tools .ui-tab[aria-pressed="true"]')).toHaveCSS('background-color', highlight);
    const currentPage = page.locator('.ui-pagination [aria-current="page"]');
    await expect(currentPage).toHaveCSS('background-color', highlight);
    await expect(table.locator('tbody tr[aria-selected]').nth(6)).toBeInViewport({ratio: 0.99});
    await table.getByRole('button',{name:'결제 승인 0',exact:true}).click();
    const detail=page.getByRole('region',{name:'점검 상세',exact:true});
    await expect(detail).toBeVisible();
    await expect(detail.getByLabel('응답 본문',{exact:true})).toContainText('<script>literal</script>');
    expect(await detail.locator('script').count()).toBe(0);
    await page.screenshot({path:`../../.run/resource-api/api-detail-${theme}.png`,fullPage:true,animations:'disabled'});
    const apiMetrics=await page.evaluate(()=>{const box=(s:string)=>{const r=document.querySelector(s)!.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};return {list:box('.api-list-panel'),detail:box('.api-detail-panel')};});
    expect(apiMetrics.detail.x).toBeGreaterThanOrEqual(apiMetrics.list.x+apiMetrics.list.width);
    expect(apiMetrics.detail.y).toBeCloseTo(apiMetrics.list.y,1);
    await expect(table.locator('.check-label').first()).toHaveText('결제 승인 0GET');
    await expect(table.locator('.check-type-icon svg').first()).toHaveCSS('width','16px');
    await detail.getByRole('button',{name:'실행',exact:true}).click();
    await expect.poll(()=>writes).toBe(1);
    await page.getByRole('navigation',{name:'점검 페이지 이동'}).getByRole('button',{name:'2 페이지',exact:true}).click();
    await expect(table.locator('tbody tr[aria-selected]')).toHaveCount(5);
    await expect(currentPage).toHaveCSS('background-color', highlight);
    await page.getByRole('navigation',{name:'점검 결과'}).getByRole('button',{name:/실패/}).click();
    await expect(table.locator('tbody tr[aria-selected]')).toHaveCount(9);
    await expect(page.getByRole('navigation',{name:'점검 페이지 이동'})).toHaveCount(0);
    for(const width of [1920,1024,390]) {
      await page.setViewportSize({width,height:1000});
      await page.goto('/resources?project=example&instance=prod&tab=db');
      await expect(page.locator('.resource-detail-chart')).toBeVisible();
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await page.screenshot({path:`../../.run/resource-api/resource-${width}-${theme}.png`,fullPage:true,animations:'disabled'});
      await page.goto('/api-monitoring?project=example&instance=prod&check=check-0');
      await expect(page.getByRole('region',{name:'점검 상세',exact:true})).toBeVisible();
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await page.screenshot({path:`../../.run/resource-api/api-${width}-${theme}.png`,fullPage:true,animations:'disabled'});
    }
    expect(errors).toEqual([]);
  });
}
