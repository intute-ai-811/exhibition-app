import SQLite from 'react-native-sqlite-2';
import { normalizeEmail, normalizePhone } from '../Logic/visitorValidation';
import { uuidFromRecordKey, validateSelection, buildVisitorPayload } from '../src/erp/contract';
import type { ERPReference, ERPRegistration, ERPQueueRow, ERPQueuedPhoto, ERPAccount, ERPMode } from '../src/erp/types';
import type { ReviewField } from '../Logic/Extraction';

export type VisitorForm = {
  name: string; designation: string; email: string; whatsapp: string; company: string;
  secondaryEmail: string; secondaryPhone: string; companyWebsite: string; personalWebsite: string;
  comments: string; visitorCategory: string; leadImportance: string; clientType: string; exhibitionId: string;
};
export type VisitorDraft = {
  form: VisitorForm; selfiePath: string | null; cardPhotos: string[]; rawOcr: string; reviewFields: ReviewField[]; erp?: ERPRegistration;
};
export type VisitorRecord = VisitorForm & {
  id: number; recordKey: string; selfiePath: string | null; cardPhotos: string[];
  raw_ocr: string; createdAt: string; updatedAt: string; exhibitionName: string; erpState?: 'pending' | 'synced' | 'failed'; erpError?: string | null; erpMode?: ERPMode;
};
export type Exhibition = { id: string; name: string; location: string; createdAt: string };
export type VisitorWrite = VisitorForm & { selfiePath: string | null; cardPhotos: string[]; raw_ocr: string };

export const emptyForm = (): VisitorForm => ({
  name: '', designation: '', email: '', whatsapp: '', company: '', secondaryEmail: '',
  secondaryPhone: '', companyWebsite: '', personalWebsite: '', comments: '',
  visitorCategory: '', leadImportance: '', clientType: '', exhibitionId: '',
});

const formKeys = Object.keys(emptyForm()) as (keyof VisitorForm)[];
const contactColumns = ['emailKey', 'secondaryEmailKey', 'phoneKey', 'secondaryPhoneKey'] as const;
const contactValues = (record: Partial<VisitorForm>) => [
  normalizeEmail(record.email ?? ''), normalizeEmail(record.secondaryEmail ?? ''),
  normalizePhone(record.whatsapp ?? ''), normalizePhone(record.secondaryPhone ?? ''),
];
export function recordForm(record: Partial<VisitorForm>): VisitorForm {
  const form = emptyForm();
  for (const key of formKeys) form[key] = typeof record[key] === 'string' ? record[key] as string : '';
  return form;
}

function parsePhotos(value: unknown): string[] {
  try {
    const photos = typeof value === 'string' ? JSON.parse(value) : value;
    return Array.isArray(photos) ? photos.filter((p): p is string => typeof p === 'string' && !!p) : [];
  } catch { return []; }
}

function hydrate(row: any): VisitorRecord {
  return {
    ...recordForm(row), id: row.id, recordKey: row.recordKey || '', selfiePath: row.selfiePath || null,
    raw_ocr: row.raw_ocr || '', cardPhotos: parsePhotos(row.cardPhotos), createdAt: row.createdAt || '',
    updatedAt: row.updatedAt || row.createdAt || '', exhibitionName: row.exhibitionName || '', erpState: row.erpState || undefined, erpError: row.erpError || null, erpMode: row.erpMode || undefined,
  };
}

