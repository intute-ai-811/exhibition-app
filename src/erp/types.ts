import type { Company, ERPExhibition, ERPOptions, PhotoKind } from './contract';

export type ERPMode = 'test' | 'live';
export type ERPAccount = { userId: number; name: string; company: Company };
export type ERPReference = { mode?: ERPMode; account: ERPAccount; options: ERPOptions; exhibitions: ERPExhibition[]; refreshedAt: string };
export type ERPRegistration = { mode?: ERPMode; account: ERPAccount; exhibition: ERPExhibition; localExhibitionId: string; categories: ERPOptions['categories']; importance: ERPOptions['importance']; categoryId: number | null };
export type SyncState = 'pending' | 'synced' | 'failed';
export type ERPQueueRow = {
  mode?: ERPMode; recordKey: string; userId: number; company: Company; clientVisitorId: string;
  exhibitionId: number; categoryId: number | null; erpLeadId: number | null;
  state: SyncState; error: string | null; revision: number; duplicateOf: number | null;
  syncedRevision: number; attempts: number; nextAttemptAt: number;
};
export type ERPQueuedPhoto = { recordKey: string; clientPhotoId: string; path: string; kind: PhotoKind; uploaded: number };
