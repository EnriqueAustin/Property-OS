'use client';

import { RefreshCw } from 'lucide-react';
import { Button, DataList, EmptyState, ErrorState, LinkButton, Money, Notice, PageHeader, Panel, SkeletonRows, Status } from '../../components/ui';
import { api } from '../../lib/api';
import { signedPercent, plural } from '../_catalog/text';
import { asList, useLoad } from '../_catalog/use-load';

interface ChannelRate {
  channelId: string;
  channelName: string;
  channelType: string;
  effectiveRate: number;
  rateMarkupPercent: number;
  rateOverride: number | null;
  deviationPercent: number;
  status: 'match' | 'higher' | 'lower';
}

interface RoomTypeParity {
  roomType: { id: string; name: string; basePrice: number; pricedRate?: number };
  channels: ChannelRate[];
}

const sendsPrices = (c: ChannelRate) => c.channelType === 'channex';
const differs = (c: ChannelRate) => sendsPrices(c) && c.status !== 'match';

function StatusCell({ channel }: { channel: ChannelRate }) {
  if (!sendsPrices(channel)) return <Status value="calendar_only" label="No prices sent" />;
  if (channel.status === 'match') return <Status value="match" label="Matches" tone="positive" />;
  return <Status value={channel.status} label={channel.status === 'higher' ? 'Higher than yours' : 'Lower than yours'} tone="attention" />;
}

export default function RateParityPage() {
  const { data, error, loading, retry } = useLoad(async (id) =>
    asList(await api.get<RoomTypeParity[] | { data: RoomTypeParity[] }>(`/properties/${id}/channels/reports/rate-parity`)),
  );

  const withChannels = (data ?? []).filter((rt) => rt.channels.length > 0);
  const differing = withChannels.reduce((n, rt) => n + rt.channels.filter(differs).length, 0);
  const priced = withChannels.some((rt) => rt.channels.some(sendsPrices));

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Rate parity"
        description="Does the price a connected site shows for tonight match your own? Only the Channex connection sends prices. Calendar feeds share dates, never prices."
        actions={<Button variant="secondary" icon={<RefreshCw size={16} aria-hidden />} onClick={retry}>Refresh</Button>}
      />
      {error && !data ? (
        <Panel><ErrorState message={error} onRetry={retry} /></Panel>
      ) : loading || !data ? (
        <Panel flush><SkeletonRows rows={4} /></Panel>
      ) : withChannels.length === 0 ? (
        <Panel>
          <EmptyState
            title="Nothing to compare yet"
            action={<LinkButton href="/dashboard/channels" variant="secondary">Go to channels</LinkButton>}
          >
            Once a channel is linked to a room type, its price for tonight shows here next to yours.
          </EmptyState>
        </Panel>
      ) : (
        <>
          {priced ? (
            differing > 0 ? (
              <Notice tone="attention">{plural(differing, 'channel price')} for tonight {differing === 1 ? 'differs' : 'differ'} from yours. A markup to cover commission is fine; a gap you did not plan is worth checking.</Notice>
            ) : (
              <Notice tone="positive">Every price sent to your channels for tonight matches yours.</Notice>
            )
          ) : (
            <Notice tone="info">None of your channels send prices, so there is nothing to compare. Guests see the prices you set on each site yourself.</Notice>
          )}
          {!priced && (
            <Panel flush title="Where each room type is linked">
              <DataList
                label="Linked channels by room type"
                rows={withChannels}
                rowKey={(rt) => rt.roomType.id}
                empty={{ title: 'Nothing linked' }}
                columns={[
                  { key: 'type', header: 'Room type', cell: (rt) => rt.roomType.name },
                  { key: 'price', header: 'Your price tonight', align: 'right', cell: (rt) => <Money amount={rt.roomType.pricedRate ?? rt.roomType.basePrice} /> },
                  { key: 'channels', header: 'Linked to', cell: (rt) => rt.channels.map((c) => c.channelName).join(', ') },
                ]}
                phone={(rt) => ({
                  title: rt.roomType.name,
                  aside: <Money amount={rt.roomType.pricedRate ?? rt.roomType.basePrice} />,
                  detail: rt.channels.map((c) => c.channelName).join(', '),
                })}
              />
            </Panel>
          )}
          {priced && withChannels.map((rt) => (
            <Panel
              key={rt.roomType.id}
              flush
              title={rt.roomType.name}
              description={<>Your price tonight: <Money amount={rt.roomType.pricedRate ?? rt.roomType.basePrice} /></>}
            >
              <DataList
                label={`Channel prices for ${rt.roomType.name}`}
                rows={rt.channels}
                rowKey={(c) => c.channelId}
                empty={{ title: 'No channels linked' }}
                columns={[
                  { key: 'name', header: 'Channel', cell: (c) => c.channelName },
                  { key: 'markup', header: 'Markup', align: 'right', wideOnly: true, cell: (c) => (sendsPrices(c) && c.rateMarkupPercent ? signedPercent(c.rateMarkupPercent) : '–') },
                  { key: 'fixed', header: 'Fixed price', align: 'right', wideOnly: true, cell: (c) => (sendsPrices(c) && c.rateOverride !== null ? <Money amount={c.rateOverride} /> : '–') },
                  { key: 'price', header: 'Price on channel', align: 'right', cell: (c) => (sendsPrices(c) ? <Money amount={c.effectiveRate} /> : '–') },
                  { key: 'gap', header: 'Difference', align: 'right', cell: (c) => (sendsPrices(c) ? signedPercent(Math.round(c.deviationPercent * 10) / 10) : '–') },
                  { key: 'status', header: 'Result', cell: (c) => <StatusCell channel={c} /> },
                ]}
                phone={(c) => ({
                  title: c.channelName,
                  aside: <StatusCell channel={c} />,
                  detail: sendsPrices(c) ? (
                    <>
                      <Money amount={c.effectiveRate} /> on the channel, {signedPercent(Math.round(c.deviationPercent * 10) / 10)} against yours
                    </>
                  ) : (
                    'Shares dates only, so there is no price to compare'
                  ),
                })}
              />
            </Panel>
          ))}
        </>
      )}
    </div>
  );
}
