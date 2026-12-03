import type { PrismaClient } from '@/generated/prisma/client';
import { settleTicketRefund, type TicketRefund } from './payments';

export const CANCELLATION_WINDOW_MS = 24 * 60 * 60 * 1000;
export const REFUND_POLL_INTERVAL_MS = 15_000;

export const CANCELLATION_MESSAGES = {
  'not-found': 'This ticket could not be found.',
  'outside-window': 'Tickets can be cancelled within 24 hours of purchase.',
  'unsupported-payment': 'Contact support to cancel this ticket.',
  failed: 'The refund failed. Your ticket is still valid. Contact support for help.',
  pending: 'Cancellation requested. Your seat will be released once the refund is confirmed.',
  cancelled: 'This ticket has been cancelled.',
} as const;

export const cancellationDeadline = (boughtAt: Date) =>
  new Date(boughtAt.getTime() + CANCELLATION_WINDOW_MS);

export type CancellationResult = keyof typeof CANCELLATION_MESSAGES;

export async function requestTicketCancellation(
  prisma: PrismaClient,
  { ticketId, userId, now = new Date() }: { ticketId: string; userId: string; now?: Date },
): Promise<CancellationResult> {
  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, order: { userId } },
    select: {
      cancelledAt: true,
      cancellationRequestedAt: true,
      refundFailedAt: true,
      priceCents: true,
      order: { select: { createdAt: true, paymentRef: true } },
    },
  });

  if (!ticket) return 'not-found';
  if (ticket.cancelledAt) return 'cancelled';
  if (ticket.refundFailedAt) return 'failed';
  if (ticket.cancellationRequestedAt) return 'pending';
  if (now >= cancellationDeadline(ticket.order.createdAt)) return 'outside-window';
  if (ticket.priceCents > 0 && !ticket.order.paymentRef.startsWith('pi_')) {
    return 'unsupported-payment';
  }

  await prisma.ticket.updateMany({
    where: { id: ticketId, cancellationRequestedAt: null, order: { userId } },
    data: { cancellationRequestedAt: now },
  });
  return 'pending';
}

type RefundSeat = { eventId: string; seatId: string };

export async function processPendingCancellations(
  prisma: PrismaClient,
  {
    now = new Date(),
    refund = settleTicketRefund,
    onReleased,
    onError = (ticketId, error) =>
      console.error(`Could not reconcile cancellation for ticket ${ticketId}`, error),
  }: {
    now?: Date;
    refund?: typeof settleTicketRefund;
    onReleased?: (seat: RefundSeat) => void;
    onError?: (ticketId: string, error: unknown) => void;
  } = {},
): Promise<void> {
  const pending = {
    cancellationRequestedAt: { not: null },
    cancelledAt: null,
    refundFailedAt: null,
  };
  const due = {
    ...pending,
    OR: [
      { refundCheckedAt: null },
      { refundCheckedAt: { lte: new Date(now.getTime() - REFUND_POLL_INTERVAL_MS) } },
    ],
  };
  const tickets = await prisma.ticket.findMany({
    where: due,
    orderBy: [
      { refundCheckedAt: { sort: 'asc', nulls: 'first' } },
      { cancellationRequestedAt: 'asc' },
    ],
    take: 10,
    select: {
      id: true,
      cancellationRequestedAt: true,
      refundRef: true,
      priceCents: true,
      eventId: true,
      seatId: true,
      order: { select: { userId: true, currency: true, paymentRef: true } },
    },
  });

  await Promise.all(
    tickets.map(async (ticket) => {
      try {
        if (!ticket.cancellationRequestedAt) return;
        const { count: claimed } = await prisma.ticket.updateMany({
          where: { ...due, id: ticket.id },
          data: { refundCheckedAt: now },
        });
        if (!claimed) return;

        const result: TicketRefund | null =
          ticket.priceCents === 0
            ? { id: null, status: 'succeeded' }
            : await refund({
                ticketId: ticket.id,
                requestedAt: ticket.cancellationRequestedAt,
                refundRef: ticket.refundRef,
                amountCents: ticket.priceCents,
                currency: ticket.order.currency,
                paymentRef: ticket.order.paymentRef,
                now,
              });
        if (!result) return;

        if (result.status !== 'succeeded') {
          await prisma.ticket.updateMany({
            where: { ...pending, id: ticket.id },
            data: {
              refundRef: result.id,
              ...(result.status === 'failed' && { refundFailedAt: now }),
            },
          });
          return;
        }

        const released = await prisma.$transaction(async (tx) => {
          const { count: cancelled } = await tx.ticket.updateMany({
            where: { ...pending, id: ticket.id },
            data: { refundRef: result.id, cancelledAt: now },
          });
          if (!cancelled) return false;
          const { count } = await tx.seatReservation.deleteMany({
            where: {
              eventId: ticket.eventId,
              seatId: ticket.seatId,
              userId: ticket.order.userId,
              status: 'SOLD',
            },
          });
          return count > 0;
        });
        if (released) onReleased?.({ eventId: ticket.eventId, seatId: ticket.seatId });
      } catch (error) {
        onError(ticket.id, error);
      }
    }),
  );
}