let dbPromise: Promise<any> | null = null;
const getDB = (): Promise<any> => {
  if (!dbPromise) {
    dbPromise = new Promise<any>((resolve, reject) => {
      const db = SQLite.openDatabase('visitors.db', '1.0', 'Visitors Database', 200000);
      db.transaction((tx: any) => {
        tx.executeSql(`CREATE TABLE IF NOT EXISTS visitors (
          id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, designation TEXT, email TEXT,
          whatsapp TEXT, company TEXT, comments TEXT, selfiePath TEXT, raw_ocr TEXT,
          visitorCategory TEXT, leadImportance TEXT, clientType TEXT, createdAt TEXT,
          secondaryEmail TEXT, secondaryPhone TEXT, companyWebsite TEXT, personalWebsite TEXT,
          exhibitionId TEXT, cardPhotos TEXT, recordKey TEXT, updatedAt TEXT,
          emailKey TEXT, secondaryEmailKey TEXT, phoneKey TEXT, secondaryPhoneKey TEXT
        );`);
        tx.executeSql('PRAGMA table_info(visitors);', [], (_: any, result: any) => {
          const columns = new Set<string>();
          for (let i = 0; i < result.rows.length; i++) columns.add(result.rows.item(i).name);
          for (const column of ['raw_ocr', 'leadImportance', 'clientType', 'visitorCategory', 'designation',
            'secondaryEmail', 'secondaryPhone', 'companyWebsite', 'personalWebsite',
            'exhibitionId', 'cardPhotos', 'recordKey', 'updatedAt', ...contactColumns]) {
            if (!columns.has(column)) tx.executeSql(`ALTER TABLE visitors ADD COLUMN ${column} TEXT;`);
          }
          // Stable local keys allow non-destructive backup merge after deletion or reinstall.
          tx.executeSql("UPDATE visitors SET recordKey = lower(hex(randomblob(16))) WHERE recordKey IS NULL OR recordKey = ''");
          tx.executeSql("UPDATE visitors SET updatedAt = createdAt WHERE updatedAt IS NULL OR updatedAt = ''");
          tx.executeSql('CREATE UNIQUE INDEX IF NOT EXISTS visitors_record_key ON visitors(recordKey)');
          tx.executeSql('CREATE INDEX IF NOT EXISTS visitors_exhibition ON visitors(exhibitionId)');
          tx.executeSql('CREATE INDEX IF NOT EXISTS visitors_created_at ON visitors(createdAt DESC, id DESC)');
          for (const column of contactColumns) {
            tx.executeSql(`CREATE INDEX IF NOT EXISTS visitors_${column} ON visitors(${column})`);
          }
          // Backfill only rows created by older app versions; all subsequent
          // writes update normalized contact keys in the same transaction.
          tx.executeSql('SELECT id,email,secondaryEmail,whatsapp,secondaryPhone FROM visitors WHERE emailKey IS NULL OR secondaryEmailKey IS NULL OR phoneKey IS NULL OR secondaryPhoneKey IS NULL', [], (_tx: any, legacy: any) => {
            for (let i = 0; i < legacy.rows.length; i++) {
              const row = legacy.rows.item(i);
              tx.executeSql('UPDATE visitors SET emailKey=?,secondaryEmailKey=?,phoneKey=?,secondaryPhoneKey=? WHERE id=?', [...contactValues(row), row.id]);
            }
          });
        });
        tx.executeSql('CREATE TABLE IF NOT EXISTS visitor_draft (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL)');
        tx.executeSql('CREATE TABLE IF NOT EXISTS exhibitions (id TEXT PRIMARY KEY, name TEXT NOT NULL, location TEXT, createdAt TEXT NOT NULL)');
        tx.executeSql('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
        tx.executeSql(`CREATE TABLE IF NOT EXISTS erp_outbox (
          recordKey TEXT PRIMARY KEY, userId INTEGER NOT NULL, company TEXT NOT NULL,
          clientVisitorId TEXT UNIQUE NOT NULL, exhibitionId INTEGER NOT NULL, categoryId INTEGER,
          erpLeadId INTEGER, state TEXT NOT NULL DEFAULT 'pending', error TEXT,
          revision INTEGER NOT NULL DEFAULT 1, syncedRevision INTEGER NOT NULL DEFAULT 0,
          duplicateOf INTEGER, attempts INTEGER NOT NULL DEFAULT 0, nextAttemptAt INTEGER NOT NULL DEFAULT 0, mode TEXT NOT NULL DEFAULT 'test'
        )`);
        tx.executeSql('PRAGMA table_info(erp_outbox)', [], (_: any,r: any) => {
          let found = false;
          for(let i=0;i<r.rows.length;i++) if(r.rows.item(i).name==='mode') found=true;
          if (!found) tx.executeSql("ALTER TABLE erp_outbox ADD COLUMN mode TEXT NOT NULL DEFAULT 'test'");
        });
        tx.executeSql('CREATE TABLE IF NOT EXISTS erp_drafts (scope TEXT PRIMARY KEY, payload TEXT NOT NULL)');
        tx.executeSql('CREATE INDEX IF NOT EXISTS erp_outbox_owner ON erp_outbox(userId,company,state,nextAttemptAt)');
        tx.executeSql(`CREATE TABLE IF NOT EXISTS erp_photos (
          clientPhotoId TEXT PRIMARY KEY, recordKey TEXT NOT NULL, path TEXT NOT NULL, kind TEXT NOT NULL,
          uploaded INTEGER NOT NULL DEFAULT 0
        )`);
        tx.executeSql('CREATE INDEX IF NOT EXISTS erp_photos_record ON erp_photos(recordKey)');
        tx.executeSql('CREATE TABLE IF NOT EXISTS erp_exhibition_links (company TEXT NOT NULL, remoteId INTEGER NOT NULL, localId TEXT NOT NULL, PRIMARY KEY(company,remoteId))');
        tx.executeSql('CREATE TABLE IF NOT EXISTS erp_reference (userId INTEGER NOT NULL, company TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(userId,company))');
      }, reject, () => resolve(db));
    }).catch(error => { dbPromise = null; throw error; });
  }
  return dbPromise;
};
export const initDB = async (): Promise<void> => { await getDB(); };
async function transaction(work: (tx: any) => void): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => db.transaction(work, reject, resolve));
}
let pending: Promise<unknown> = Promise.resolve();
let dataScope: { account: ERPAccount; mode: ERPMode } | null = null;
export function setERPDataScope(account: ERPAccount | null, mode: ERPMode = 'test') {
  openDraftBatch = null;
  dataScope = account ? { account, mode } : null;
}
function scopeKey() { return dataScope ? dataScope.account.company + ':' + dataScope.account.userId + ':' + dataScope.mode : ''; }
function scopeClause(alias='q') { return dataScope ? alias+'.userId=? AND '+alias+'.company=? AND '+alias+'.mode=?' : '1=1'; }
function scopeParams() { return dataScope ? [dataScope.account.userId,dataScope.account.company,dataScope.mode] : []; }
type DraftBatch = { payload: string; completion: Promise<void> };
let openDraftBatch: DraftBatch | null = null;
function enqueue<T>(work: () => Promise<T>, sealDraft = true): Promise<T> {
  // Reads and final saves seal any waiting batch so later edits cannot cross
  // a transaction boundary or accidentally recreate a cleared draft.
  if (sealDraft) openDraftBatch = null;
  const result = pending.then(work);
  pending = result.catch(() => undefined);
  return result;
}
export const saveDraft = (draft: VisitorDraft): Promise<void> => {
  const payload = JSON.stringify(draft);
  const scope = scopeKey();
  if (openDraftBatch) {
    openDraftBatch.payload = payload;
    return openDraftBatch.completion;
  }
  // Coalesce edits queued while a SQLite transaction is busy, without a
  // timer/debounce that could leave the last keystroke unqueued on backgrounding.
  const batch: DraftBatch = { payload, completion: Promise.resolve() };
  openDraftBatch = batch;
  batch.completion = enqueue(() => {
    if (openDraftBatch === batch) openDraftBatch = null;
    return transaction(tx => scope ? tx.executeSql('INSERT OR REPLACE INTO erp_drafts (scope,payload) VALUES (?,?)',[scope,batch.payload]) : tx.executeSql('INSERT OR REPLACE INTO visitor_draft (id, payload) VALUES (1, ?)', [batch.payload]));
  }, false);
  return batch.completion;
};
export const loadDraft = (): Promise<VisitorDraft | null> => enqueue(async () => {
  let payload: string | null = null;
  const scope = scopeKey();
  await transaction(tx => tx.executeSql(scope ? 'SELECT payload FROM erp_drafts WHERE scope=?' : 'SELECT payload FROM visitor_draft WHERE id = 1', scope ? [scope] : [], (_: any, result: any) => {
    if (result.rows.length) payload = result.rows.item(0).payload;
  }));
  if (!payload) return null;
  const draft: VisitorDraft = JSON.parse(payload);
  return { ...draft, form: recordForm(draft.form), cardPhotos: parsePhotos(draft.cardPhotos), reviewFields: draft.reviewFields ?? [] };
});
export const clearDraft = (): Promise<void> => { const scope=scopeKey(); return enqueue(() => transaction(tx => scope ? tx.executeSql('DELETE FROM erp_drafts WHERE scope=?',[scope]) : tx.executeSql('DELETE FROM visitor_draft WHERE id = 1'))); };

