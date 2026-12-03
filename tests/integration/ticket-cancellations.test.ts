import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { disconnectPrisma, getPrisma } from '@/lib/db';
import { holdSeats } from '@/lib/holds';
import { checkout, listOrders } from '@/lib/orders';
import type { TicketRefund } from '@/lib/payments';
import {
  cancellationDeadline,
  processPendingCancellations,
  REFUND_POLL_INTERVAL_MS,
  requestTicketCancellation,
} from '@/lib/ticket-cancellations';
import { resetDatabase } from './helpers';

const prisma = getPrisma();
const boughtAt = new Date('2026-12-01T08:00:00Z');
const now = new Date('2026-12-01T09:00:00Z');
afterAll(disconnectPrisma);

async function purchase({ price = 2_500, ref = 'pi_original' } = {}) {
  await prisma.user.createMany({
    data: [
      { id: 'buyer', name: 'Buyer', email: 'buyer@example.com' },
      { id: 'other', name: 'Other fan', email: 'other@example.com' },
    ],
  });
  const venue = await prisma.venue.create({
    data: { name: 'Hall', city: 'Singapore', capacity: 2 },
  });
  const section = await prisma.section.create({
    data: {
      name: 'Floor',
      code: 'FLR',
      venueId: venue.id,
      seats: {
        create: [
          { row: 'A', number: 1 },
          { row: 'A', number: 2 },
        ],
      },
    },
    include: { seats: { orderBy: { number: 'asc' } } },
  });
  const event = await prisma.event.create({
    data: {
      slug: 'concert',
      title: 'Concert',
      venueId: venue.id,
      status: 'ON_SALE',
      startsAt: new Date('2026-12-31T08:00:00Z'),
      priceTiers: { create: { sectionId: section.id, name: 'Standard', priceCents: price } },
    },
  });
  await prisma.seatReservation.createMany({
    data: section.seats.map((seat) => ({
      eventId: event.id,
      seatId: seat.id,
      userId: 'buyer',
      status: 'SOLD',
    })),
  });
  const order = await prisma.order.create({
    data: {
      userId: 'buyer',
      eventId: event.id,
      paymentRef: ref,
      totalCents: price * 2,
      currency: 'SGD',
      createdAt: boughtAt,
      tickets: {
        create: section.seats.map((seat) => ({
          eventId: event.id,
          seatId: seat.id,
          priceCents: price,
          tierName: 'Standard',
        })),
      },
    },
    include: { tickets: true },
  });
  return { order, ticket: order.tickets[0], eventId: event.id };
}

describe('ticket cancellation', () => {
  beforeEach(resetDatabase);

  it('applies the 24-hour cutoff to new requests and keeps a request submitted before the deadline', async () => {
    const { ticket } = await purchase();
    const own = { ticketId: ticket.id, userId: 'buyer' };
    const deadline = cancellationDeadline(boughtAt);
    expect(await requestTicketCancellation(prisma, { ...own, userId: 'other', now })).toBe(
      'not-found',
    );
    expect(await requestTicketCancellation(prisma, { ...own, now: deadline })).toBe(
      'outside-window',
    );
    expect(
      await requestTicketCancellation(prisma, { ...own, now: new Date(deadline.getTime() - 1) }),
    ).toBe('pending');
    expect(await requestTicketCancellation(prisma, { ...own, now: deadline })).toBe('pending');
  });

  it('waits for a partial refund, retains history, and allows resale of just the cancelled seat', async () => {
    const { ticket, eventId, order } = await purchase();
    const request = { ticketId: ticket.id, userId: 'buyer', now };
    await Promise.all([
      requestTicketCancellation(prisma, request),
      requestTicketCancellation(prisma, request),
    ]);

    const refund = vi
      .fn<() => Promise<TicketRefund>>()
      .mockResolvedValueOnce({ status: 'pending', id: 're_pending' })
      .mockResolvedValueOnce({ status: 'succeeded', id: 're_pending' });
    const onReleased = vi.fn();
    await Promise.all([
      processPendingCancellations(prisma, { refund, onReleased, now }),
      processPendingCancellations(prisma, { refund, onReleased, now }),
    ]);
    expect(refund).toHaveBeenCalledTimes(1);
    expect(refund).toHaveBeenCalledWith(
      expect.objectContaining({ paymentRef: 'pi_original', amountCents: 2500, refundRef: null }),
    );
    expect(onReleased).not.toHaveBeenCalled();
    expect(await prisma.seatReservation.count({ where: { eventId, status: 'SOLD' } })).toBe(2);
    expect(
      (await listOrders(prisma, 'buyer'))[0].tickets.find((t) => t.id === ticket.id),
    ).toMatchObject({ cancellationRequestedAt: now, cancelledAt: null });

    const later = new Date(now.getTime() + REFUND_POLL_INTERVAL_MS);
    await processPendingCancellations(prisma, { refund, onReleased, now: later });
    expect(refund).toHaveBeenLastCalledWith(expect.objectContaining({ refundRef: 're_pending' }));
    expect(onReleased).toHaveBeenCalledExactlyOnceWith({ eventId, seatId: ticket.seatId });
    expect(await prisma.seatReservation.count({ where: { eventId, status: 'SOLD' } })).toBe(1);
    expect(await prisma.ticket.findUnique({ where: { id: ticket.id } })).toMatchObject({
      cancelledAt: later,
      orderId: order.id,
    });

    expect(
      await holdSeats(prisma, { eventId, userId: 'other', seatIds: [ticket.seatId], now: later }),
    ).toMatchObject({ ok: true });
    expect(
      await checkout(
        prisma,
        { eventId, userId: 'other', paymentIntentId: 'pi_resale' },
        {
          verify: async () => ({ ok: true, paymentRef: 'pi_resale' }),
          clock: () => later,
        },
      ),
    ).toMatchObject({ ok: true });
    expect(await prisma.ticket.count({ where: { eventId, seatId: ticket.seatId } })).toBe(2);

    await processPendingCancellations(prisma, {
      refund,
      onReleased,
      now: new Date(later.getTime() + REFUND_POLL_INTERVAL_MS),
    });
    expect(refund).toHaveBeenCalledTimes(2);
  });

  it('keeps the ticket and sold reservation if Stripe rejects the refund', async () => {
    const { ticket, eventId } = await purchase();
    await requestTicketCancellation(prisma, { ticketId: ticket.id, userId: 'buyer', now });
    await processPendingCancellations(prisma, {
      now,
      refund: async () => ({ id: 're_failed', status: 'failed' }),
    });
    expect(await prisma.ticket.findUnique({ where: { id: ticket.id } })).toMatchObject({
      cancelledAt: null,
      refundFailedAt: now,
    });
    expect(await prisma.seatReservation.count({ where: { eventId, status: 'SOLD' } })).toBe(2);
  });

  it('releases a zero-price seat without contacting Stripe', async () => {
    const { ticket } = await purchase({ price: 0, ref: 'pay_local' });
    expect(
      await requestTicketCancellation(prisma, { ticketId: ticket.id, userId: 'buyer', now }),
    ).toBe('pending');
    const refund = vi.fn();
    await processPendingCancellations(prisma, { now, refund });
    expect(refund).not.toHaveBeenCalled();
    expect(await prisma.ticket.findUnique({ where: { id: ticket.id } })).toMatchObject({
      cancelledAt: now,
    });
  });
});
