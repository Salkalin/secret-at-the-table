import { test, expect } from '@playwright/test';

test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route =>
    route.abort()
  );
});

async function newCtx(browser: import('@playwright/test').Browser) {
  const ctx = await browser.newContext();
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route =>
    route.abort()
  );
  return ctx;
}

test('ведущий создаёт сессию, игрок входит по ссылке и переживает перезагрузку', async ({
  browser,
  request
}) => {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) throw new Error('ADMIN_EMAIL/ADMIN_PASSWORD are required for e2e');

  const login = await request.post('/api/login', { data: { email, password } });
  expect(login.ok(), await login.text()).toBeTruthy();

  const created = await request.post('/api/host/sessions', {
    data: { scenarioId: 'dinner' }
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { code, hostKey, joinKey } = await created.json();
  expect(hostKey).toBeTruthy();
  expect(joinKey).toBeTruthy();

  const hostCtx = await newCtx(browser);
  const hostPage = await hostCtx.newPage();
  await hostPage.goto(`/screen/${code}#k=${encodeURIComponent(hostKey)}`, {
    waitUntil: 'domcontentloaded'
  });
  await expect(hostPage.getByRole('heading', { name: 'Сканируйте QR' })).toBeVisible();

  const playerCtx = await newCtx(browser);
  const playerPage = await playerCtx.newPage();
  await playerPage.goto(`/play/${code}?j=${encodeURIComponent(joinKey)}`, {
    waitUntil: 'domcontentloaded'
  });
  await expect(playerPage.getByText('Подключение к игре')).toBeVisible();

  await playerPage.locator('input[type="text"]').fill('Стол E2E');
  await playerPage.getByRole('button', { name: 'Создать стол' }).click();

  await expect(playerPage.getByText('Ждём старт')).toBeVisible();
  await expect(playerPage.getByText('Вы капитан команды')).toBeVisible();
  await expect(hostPage.getByText('Стол E2E').first()).toBeVisible();

  // После перезагрузки телефон должен восстановить команду по playerToken.
  await playerPage.reload();
  await expect(playerPage.getByText('Подключение к игре')).toBeHidden();
  await expect(playerPage.getByText('Ждём старт')).toBeVisible();
  await expect(playerPage.getByText('Вы капитан команды')).toBeVisible();

  // Попытка второго игрока занять тот же ник должна быть отклонена.
  const secondCtx = await newCtx(browser);
  const secondPage = await secondCtx.newPage();
  await secondPage.goto(`/play/${code}?j=${encodeURIComponent(joinKey)}`, {
    waitUntil: 'domcontentloaded'
  });
  await secondPage.locator('input[type="text"]').fill('Стол E2E');
  await secondPage.getByRole('button', { name: 'Создать стол' }).click();
  await expect(secondPage.getByText('Это имя уже занято за столом')).toBeVisible();

  await hostCtx.close();
  await playerCtx.close();
  await secondCtx.close();
});