const writeColumns = [...formKeys, 'selfiePath', 'cardPhotos', 'raw_ocr', ...contactColumns] as const;
const valuesFor = (data: VisitorWrite) => [
  ...formKeys.map(key => data[key] ?? ''), data.selfiePath ?? '', JSON.stringify(data.cardPhotos || []), data.raw_ocr ?? '', ...contactValues(data),
];
function insertRow(tx: any, data: VisitorWrite, key?: string, createdAt = new Date().toISOString(), updatedAt = createdAt) {
  tx.executeSql(
    `INSERT INTO visitors (${writeColumns.join(',')}, createdAt, updatedAt, recordKey)
     VALUES (${writeColumns.map(() => '?').join(',')}, ?, ?, ${key ? '?' : 'lower(hex(randomblob(16)))'})`,
    [...valuesFor(data), createdAt, updatedAt, ...(key ? [key] : [])],
  );
}
export const insertVisitor = (data: VisitorWrite, erp?: ERPRegistration): Promise<void> => {
  const scope = scopeKey();
  const owner = dataScope;
  return enqueue(async () => {
  // Queue the visitor and its photo identifiers in the same transaction as the local save.
  const createdAt = new Date().toISOString();
  if (owner && (!erp || owner.account.userId !== erp.account.userId || owner.account.company !== erp.account.company || owner.mode !== (erp.mode || 'test'))) throw new Error('ERP registration required');
  if (erp) {
    let current: ERPRegistration | undefined;
    await transaction(tx => tx.executeSql("SELECT value FROM app_settings WHERE key='erp_registration'", [], (_: any,r: any) => {
      if (r.rows.length) { try { current = JSON.parse(r.rows.item(0).value); } catch {} }
    }));
    if (!current || current.account.userId !== erp.account.userId || current.account.company !== erp.account.company || (current.mode || 'test') !== (erp.mode || 'test')) throw new Error('ERP owner changed');
    if (erp.categoryId !== null && !erp.categories.some(c => c.id === erp.categoryId)) throw new Error('Invalid ERP category');
    buildVisitorPayload({ ...data, id: 0, recordKey: '00000000000000000000000000000000', createdAt, updatedAt: createdAt, exhibitionName: erp.exhibition.name }, { exhibitionId: erp.exhibition.id, categoryId: erp.categoryId });
  }
  await transaction(tx => {
    if (!erp) insertRow(tx, data);
    else {
      const photos = [...(data.selfiePath ? [{ path: data.selfiePath, kind: 'selfie' }] : []),
        ...data.cardPhotos.map(path => ({ path, kind: 'card' }))];
      tx.executeSql('SELECT lower(hex(randomblob(16))) AS key', [], (_: any, r: any) => {
        const key = r.rows.item(0).key;
        const category = erp.categories.find(c => c.id === erp.categoryId);
        // Deliberately avoid throwing in a native SQLite callback. The data is
        // validated before the transaction, and the UUID comes from SQLite.
        const owned = { ...data, exhibitionId: erp.localExhibitionId, clientType: erp.account.company === 'compage' ? 'Compage' : 'Intute AI', visitorCategory: category?.name || '' };
        insertRow(tx, owned, key, createdAt);
        tx.executeSql('INSERT INTO erp_outbox (recordKey,userId,company,clientVisitorId,exhibitionId,categoryId,mode) VALUES (?,?,?,?,?,?,?)',
          [key, erp.account.userId, erp.account.company, uuidFromRecordKey(key), erp.exhibition.id, erp.categoryId,erp.mode || 'test']);
        for (const photo of photos) tx.executeSql('SELECT lower(hex(randomblob(16))) AS key', [], (_tx: any, row: any) => {
          tx.executeSql('INSERT INTO erp_photos (clientPhotoId,recordKey,path,kind) VALUES (?,?,?,?)',
            [uuidFromRecordKey(row.rows.item(0).key), key, photo.path, photo.kind]);
        });
      });
    }
    if (scope) tx.executeSql('DELETE FROM erp_drafts WHERE scope=?',[scope]);
    else tx.executeSql('DELETE FROM visitor_draft WHERE id = 1');
  });
}); };
export const updateVisitor = (id: number, form: VisitorForm): Promise<void> => enqueue(async () => {
  let changed = false;
  await transaction(tx => {
    // ERP classification stays pinned to the original account and mapping.
    tx.executeSql(`UPDATE visitors SET ${[...formKeys, ...contactColumns].map(key => key + ' = ?').join(',')}, updatedAt = ? WHERE id = ?
      AND (NOT EXISTS (SELECT 1 FROM erp_outbox q WHERE q.recordKey=visitors.recordKey)
        OR (COALESCE(exhibitionId,'')=? AND COALESCE(clientType,'')=? AND COALESCE(visitorCategory,'')=?))${dataScope ? ' AND EXISTS (SELECT 1 FROM erp_outbox q WHERE q.recordKey=visitors.recordKey AND '+scopeClause()+')' : ''}`,
      [...formKeys.map(key => form[key]), ...contactValues(form), new Date().toISOString(), id, form.exhibitionId, form.clientType, form.visitorCategory,...scopeParams()],
      (_: any, result: any) => {
        changed = result.rowsAffected > 0;
        if (changed) tx.executeSql("UPDATE erp_outbox SET state='pending', error=NULL, revision=revision+1, attempts=0, nextAttemptAt=0 WHERE recordKey=(SELECT recordKey FROM visitors WHERE id=?)", [id]);
      });
  });
  if (!changed) throw new Error('Visitor no longer exists or ERP classification is locked');
});
const recordSelect = 'SELECT v.*, e.name AS exhibitionName, q.state AS erpState, q.error AS erpError, q.mode AS erpMode FROM visitors v LEFT JOIN exhibitions e ON v.exhibitionId = e.id LEFT JOIN erp_outbox q ON q.recordKey=v.recordKey';
// List/dashboard omit potentially lengthy raw OCR and internal index keys.
// Editing, exporting and backups continue reading the complete record.
const listSelect = `SELECT ${[...formKeys, 'id','recordKey','selfiePath','cardPhotos','createdAt','updatedAt'].map(key => 'v.' + key).join(',')}, e.name AS exhibitionName, q.state AS erpState, q.error AS erpError, q.mode AS erpMode FROM visitors v LEFT JOIN exhibitions e ON v.exhibitionId = e.id LEFT JOIN erp_outbox q ON q.recordKey=v.recordKey`;

