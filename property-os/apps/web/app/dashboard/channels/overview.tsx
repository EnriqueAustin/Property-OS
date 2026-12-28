import { LinkButton, Panel, Status } from '../../components/ui';
import type { Tone } from '../../components/ui';
import type { Channel } from './types';
import { useFeatures } from '../../lib/features';

function channexState(channels: Channel[], available: boolean): { label: string; tone: Tone; text: string } {
  const channex = channels.find((c) => c.type === 'channex');
  if (channex?.channex_property_id) {
    return { label: 'Connected', tone: 'positive', text: 'Your Channex property is linked. Open the setup page to check rooms and run a sync.' };
  }
  if (channex) {
    return { label: 'Needs linking', tone: 'attention', text: 'The Channex channel exists but is not linked to a Channex property yet. Finish it on the setup page.' };
  }
  return {
    label: available ? 'Not set up' : 'Not available yet',
    tone: 'neutral',
    text: 'Channex is a channel manager that can pass prices, availability and bookings to Booking.com and Airbnb.',
  };
}

export function Overview({ channels }: { channels: Channel[] }) {
  const available = !!useFeatures()?.channex;
  const channex = channexState(channels, available);
  const feeds = channels.filter((c) => c.type !== 'channex');
  const rows: { name: string; status: string; tone: Tone; text: string }[] = [
    {
      name: 'Calendar feeds (iCal)',
      status: feeds.length > 0 ? `${feeds.length} added` : 'Available',
      tone: feeds.length > 0 ? 'positive' : 'info',
      text: 'Shares which nights are taken, in both directions. It carries dates only, never prices. Each feed is read every 5 to 60 minutes, as you choose. How often the other site reads yours is up to them.',
    },
    { name: 'Channex channel manager', status: channex.label, tone: channex.tone, text: channex.text },
    {
      name: 'Booking.com and Airbnb directly',
      status: 'Not available yet',
      tone: 'neutral',
      text: `There is no direct link to either site yet. Use their calendar feed below${available ? ', or connect them through Channex' : ''}.`,
    },
  ];
  return (
    <Panel
      title="What can be connected"
      actions={available && <LinkButton href="/dashboard/channels/channex" variant="secondary" size="sm">Channex setup</LinkButton>}
    >
      <dl className="divide-y divide-border">
        {rows.map((r) => (
          <div key={r.name} className="py-3 first:pt-0 last:pb-0 md:grid md:grid-cols-[14rem_1fr] md:gap-6">
            <dt className="flex flex-wrap items-center gap-2 font-medium">
              {r.name}
              <Status value={r.status} label={r.status} tone={r.tone} />
            </dt>
            <dd className="mt-1 text-sm text-muted md:mt-0">{r.text}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
