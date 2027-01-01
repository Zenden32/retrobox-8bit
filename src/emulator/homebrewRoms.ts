import type { ConsolePlatformId, RetroArchCoreName } from './platforms';

export interface RomCatalogItem {
  id: string;
  platform?: ConsolePlatformId;
  preferredCore?: 'jsnes' | RetroArchCoreName;
  title: string;
  subtitle: string;
  description?: string;
  coverImage?: string;
  screenshots?: string[];
  sourceKey?: string;
  sourceKeys?: string[];
  canonicalKey?: string;
  year?: string;
  developer?: string;
  crc32?: string;
  genre: string;
  players: string;
  mapperName: string;
  sizeLabel: string;
  romBinary: string;
  metaStatus?: 'basic' | 'enriched';
  addedAt: number;
}
