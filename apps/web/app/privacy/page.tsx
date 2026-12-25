import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Privacy' };

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10 text-sm leading-6">
      <h1 className="mb-4 text-2xl font-semibold">Privacy notice</h1>
      <p className="mb-6 text-gray-600 dark:text-gray-400">
        This is a personal project, run by one person. It stores only what it needs to be a
        calendar. Plain answers below.
      </p>

      <h2 className="mt-6 mb-2 text-lg font-semibold">What is stored</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          When you sign in with Google: your name and your Google email address (only if Google says
          it is verified), and Google&apos;s account identifier. No password is ever stored.
        </li>
        <li>
          What you create: calendars, events, tasks, their descriptions and locations, guest email
          addresses you add, whom you share a calendar with, booking pages, and your settings.
          Deleted events stay in the trash for 30 days unless you delete them for good.
        </li>
        <li>
          When someone books a time with you: the name, email address and note they type in. They
          are kept in the event in your calendar.
        </li>
        <li>
          A session cookie that keeps you signed in for up to 7 days. It is needed for the service
          to work. There are no tracking or advertising cookies and no analytics.
        </li>
      </ul>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Who else sees it</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <strong>Email.</strong> Reminders and invitations are sent through Brevo, an email
          delivery service. It receives the recipient address and the message.
        </li>
        <li>
          <strong>People you share with.</strong> Someone you share a calendar with sees what the
          permission you chose allows. Someone you invite sees the event, and the other guests
          unless you hide them. If you create a secret calendar address, anyone who has it can read
          that calendar until you turn it off.
        </li>
        <li>
          <strong>Video meetings.</strong> If you add a Jitsi meeting, its link leads to
          meet.jit.si. That service handles the call; nothing is sent to it before someone opens the
          link.
        </li>
        <li>
          <strong>Location suggestions.</strong> When you type in an event&apos;s location field,
          the text you typed is sent from your browser to OpenStreetMap&apos;s search service to
          suggest places. Leave the field empty to avoid this.
        </li>
        <li>
          <strong>Google</strong> handles the sign-in itself. This site never sees your Google
          password.
        </li>
        <li>
          Traffic passes through Cloudflare, which proxies the site and may process visitor IP
          addresses.
        </li>
        <li>Nothing is sold or shared for advertising.</li>
      </ul>

      <h2 className="mt-6 mb-2 text-lg font-semibold">The demo account</h2>
      <p>
        &ldquo;Try demo account&rdquo; creates a private sample calendar with a made-up address. It
        is deleted automatically every night, and the demo never sends email.
      </p>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Your control</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          <strong>Delete your account</strong> at any time from the account menu (top right,
          &ldquo;Delete account&rdquo;). This removes your profile, calendars and events, and your
          address from invitations and guest lists on other people&apos;s events.
        </li>
        <li>
          Backups are kept for about 30 days, so deleted data can remain in an old backup until it
          expires. Backups are encrypted in transit and stored privately.
        </li>
        <li>You can export your events from the settings menu before deleting.</li>
      </ul>

      <h2 className="mt-6 mb-2 text-lg font-semibold">Logs</h2>
      <p>
        The server keeps operational logs (request path, status, error type) for troubleshooting.
        They do not contain event text, email addresses or cookies. The web server&apos;s access log
        includes IP addresses and is rotated regularly.
      </p>

      <p className="mt-8">
        <Link href="/login" className="text-[#0B57D0] underline">
          Back to sign in
        </Link>
      </p>
    </main>
  );
}
