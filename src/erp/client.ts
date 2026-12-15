import { isERPId, isUUID } from './contract';
import type {
  EmployeeSession, ERPOptions, ERPExhibition, VisitorMatch, VisitorPayload, VisitorPatch,
  VisitorCreated, VisitorSaved, VisitorDetails, ERPPhoto, PhotoKind,
} from './contract';

const BASE = 'https://api.intute.biz/api';
const EXHIBITION = '/exhibition-app';
export type ErrorAction = 'retry' | 'sign-in' | 'fix' | 'forbidden';
export class ERPError extends Error {
  constructor(public status: number, public code: string, public field?: string, public permissionMessage?: string) {
    // Do not include server-provided text that might contain a password or visitor PII.
    super('ERP request failed (' + code + ')');
    this.name = 'ERPError';
  }
  get action(): ErrorAction {
    if (this.status === 0 || this.status === 429 || this.status >= 500) return 'retry';
    if (this.status === 403 && ['AUTH_INVALID_TOKEN', 'AUTH_INVALID_USER', 'SESSION_ENDED'].includes(this.code)) return 'sign-in';
    if (this.status === 403) return 'forbidden';
    return 'fix';
  }
}

export function retryDelay(attempt: number): number {
  return Math.min(900_000, 30_000 * 2 ** Math.max(0, Math.min(5, attempt)));
}

type Transport = typeof fetch;
type PhotoInput = { uri: string; name: string; type: 'image/jpeg' | 'image/png' | 'image/webp'; bytes: number; kind: PhotoKind; clientPhotoId: string };