export const getAllVisitors = (): Promise<VisitorRecord[]> => enqueue(async () => {
  const rows: VisitorRecord[] = [];
  await transaction(tx => tx.executeSql(recordSelect + ' WHERE '+scopeClause()+' ORDER BY v.createdAt DESC, v.id DESC', scopeParams(), (_: any, result: any) => {
    for (let i = 0; i < result.rows.length; i++) rows.push(hydrate(result.rows.item(i)));
  }));
  return rows;
});
export const getVisitorList = (): Promise<VisitorRecord[]> => enqueue(async () => {
  const rows: VisitorRecord[] = [];
  await transaction(tx => tx.executeSql(listSelect + ' WHERE '+scopeClause()+' ORDER BY v.createdAt DESC, v.id DESC', scopeParams(), (_: any, result: any) => {
    for (let i = 0; i < result.rows.length; i++) rows.push(hydrate(result.rows.item(i)));
  }));
  return rows;
});
export type DashboardSnapshot = { today: number; importantToday: number; total: number; activeEvent: string; activeName: string; activeCount: number; recent: VisitorRecord[] };
export const getDashboardSnapshot = (now = new Date()): Promise<DashboardSnapshot> => enqueue(async () => {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).toISOString();
  const snapshot: DashboardSnapshot = { today: 0, importantToday: 0, total: 0, activeEvent: '', activeName: '', activeCount: 0, recent: [] };
  await transaction(tx => {
    tx.executeSql('SELECT COUNT(*) AS total FROM visitors v LEFT JOIN erp_outbox q ON q.recordKey=v.recordKey WHERE '+scopeClause(), scopeParams(), (_: any, r: any) => { snapshot.total = r.rows.item(0).total; });
    tx.executeSql("SELECT COUNT(*) AS today, COALESCE(SUM(CASE WHEN leadImportance='Important' THEN 1 ELSE 0 END),0) AS importantToday FROM visitors v LEFT JOIN erp_outbox q ON q.recordKey=v.recordKey WHERE v.createdAt >= ? AND v.createdAt < ? AND "+scopeClause(), [start,end,...scopeParams()], (_: any, r: any) => {
      snapshot.today = r.rows.item(0).today;
      snapshot.importantToday = r.rows.item(0).importantToday;
    });
    tx.executeSql("SELECT e.id,e.name,(SELECT COUNT(*) FROM visitors v LEFT JOIN erp_outbox q ON q.recordKey=v.recordKey WHERE v.exhibitionId=e.id AND "+scopeClause()+") AS count FROM app_settings s JOIN exhibitions e ON s.value=e.id WHERE s.key='active_exhibition'", scopeParams(), (_: any,r:any) => {
      if (r.rows.length) { const row = r.rows.item(0); snapshot.activeEvent = row.id; snapshot.activeName = row.name; snapshot.activeCount = row.count; }
    });
    tx.executeSql(listSelect + ' WHERE '+scopeClause()+' ORDER BY v.createdAt DESC, v.id DESC LIMIT 3', scopeParams(), (_: any,r:any) => {
      for (let i=0;i<r.rows.length;i++) snapshot.recent.push(hydrate(r.rows.item(i)));
    });
  });
  return snapshot;
});
export const getVisitor = (id: number): Promise<VisitorRecord | null> => enqueue(async () => {
  let found: VisitorRecord | null = null;
  await transaction(tx => tx.executeSql(recordSelect + ' WHERE v.id = ? AND '+scopeClause(), [id,...scopeParams()], (_: any, result: any) => {
    if (result.rows.length) found = hydrate(result.rows.item(0));
  }));
  return found;
});
export const deleteVisitor = (id: number): Promise<VisitorRecord | null> => enqueue(async () => {
  let found: VisitorRecord | null = null;
  await transaction(tx => {
    tx.executeSql(recordSelect + ' WHERE v.id = ? AND '+scopeClause(), [id,...scopeParams()], (_: any, result: any) => {
      if (result.rows.length && !result.rows.item(0).erpState) found = hydrate(result.rows.item(0));
    });
    if (!dataScope) tx.executeSql('DELETE FROM visitors WHERE id = ? AND NOT EXISTS (SELECT 1 FROM erp_outbox q WHERE q.recordKey=visitors.recordKey)', [id]);
  });
  return found;
});
export const findDuplicateVisitor = (form: VisitorForm, excludeId?: number): Promise<VisitorRecord | undefined> => enqueue(async () => {
  const [email, secondEmail, phone, secondPhone] = contactValues(form);
  const emails = [...new Set([email, secondEmail].filter(Boolean))];
  const phones = [...new Set([phone, secondPhone].filter(Boolean))];
  const parts: string[] = [];
  const params: (string | number)[] = [];
  for (const [columns, keys] of [[['emailKey','secondaryEmailKey'], emails], [['phoneKey','secondaryPhoneKey'], phones]] as const) {
    if (!keys.length) continue;
    const slots = keys.map(() => '?').join(',');
    for (const column of columns) {
      parts.push(`v.${column} IN (${slots})`);
      params.push(...keys);
    }
  }
  if (!parts.length) return undefined;
  let found: VisitorRecord | undefined;
  const excluded = excludeId !== undefined ? ' AND v.id <> ?' : '';
  if (excludeId !== undefined) params.push(excludeId);
  await transaction(tx => tx.executeSql(listSelect + ' WHERE (' + parts.join(' OR ') + ')' + excluded + ' AND '+scopeClause()+' ORDER BY v.id DESC LIMIT 1', [...params,...scopeParams()], (_: any, r: any) => {
    if (r.rows.length) found = hydrate(r.rows.item(0));
  }));
  return found;
});
export const getExhibitions = (): Promise<Exhibition[]> => enqueue(async () => {
  const rows: Exhibition[] = [];
  await transaction(tx => tx.executeSql(dataScope ? 'SELECT e.* FROM exhibitions e JOIN erp_exhibition_links l ON l.localId=e.id WHERE l.company=? AND l.remoteId '+(dataScope.mode==='test'?'=':'<>')+' 2 ORDER BY e.createdAt DESC' : 'SELECT * FROM exhibitions ORDER BY createdAt DESC', dataScope?[dataScope.account.company]:[], (_: any, result: any) => {
    for (let i = 0; i < result.rows.length; i++) rows.push(result.rows.item(i));
  }));
  return rows;
});
export const getActiveExhibition = (): Promise<string> => enqueue(async () => {
  let id = '';
  await transaction(tx => tx.executeSql("SELECT e.id FROM app_settings s JOIN exhibitions e ON s.value = e.id WHERE s.key = 'active_exhibition'", [], (_: any, result: any) => {
    if (result.rows.length) id = result.rows.item(0).id;
  }));
  return id;
});
export const setActiveExhibition = (id: string): Promise<void> => enqueue(() => transaction(tx => {
  tx.executeSql("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('active_exhibition', ?)", [id]);
}));
export const createExhibition = (name: string, location: string): Promise<string> => enqueue(async () => {
  let id = '';
  await transaction(tx => {
    tx.executeSql('SELECT lower(hex(randomblob(16))) AS id', [], (_: any, result: any) => {
      id = result.rows.item(0).id;
      tx.executeSql('INSERT INTO exhibitions (id,name,location,createdAt) VALUES (?,?,?,?)', [id, name.trim(), location.trim(), new Date().toISOString()]);
      tx.executeSql("INSERT OR REPLACE INTO app_settings (key,value) VALUES ('active_exhibition',?)", [id]);
    });
  });
  return id;
});

