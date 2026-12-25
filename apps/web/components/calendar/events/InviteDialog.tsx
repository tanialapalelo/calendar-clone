'use client';

import { useState } from 'react';
import { Dialog, primaryButton, quietButton } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { sendInvitations } from '@/lib/api/invitations';
import { addGuests, type Guest, GuestsField, parseEmails } from './fields/GuestsField';

/** For a guest who may bring others but not change the event itself. */
export function InviteDialog(props: {
  event: CalendarEvent;
  onClose: () => void;
  onSent: () => void;
}) {
  const { event, onClose, onSent } = props;
  const { showToast } = useToast();
  const [guests, setGuests] = useState<Guest[]>([]);
  const [pending, setPending] = useState('');
  const [sending, setSending] = useState(false);

  const all = addGuests(guests, parseEmails(pending).emails);
  const send = async () => {
    setSending(true);
    try {
      await sendInvitations(event.recurringEventId ?? event.id, {
        emails: all.map((g) => g.email),
      });
      showToast('Invitations sent', 'success');
      onSent();
      onClose();
    } catch {
      showToast('The invitations could not be sent', 'error');
      setSending(false);
    }
  };

  return (
    <Dialog
      title="Invite others"
      onClose={onClose}
      footer={
        <>
          <button type="button" className={quietButton} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={primaryButton}
            disabled={sending || all.length === 0}
            onClick={() => void send()}
          >
            Send
          </button>
        </>
      }
    >
      <GuestsField guests={guests} onChange={setGuests} pending={pending} onPending={setPending} />
    </Dialog>
  );
}
