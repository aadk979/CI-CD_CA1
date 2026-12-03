'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { cancelTicketAction, type TicketCancellationState } from '@/app/actions/tickets';
import { button } from '@/components/ui/styles';

const initial: TicketCancellationState = {};

export function CancelTicket({ ticketId, amount }: { ticketId: string; amount?: string }) {
  const [confirming, setConfirming] = useState(false);
  const [state, action, pending] = useActionState(cancelTicketAction, initial);

  if (!confirming) {
    return (
      <button
        type="button"
        className={`${button.link} self-start`}
        onClick={() => setConfirming(true)}
      >
        Cancel ticket
      </button>
    );
  }

  return (
    <form action={action} className="flex flex-col items-start gap-2">
      <input type="hidden" name="ticketId" value={ticketId} />
      <p className="text-body text-xs">
        {amount
          ? `Cancel this ticket and request a refund of ${amount} to the original payment method?`
          : 'Cancel this ticket and release the seat?'}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          className="text-danger text-xs font-semibold underline"
          disabled={pending}
        >
          {pending ? 'Requesting…' : 'Confirm cancellation'}
        </button>
        <button
          type="button"
          className="text-muted text-xs font-medium underline"
          disabled={pending}
          onClick={() => setConfirming(false)}
        >
          Keep ticket
        </button>
      </div>
      {state.message && !pending && (
        <p role="status" className="text-muted text-xs">
          {state.message}
        </p>
      )}
    </form>
  );
}

export function RefreshPendingTickets() {
  const router = useRouter();
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') router.refresh();
    }, 10_000);
    return () => clearInterval(interval);
  }, [router]);
  return null;
}