// No network activity until explicitly constructed with productionEnabled.
// Tests inject a fake transport; the production gate remains closed by default.
export function createERPClient(config: {
  appVersion: string; productionEnabled?: boolean; transport?: Transport; timeoutMs?: number;
}) {
  if (!config.appVersion.trim()) throw new Error('ERP app version is required.');
  const controllers = new Set<AbortController>();
  const transport: Transport = config.transport ?? ((input, init) => fetch(input, init));
  async function request<T>(path: string, method: string, token?: string, data?: object | FormData, image = false): Promise<T> {
    if (!config.productionEnabled) throw new ERPError(400, 'ERP_DISABLED');
    if (path !== '/auth/login' && !token) throw new ERPError(401, 'AUTH_NO_TOKEN');
    const headers: Record<string, string> = { 'X-App-Version': config.appVersion, Accept: image ? 'image/*' : 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const multipart = data instanceof FormData;
    if (!multipart) headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    controllers.add(controller);
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs ?? 30_000);
    try {
      const response = await transport(BASE + path, {
        method, headers, signal: controller.signal,
        body: data ? (multipart ? data as FormData : JSON.stringify(data)) : undefined,
      });
      if (image && response.ok) {
        const contentType = response.headers.get('content-type') || '';
        if (!/^image\/(jpeg|png|webp)(?:;|$)/i.test(contentType)) throw new ERPError(502, 'INVALID_PHOTO_RESPONSE');
        return await response.blob() as T;
      }
      let result: any;
      try { result = await response.json(); } catch {
        if (response.ok) throw new ERPError(502, 'INVALID_RESPONSE');
      }
      if (!response.ok) throw new ERPError(response.status,
        typeof result?.code === 'string' && /^[A-Z0-9_]+$/.test(result.code) ? result.code : 'HTTP_' + response.status,
        typeof result?.field === 'string' && /^[a-z_]+$/.test(result.field) ? result.field : undefined,
        // Latest ERP contract asks the app to show the access-denial message.
        // Bound it; do not attach the text to logged errors or queue records.
        response.status === 403 && result?.code === 'PERM_DENIED' && typeof result.error === 'string'
          ? result.error.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300) : undefined);
      return result as T;
    } catch (error) {
      if (error instanceof ERPError) throw error;
      throw new ERPError(0, 'NETWORK_ERROR');
    } finally { clearTimeout(timeout); controllers.delete(controller); }
  }
  function leadPath(id: number) {
    if (!isERPId(id)) throw new Error('Invalid ERP lead ID.');
    return EXHIBITION + '/visitors/' + id;
  }
  function validateSaved(result: VisitorSaved): void {
    if (result?.success !== true || !isERPId(result.erp_lead_id)) throw new ERPError(502, 'INVALID_RESPONSE');
  }
  return {
    cancelPending() { for (const controller of controllers) controller.abort(); },
    async login(email: string, password: string): Promise<EmployeeSession> {
      const result = await request<EmployeeSession>('/auth/login', 'POST', undefined, { email: email.trim(), password });
      // The login role does not decide exhibition access. The ERP options
      // endpoint authorizes employee/admin/sales/HR and rejects other logins.
      if (typeof result?.role !== 'string' || !result.role.trim() || typeof result.token !== 'string' || !result.token || !isERPId(result.user_id) || typeof result.name !== 'string') throw new ERPError(502, 'INVALID_RESPONSE');
      return result;
    },
    async options(token: string) {
      const result = await request<ERPOptions>(EXHIBITION + '/options', 'GET', token);
      if (!['compage', 'ia'].includes(result?.client?.value) || !Array.isArray(result.categories) || !result.categories.every(c => isERPId(c?.id) && typeof c.name === 'string') || !Array.isArray(result.importance) || !Array.isArray(result.statuses)) throw new ERPError(502, 'INVALID_RESPONSE');
      return result;
    },
    async exhibitions(token: string) {
      const result = await request<ERPExhibition[]>(EXHIBITION + '/exhibitions', 'GET', token);
      if (!Array.isArray(result) || !result.every(e => isERPId(e?.id) && typeof e.name === 'string')) throw new ERPError(502, 'INVALID_RESPONSE');
      return result;
    },
    async lookup(token: string, email: string, mobile: string) {
      const params = [];
      if (email.trim()) params.push('email=' + encodeURIComponent(email.trim()));
      if (mobile.trim()) params.push('mobile=' + encodeURIComponent(mobile.trim()));
      if (!params.length) throw new ERPError(400, 'INVALID_INPUT');
      const result = await request<VisitorMatch[]>(EXHIBITION + '/visitors/lookup?' + params.join('&'), 'GET', token);
      if (!Array.isArray(result) || !result.every(v => isERPId(v?.erp_lead_id))) throw new ERPError(502, 'INVALID_RESPONSE');
      return result;
    },
    async createVisitor(token: string, payload: VisitorPayload) {
      if (!isUUID(payload.client_visitor_id)) throw new Error('Invalid visitor UUID.');
      const result = await request<VisitorCreated>(EXHIBITION + '/visitors', 'POST', token, payload);
      validateSaved(result);
      if (typeof result.created !== 'boolean') throw new ERPError(502, 'INVALID_RESPONSE');
      return result;
    },
    async updateVisitor(token: string, id: number, payload: VisitorPatch) {
      const result = await request<VisitorSaved>(leadPath(id), 'PATCH', token, payload);
      validateSaved(result);
      if (result.erp_lead_id !== id) throw new ERPError(502, 'INVALID_RESPONSE');
      return result;
    },
    getVisitor(token: string, id: number) {
      return request<VisitorDetails>(leadPath(id), 'GET', token);
    },
    getPhoto(token: string, photoId: number): Promise<Blob> {
      if (!isERPId(photoId)) throw new Error('Invalid ERP photo ID.');
      // Construct the private ERP URL from a numeric ID; never send a bearer
      // token to a server-provided URL or arbitrary third-party host.
      return request<Blob>(EXHIBITION + '/photos/' + photoId, 'GET', token, undefined, true);
    },
    async uploadPhoto(token: string, id: number, photo: PhotoInput) {
      if (!isUUID(photo.clientPhotoId)) throw new Error('Invalid photo UUID.');
      if (!Number.isFinite(photo.bytes) || photo.bytes <= 0 || photo.bytes > 10_000_000) throw new ERPError(413, 'FILE_TOO_LARGE');
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type)) throw new ERPError(415, 'INVALID_FILE_TYPE');
      const form = new FormData();
      // React Native supports file objects with uri, name and MIME type.
      form.append('photo', { uri: photo.uri, name: photo.name, type: photo.type } as unknown as Blob);
      form.append('kind', photo.kind);
      form.append('client_photo_id', photo.clientPhotoId);
      const result = await request<{ success: true; photo: ERPPhoto }>(leadPath(id) + '/photos', 'POST', token, form);
      if (result?.success !== true || !isERPId(result.photo?.id)) throw new ERPError(502, 'INVALID_RESPONSE');
      return result;
    },
  };
}