export type RestoreRow = VisitorWrite & { recordKey: string; createdAt: string; updatedAt: string };
export const restoreVisitors = (exhibitions: Exhibition[], rows: RestoreRow[]): Promise<void> => enqueue(() => transaction(tx => {
  for (const event of exhibitions) {
    tx.executeSql('INSERT OR IGNORE INTO exhibitions (id,name,location,createdAt) VALUES (?,?,?,?)', [event.id,event.name,event.location,event.createdAt]);
  }
  // Callers remove records whose stable keys already exist; uniqueness also
  // ensures an unexpected conflict rolls the entire transaction back.
  for (const row of rows) insertRow(tx, row, row.recordKey, row.createdAt, row.updatedAt);
}));

export type ExhibitionReport = { exhibitionId: string; total: number; important: number; compage: number; intute: number };
export const getExhibitionReports = (): Promise<ExhibitionReport[]> => enqueue(async () => {
  const reports: ExhibitionReport[] = [];
  await transaction(tx => tx.executeSql(`
    SELECT COALESCE(exhibitionId,'') AS exhibitionId, COUNT(*) AS total,
      SUM(CASE WHEN leadImportance='Important' THEN 1 ELSE 0 END) AS important,
      SUM(CASE WHEN clientType='Compage' THEN 1 ELSE 0 END) AS compage,
      SUM(CASE WHEN clientType='Intute AI' THEN 1 ELSE 0 END) AS intute
    FROM visitors GROUP BY COALESCE(exhibitionId,'')
  `, [], (_:any,r:any) => {
    for(let i=0;i<r.rows.length;i++) reports.push(r.rows.item(i));
  }));
  return reports;
});

