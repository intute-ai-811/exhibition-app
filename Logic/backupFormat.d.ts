import type { Exhibition, VisitorForm } from '../Database/visitorDB';
export type BackupImage = { extension: string; base64: string };
export type BackupRecord = { recordKey: string; createdAt: string; updatedAt: string; raw_ocr: string; form: VisitorForm; selfie: BackupImage | null; cards: BackupImage[] };
export type Backup = { format: 'ExhibitionApp'; version: 1; createdAt: string; exhibitions: Exhibition[]; visitors: BackupRecord[]; missingPhotos: number; includesPhotos: boolean };
export function validateBackup(value: unknown): Backup;
export function missingRecords<T extends {recordKey: string}>(records: T[], existingKeys: string[]): T[];
