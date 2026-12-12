import React from 'react';
import { useChannel } from '../stores/selectors';
import { EmptyState, Ico, useS } from './ui';
import { TextChannelView } from './TextChannelView';
import { VoiceRoom } from './VoiceRoom';
import { StageRoom } from './StageRoom';
import { ForumView } from './ForumView';

export interface ChannelViewProps {
  spaceId: string;
  channelId: string;
  onBack?: () => void;
  onOpenThread: (threadId: string) => void;
  onToggleMembers?: () => void;
  membersOpen?: boolean;
  onPressUser: (userId: string) => void;
  onSelectChannel?: (channelId: string) => void;
}

/** Renders the right experience for a channel type. */
export function ChannelView(p: ChannelViewProps) {
  const S = useS();
  const channel = useChannel(p.spaceId, p.channelId);
  if (!channel) return <EmptyState icon="planet-outline" title="Pick a channel" text="Choose a text, voice or stage channel from the list." />;
  switch (channel.type) {
    case 'voice':
      return <VoiceRoom spaceId={p.spaceId} channelId={p.channelId} onBack={p.onBack} onPressUser={p.onPressUser} onOpenThread={p.onOpenThread} />;
    case 'stage':
      return <StageRoom spaceId={p.spaceId} channelId={p.channelId} onBack={p.onBack} onPressUser={p.onPressUser} />;
    case 'forum':
      return <ForumView spaceId={p.spaceId} channelId={p.channelId} onBack={p.onBack} onOpenThread={p.onOpenThread} />;
    case 'category':
      return <EmptyState icon="folder-open-outline" title={channel.name} text="Categories group channels together." />;
    default:
      return <TextChannelView {...p} />;
  }
}
