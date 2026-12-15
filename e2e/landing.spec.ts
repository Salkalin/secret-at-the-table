import { test, expect } from '@playwright/test';

// В тестах не ждём внешние CDN (шрифты/Font Awesome): на площадках без
// интернета они могут блокировать загрузку страницы.
test.beforeEach(async ({ context }) => {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route =>
    route.abort()
  );
});

test('лендинг показывает форму партнёра и отправляет заявку', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });

  await expect(page.getByText('Интерактивный детектив для компании')).toBeVisible();
  await expect(page.getByText('Стать партнёром')).toBeVisible();

  await page.getByPlaceholder('«Гранат», Москва').fill('E2E Ресторан');
  await page.getByPlaceholder('+7 900 000-00-00').fill('+7 999 123-45-67');
  await page.getByRole('button', { name: 'Отправить заявку' }).click();

  await expect(page.getByText('Заявка принята')).toBeVisible();
});

test('вход админа открывает админ-панель', async ({ page }) => {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) throw new Error('ADMIN_EMAIL/ADMIN_PASSWORD are required for e2e');

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Войти' }).click();
  await page.getByPlaceholder('you@mail.ru').fill(email);
  await page.getByPlaceholder('••••••••').fill(password);
  await page.locator('form').getByRole('button', { name: 'Войти' }).click();

  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { name: 'Админ-панель' })).toBeVisible();

  // Понятная ошибка при попытке создать ведущего с занятым email.
  await page.getByPlaceholder('Email').first().fill(email);
  await page.getByPlaceholder('Пароль').first().fill('test-pass-123');
  await page.getByRole('button', { name: 'Создать', exact: true }).click();
  await expect(
    page.getByText('Этот email уже занят аккаунтом администратора')
  ).toBeVisible();
});
