import React from 'react';
import { getItemMetaKey, lookupGameMeta } from '../../emulator/catalogIdentity';
import type { GameUserMeta, UserCollection } from '../../emulator/storage';
import { UnifiedGameCard } from '../UnifiedGameCard';
import type { InternetGameItem, MetaSeedInfo } from './databaseTypes';

export interface DatabaseGameCardProps {
  item: InternetGameItem;
  isBusy: boolean;
  cachedLocally: boolean;
  userMeta: Record<string, GameUserMeta>;
  collections: UserCollection[];
  collectionMenuOpen: boolean;
  onToggleFavorite?: (gameKey: string, info: MetaSeedInfo) => void;
  onToggleGameCollection?: (gameKey: string, collectionId: string, info: MetaSeedInfo) => void;
  onToggleCollectionMenu: (e: React.MouseEvent) => void;
  onPrimaryAction: () => void;
  onOpenDetails: () => void;
}

export const DatabaseGameCard: React.FC<DatabaseGameCardProps> = ({
  item,
  isBusy,
  cachedLocally,
  userMeta,
  collections,
  collectionMenuOpen,
  onToggleFavorite,
  onToggleGameCollection,
  onToggleCollectionMenu,
  onPrimaryAction,
  onOpenDetails,
}) => {
  const meta = lookupGameMeta(userMeta, item);
  const metaKey = getItemMetaKey(item);
  const seedInfo: MetaSeedInfo = {
    title: item.title,
    platform: item.platform === 'other' ? 'nes' : item.platform,
    genre: item.genre,
    coverUrl: item.coverUrl || undefined,
  };

  const metaParts = [item.year, item.genre];
  if (meta && meta.playCount > 0) metaParts.push(`Запусков: ${meta.playCount}`);

  return (
    <UnifiedGameCard
      title={item.title}
      platformLabel={item.platformLabel}
      coverPlatform={item.platform}
      sourceLabel={item.sourceLabel}
      headerRight={item.sizeLabel}
      variantCount={item.duplicateCount}
      isCached={cachedLocally}
      coverUrl={meta?.customCoverUrl || item.coverUrl}
      coverSubtitle={item.platformLabel}
      metaLine={metaParts.filter(Boolean).join(' · ')}
      description={item.description}
      isFavorite={Boolean(meta?.isFavorite)}
      onToggleFavorite={
        onToggleFavorite ? () => onToggleFavorite(metaKey, seedInfo) : undefined
      }
      collections={collections}
      selectedCollectionIds={meta?.collectionIds || []}
      onToggleCollection={
        onToggleGameCollection
          ? (colId) => onToggleGameCollection(metaKey, colId, seedInfo)
          : undefined
      }
      collectionMenuOpen={collectionMenuOpen}
      onToggleCollectionMenu={onToggleCollectionMenu}
      launching={isBusy}
      onPrimaryAction={onPrimaryAction}
      onOpenDetails={onOpenDetails}
    />
  );
};
