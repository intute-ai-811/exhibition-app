import type { VisitorRecord } from '../../Database/visitorDB';

export type Company = 'compage' | 'ia';
export type Importance = 'important' | 'average' | 'not_important';
export type VisitorStatus = 'new' | 'contacted' | 'converted' | 'dropped';
export type EmployeeSession = { role: string; token: string; name: string; user_id: number };
type Option<T extends string> = { value: T; label: string };
export type ERPOptions = {
  client: Option<Company>;
  categories: { id: number; name: string }[];
  importance: Option<Importance>[];
  statuses: Option<VisitorStatus>[];
};
export type ERPExhibition = { id: number; name: string; venue: string; city: string; start_date: string; end_date: string };
export type ERPSelection = { exhibitionId: number; categoryId: number | null };
export type VisitorPayload = {
  client_visitor_id: string; exhibition_id: number; registered_at: string; name: string;
  designation: string | null; email: string | null; mobile: string | null;
  company_name: string | null; category_id: number | null; importance: Importance;
  comments: string | null; card_ocr_text: string | null;
};
export type VisitorPatch = Partial<Omit<VisitorPayload, 'client_visitor_id' | 'registered_at'>>;
export type VisitorSaved = { success: true; erp_lead_id: number; possible_duplicate_of: number | null };
export type VisitorCreated = VisitorSaved & { created: boolean };
export type VisitorMatch = {
  erp_lead_id: number; client_visitor_id: string; name: string; company_name: string | null;
  email: string | null; mobile: string | null; exhibition: { id: number; name: string };
  registered_by: { user_id: number; name: string }; registered_at: string;
};
export type PhotoKind = 'selfie' | 'card' | 'other';
export type ERPPhoto = { id: number; kind: PhotoKind; url: string; created_at?: string };
export type VisitorDetails = VisitorMatch & {
  category: { id: number; name: string } | null; designation: string | null;
  importance: Importance; comments: string | null; card_ocr_text: string | null;
  client: Company; status: VisitorStatus; possible_duplicate_of: number | null;
  updated_by: { user_id: number; name: string } | null; photos: ERPPhoto[];
  created_at: string; updated_at: string;
};

export const isUUID = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export const isERPId = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

// The existing 128-bit recordKey is generated once by SQLite and preserved in
// backups. Derive the same RFC 4122 v4 ID on every retry, including after restore.
export function uuidFromRecordKey(key: string): string {
  if (!/^[a-f0-9]{32}$/i.test(key)) throw new Error('Invalid local visitor key');
  const k = key.toLowerCase();
  return [k.slice(0, 8), k.slice(8, 12), '4' + k.slice(13, 16),
    (8 + parseInt(k[16], 16) % 4).toString(16) + k.slice(17, 20), k.slice(20)].join('-');
}

export function validateSelection(selection: ERPSelection, options: ERPOptions, exhibitions: ERPExhibition[]) {
  if (!isERPId(selection.exhibitionId) || !exhibitions.some(e => e.id === selection.exhibitionId)) {
    throw new Error('Choose an exhibition from the ERP exhibition list.');
  }
  if (selection.categoryId !== null && (!isERPId(selection.categoryId) || !options.categories.some(c => c.id === selection.categoryId))) {
    throw new Error('Choose a category from the ERP category list.');
  }
}

function field(value: string, name: string, max: number): string | null {
  const trimmed = value.trim();
  if (Array.from(trimmed).length > max) throw new Error(name + ' exceeds the ERP length limit.');
  return trimmed || null;
}

// No local exhibition/category ID is assumed to be an ERP ID. The caller
// must supply a company-scoped selection that was validated against ERP options.
export function buildVisitorPayload(record: VisitorRecord, selection: ERPSelection): VisitorPayload {
  if (!isERPId(selection.exhibitionId) || (selection.categoryId !== null && !isERPId(selection.categoryId))) {
    throw new Error('Invalid ERP exhibition or category ID.');
  }
  const name = field(record.name, 'Name', 150);
  if (!name) throw new Error('Name is required.');
  const email = field(record.email, 'Email', 254)?.toLowerCase() ?? null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Email is invalid.');
  const mobile = record.whatsapp.trim() || null;
  if (mobile && (!/^[+\d\s()-]+$/.test(mobile) || !/^\d{7,15}$/.test(mobile.replace(/\D/g, '')))) throw new Error('Mobile is invalid.');
  const importance = record.leadImportance.trim().toLowerCase().replace(/\s+/g, '_') || 'average';
  if (!['important', 'average', 'not_important'].includes(importance)) throw new Error('Invalid lead importance.');
  const created = new Date(record.createdAt);
  if (!Number.isFinite(created.getTime())) throw new Error('Registration date is invalid.');
  return {
    client_visitor_id: uuidFromRecordKey(record.recordKey), exhibition_id: selection.exhibitionId,
    registered_at: created.toISOString().replace(/Z$/, '+00:00'), name,
    designation: field(record.designation, 'Designation', 150), email, mobile,
    company_name: field(record.company, 'Company', 200), category_id: selection.categoryId,
    importance: importance as Importance, comments: field(record.comments, 'Comments', 5000),
    card_ocr_text: field(record.raw_ocr, 'Card OCR', 10000),
  };
}

export function toVisitorPatch(payload: VisitorPayload): VisitorPatch {
  return {
    exhibition_id: payload.exhibition_id, name: payload.name, designation: payload.designation,
    email: payload.email, mobile: payload.mobile, company_name: payload.company_name,
    category_id: payload.category_id, importance: payload.importance,
    comments: payload.comments, card_ocr_text: payload.card_ocr_text,
  };
}
