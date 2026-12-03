'use server';

import 'server-only';
import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { getPrisma } from '@/lib/db';
import { isValidId } from '@/lib/holds';
import { CANCELLATION_MESSAGES, requestTicketCancellation } from '@/lib/ticket-cancellations';
import { getCurrentUser } from '@/server/session';

export type TicketCancellationState = { message?: string };

export async function cancelTicketAction(
  _state: TicketCancellationState,
  form: FormData,
): Promise<TicketCancellationState> {
  const user = await getCurrentUser();
  if (!user) redirect('/login');
  const ticketId = form.get('ticketId');
  if (!isValidId(ticketId)) return { message: CANCELLATION_MESSAGES['not-found'] };
  const result = await requestTicketCancellation(getPrisma(), { ticketId, userId: user.id });
  if (result === 'pending' || result === 'cancelled') refresh();
  return { message: CANCELLATION_MESSAGES[result] };
}