// ERP references are account-scoped; only the active registration binding is
// global to the device. No passwords or bearer tokens enter SQLite.
export const cacheERPReference = (ref: ERPReference): Promise<void> => enqueue(() => transaction(tx => {
  tx.executeSql('INSERT OR REPLACE INTO erp_reference (userId,company,payload) VALUES (?,?,?)', [ref.account.userId, ref.account.company, JSON.stringify(ref)]);
}));
export const readERPReference = (account: ERPAccount): Promise<ERPReference | null> => enqueue(async () => {
  let value: ERPReference | null = null;
  await transaction(tx => tx.executeSql('SELECT payload FROM erp_reference WHERE userId=? AND company=?', [account.userId, account.company], (_: any,r: any) => {
    if (r.rows.length) { try { value = JSON.parse(r.rows.item(0).payload); } catch {} }
  }));
  return value;
});
export const readERPRegistration = (): Promise<ERPRegistration | null> => enqueue(async () => {
  let value: ERPRegistration | null = null;
  await transaction(tx => tx.executeSql("SELECT value FROM app_settings WHERE key='erp_registration'", [], (_: any,r: any) => {
    if (r.rows.length) { try { value = JSON.parse(r.rows.item(0).value); } catch {} }
  }));
  return value;
});
export const clearERPRegistration = (): Promise<void> => enqueue(() => transaction(tx => {
  tx.executeSql("DELETE FROM app_settings WHERE key='erp_registration'");
}));
export const selectERPExhibition = (ref: ERPReference, id: number): Promise<ERPRegistration> => enqueue(async () => {
  validateSelection({ exhibitionId: id, categoryId: null }, ref.options, ref.exhibitions);
  const event = ref.exhibitions.find(e => e.id === id)!;
  let registration: ERPRegistration;
  await transaction(tx => {
    const save = (localId: string) => {
      registration = { mode: ref.mode || 'test', account: ref.account, exhibition: event, localExhibitionId: localId, categories: ref.options.categories, importance: ref.options.importance, categoryId: null };
      tx.executeSql("INSERT OR REPLACE INTO app_settings (key,value) VALUES ('erp_registration',?)", [JSON.stringify(registration)]);
      tx.executeSql("INSERT OR REPLACE INTO app_settings (key,value) VALUES ('active_exhibition',?)", [localId]);
    };
    tx.executeSql('SELECT localId FROM erp_exhibition_links WHERE company=? AND remoteId=?', [ref.account.company, id], (_: any,r: any) => {
      if (r.rows.length) save(r.rows.item(0).localId);
      else tx.executeSql('SELECT lower(hex(randomblob(16))) AS id', [], (_tx: any, ids: any) => {
        const localId = ids.rows.item(0).id;
        tx.executeSql('INSERT INTO exhibitions (id,name,location,createdAt) VALUES (?,?,?,?)', [localId,event.name,[event.venue,event.city].filter(Boolean).join(', '),new Date().toISOString()]);
        tx.executeSql('INSERT INTO erp_exhibition_links (company,remoteId,localId) VALUES (?,?,?)', [ref.account.company,id,localId]);
        save(localId);
      });
    });
  });
  return registration!;
});
export const getERPQueue = (account?: ERPAccount): Promise<ERPQueueRow[]> => enqueue(async () => {
  const rows: ERPQueueRow[] = [];
  await transaction(tx => tx.executeSql('SELECT q.* FROM erp_outbox q JOIN visitors v ON v.recordKey=q.recordKey' +
    (account ? ' WHERE q.userId=? AND q.company=?' : '') + ' ORDER BY v.createdAt, v.id',
    account ? [account.userId,account.company] : [], (_: any,r: any) => {
      for (let i=0;i<r.rows.length;i++) rows.push(r.rows.item(i));
    }));
  return rows;
});
export const getERPRecord = (key: string): Promise<VisitorRecord | null> => enqueue(async () => {
  let record: VisitorRecord | null = null;
  await transaction(tx => tx.executeSql(recordSelect+' WHERE v.recordKey=?',[key],(_: any,r: any) => {
    if(r.rows.length) record=hydrate(r.rows.item(0));
  }));
  return record;
});
export const getERPPhotos = (key: string): Promise<ERPQueuedPhoto[]> => enqueue(async () => {
  const rows: ERPQueuedPhoto[] = [];
  await transaction(tx => tx.executeSql('SELECT * FROM erp_photos WHERE recordKey=? AND uploaded=0',[key],(_: any,r: any)=>{
    for(let i=0;i<r.rows.length;i++) rows.push(r.rows.item(i));
  }));
  return rows;
});
export const checkpointERPLead = (key: string, revision: number, id: number, duplicate: number | null): Promise<void> => enqueue(() => transaction(tx => {
  tx.executeSql('UPDATE erp_outbox SET erpLeadId=?,duplicateOf=?,syncedRevision=? WHERE recordKey=?',[id,duplicate,revision,key]);
}));
export const checkpointERPPhoto = (id: string): Promise<void> => enqueue(() => transaction(tx => {
  tx.executeSql('UPDATE erp_photos SET uploaded=1 WHERE clientPhotoId=?',[id]);
}));
export const finishERPRecord = (key: string, revision: number): Promise<void> => enqueue(() => transaction(tx => {
  tx.executeSql("UPDATE erp_outbox SET state='synced',error=NULL,attempts=0,nextAttemptAt=0 WHERE recordKey=? AND revision=? AND NOT EXISTS (SELECT 1 FROM erp_photos WHERE recordKey=? AND uploaded=0)",[key,revision,key]);
}));
export const failERPRecord = (key: string, revision: number, error: string, retryAt: number): Promise<void> => enqueue(() => transaction(tx => {
  tx.executeSql("UPDATE erp_outbox SET state=?,error=?,attempts=attempts+1,nextAttemptAt=? WHERE recordKey=? AND revision=?",[retryAt?'pending':'failed',error,retryAt,key,revision]);
}));
export const retryERPFailed = (account: ERPAccount, mode?: ERPMode): Promise<void> => enqueue(() => transaction(tx => {
  tx.executeSql("UPDATE erp_outbox SET state='pending',error=NULL,attempts=0,nextAttemptAt=0 WHERE userId=? AND company=? AND state='failed'"+(mode?' AND mode=?':''),[account.userId,account.company,...(mode?[mode]:[])]);
}));

export const getLocalERPLead = (leadId: number): Promise<VisitorRecord | null> => enqueue(async()=>{
  let record: VisitorRecord | null = null;
  await transaction(tx=>tx.executeSql(recordSelect+' WHERE q.erpLeadId=? AND '+scopeClause(),[leadId,...scopeParams()],(_:any,r:any)=>{if(r.rows.length)record=hydrate(r.rows.item(0));}));
  return record;
});
