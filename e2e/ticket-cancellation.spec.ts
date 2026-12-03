import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import pg from 'pg';

test('a buyer confirms cancellation in My tickets and the QR code disappears', async ({ page }) => {
  const email = `cancellation-${randomUUID()}@example.com`;
  await page.goto('/register');
  await page.getByLabel('Name').fill('Cancellation Test');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/');

  // A zero-price ticket lets the real worker finish the cancellation without Stripe.
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const orderId = randomUUID();
  try {
    await db.query('BEGIN');
    const {
      rows: [fixture],
    } = await db.query<{ userId: string; eventId: string; seatId: string }>(
      `SELECT u.id AS "userId", e.id AS "eventId", s.id AS "seatId"
       FROM "User" u, "Event" e
       JOIN "Section" sec ON sec."venueId" = e."venueId" AND sec."eventId" IS NULL
       JOIN "Seat" s ON s."sectionId" = sec.id
       WHERE u.email = $1 AND e.slug = 'jazz-by-the-bay'
         AND NOT EXISTS (SELECT 1 FROM "SeatReservation" r WHERE r."eventId" = e.id AND r."seatId" = s.id)
       LIMIT 1`,
      [email],
    );
    await db.query(
      `INSERT INTO "Order" (id, "userId", "eventId", "totalCents", currency, "paymentRef")
       VALUES ($1, $2, $3, 0, 'SGD', $4)`,
      [orderId, fixture.userId, fixture.eventId, `pay_e2e_${orderId}`],
    );
    await db.query(
      `INSERT INTO "SeatReservation" (id, "eventId", "seatId", "userId", status)
       VALUES ($1, $2, $3, $4, 'SOLD')`,
      [randomUUID(), fixture.eventId, fixture.seatId, fixture.userId],
    );
    await db.query(
      `INSERT INTO "Ticket" (id, "orderId", "eventId", "seatId", "tierName", "priceCents")
       VALUES ($1, $2, $3, $4, 'Test admission', 0)`,
      [randomUUID(), orderId, fixture.eventId, fixture.seatId],
    );
    await db.query('COMMIT');
  } finally {
    await db.end();
  }

  await page.goto('/tickets');
  const ticket = page.getByTestId('ticket');
  await expect(ticket.getByRole('img', { name: /QR code/ })).toBeVisible();
  await ticket.getByRole('button', { name: 'Cancel ticket' }).click();
  await ticket.getByRole('button', { name: 'Confirm cancellation' }).click();
  await expect(ticket.getByRole('img', { name: /QR code/ })).toHaveCount(0);
  await expect(ticket.getByText('Cancelled', { exact: true })).toBeVisible({ timeout: 38_000 });
});
