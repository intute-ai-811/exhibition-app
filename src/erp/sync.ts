import { ERPError, retryDelay, createERPClient } from './client';
import { buildVisitorPayload, toVisitorPatch } from './contract';
import type { ERPAccount, ERPMode } from './types';
import * as db from '../../Database/visitorDB';
import { preparePhoto } from './device';
import { ERP_TEST_EXHIBITION_ID } from './config';
import { testVisitorIssue } from './testPolicy';

export type SyncResult = 'done' | 'retry' | 'sign-in' | 'forbidden' | 'stopped';
export async function syncAccount(client: ReturnType<typeof createERPClient>, account: ERPAccount, token: string, active: () => boolean, testExhibitionId: number, mode: ERPMode = 'test'): Promise<SyncResult> {
  if (mode === 'test' && (testExhibitionId !== ERP_TEST_EXHIBITION_ID || account.company !== 'compage')) return 'stopped';
  const rows = await db.getERPQueue(account);
  for (const row of rows) {
    if (!active()) return 'stopped';
    // Never send a record from another employee, company or exhibition.
    if (row.state !== 'pending' || row.company !== account.company || row.userId !== account.userId ||
        (row.mode || 'test') !== mode || (mode === 'test' ? row.exhibitionId !== testExhibitionId : row.exhibitionId === ERP_TEST_EXHIBITION_ID)) continue;
    if (row.nextAttemptAt > Date.now()) return 'retry';
    try {
      const record = await db.getERPRecord(row.recordKey);
      if (!record) throw new ERPError(400, 'LOCAL_RECORD_MISSING');
      if (mode === 'test' && testVisitorIssue(record)) throw new ERPError(400, 'TEST_DATA_REQUIRED');
      let leadId = row.erpLeadId;
      if (leadId) {
        // Check a previously linked lead before any updates or photo writes.
        if (!active()) return 'stopped';
        const remote = await client.getVisitor(token, leadId);
        if (remote?.exhibition?.id !== row.exhibitionId || remote.client !== account.company ||
            remote.client_visitor_id !== row.clientVisitorId || remote.erp_lead_id !== leadId) {
          throw new ERPError(400, mode === 'test' ? 'TEST_LEAD_MISMATCH' : 'ERP_LEAD_MISMATCH');
        }
      }
      if (!leadId || row.syncedRevision !== row.revision) {
        const payload = { ...buildVisitorPayload(record, { exhibitionId: row.exhibitionId, categoryId: row.categoryId }), client_visitor_id: row.clientVisitorId };
        if (!active()) return 'stopped';
        const result = leadId ? await client.updateVisitor(token, leadId, toVisitorPatch(payload)) : await client.createVisitor(token, payload);
        leadId = result.erp_lead_id;
        await db.checkpointERPLead(row.recordKey, row.revision, leadId, result.possible_duplicate_of);
      }
      for (const photo of await db.getERPPhotos(row.recordKey)) {
        if (!active()) return 'stopped';
        let prepared;
        try { prepared = await preparePhoto(photo); } catch { throw new ERPError(400, 'PHOTO_PREPARE_FAILED'); }
        try {
          if (!active()) return 'stopped';
          await client.uploadPhoto(token, leadId, prepared.input);
          await db.checkpointERPPhoto(photo.clientPhotoId);
        } finally { await prepared.cleanup(); }
      }
      await db.finishERPRecord(row.recordKey, row.revision);
    } catch (error) {
      const e = error instanceof ERPError ? error : new ERPError(400, 'LOCAL_VALIDATION_OR_STORAGE');
      if (e.action === 'forbidden') throw e;
      if (e.action === 'sign-in') return e.action;
      const retryAt = e.action === 'retry' ? Date.now() + retryDelay(row.attempts) : 0;
      await db.failERPRecord(row.recordKey, row.revision, e.code + (e.field ? ' (' + e.field + ')' : ''), retryAt);
      if (retryAt) return 'retry';
    }
  }
  return 'done';
}
