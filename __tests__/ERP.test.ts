import { buildVisitorPayload, toVisitorPatch, uuidFromRecordKey, validateSelection } from '../src/erp/contract';
import { createERPClient, ERPError, retryDelay } from '../src/erp/client';
import type { VisitorRecord } from '../Database/visitorDB';

const record: VisitorRecord = {
  id: 1, recordKey: '00112233445566778899aabbccddeeff',
  name: ' Test Visitor ', email: 'TEST@example.com', whatsapp: '+91 98765 43210',
  company: 'Test Co', designation: 'Manager', secondaryEmail: 'extra@example.com',
  secondaryPhone: '1234567890', companyWebsite: 'https://example.com', personalWebsite: '',
  comments: 'Notes', visitorCategory: 'OEM', leadImportance: 'Not Important', clientType: 'Compage',
  exhibitionId: 'local-only', exhibitionName: 'Local exhibition', selfiePath: null, cardPhotos: [],
  raw_ocr: 'RAW', createdAt: '2026-12-15T10:30:00+05:30', updatedAt: '2026-12-15T10:30:00+05:30',
};
const selection = { exhibitionId: 7, categoryId: 3 };
const payload = buildVisitorPayload(record, selection);
const response = (body: object, status = 200) => ({ ok: status < 400, status, json: async () => body } as Response);
const fakeClient = () => {
  const transport = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>();
  const client = createERPClient({ appVersion: '1.0', productionEnabled: true, transport });
  return { client, transport };
};

test('maps only supported fields and uses explicit ERP IDs', () => {
  expect(payload).toEqual({
    client_visitor_id: '00112233-4455-4677-8899-aabbccddeeff', exhibition_id: 7,
    registered_at: '2026-12-15T05:00:00.000+00:00', name: 'Test Visitor',
    designation: 'Manager', email: 'test@example.com', mobile: '+91 98765 43210',
    company_name: 'Test Co', category_id: 3, importance: 'not_important',
    comments: 'Notes', card_ocr_text: 'RAW',
  });
  expect(buildVisitorPayload({ ...record, name: 'Edited' }, selection).client_visitor_id).toBe(payload.client_visitor_id);
  expect(uuidFromRecordKey(record.recordKey)).toBe(payload.client_visitor_id);
  expect(toVisitorPatch(payload)).not.toHaveProperty('client_visitor_id');
  expect(toVisitorPatch(payload)).not.toHaveProperty('registered_at');
  expect(toVisitorPatch(buildVisitorPayload({ ...record, email: '' }, selection)).email).toBeNull();
});

test('refuses invalid fields and selections', () => {
  expect(() => buildVisitorPayload({ ...record, name: '' }, selection)).toThrow('Name');
  expect(() => buildVisitorPayload({ ...record, email: 'wrong' }, selection)).toThrow('Email');
  expect(() => buildVisitorPayload({ ...record, whatsapp: '123' }, selection)).toThrow('Mobile');
  expect(() => buildVisitorPayload(record, { exhibitionId: 0, categoryId: null })).toThrow('ID');
  expect(() => validateSelection(selection, { client: { value: 'compage', label: 'Compage' }, importance: [], categories: [], statuses: [] }, [])).toThrow('exhibition');
});

test('production calls are disabled by default', async () => {
  const transport = jest.fn();
  const client = createERPClient({ appVersion: '1.0', transport });
  await expect(client.login('test@example.com', 'fake-password')).rejects.toMatchObject({ code: 'ERP_DISABLED' });
  expect(transport).not.toHaveBeenCalled();
});

test('login and authenticated requests use the documented headers', async () => {
  const { client, transport } = fakeClient();
  transport.mockResolvedValueOnce(response({ role: 'employee', user_id: 10, name: 'Test', token: 'fake-token' }));
  await client.login('test@example.com', 'fake-password');
  expect(transport.mock.calls[0][0]).toBe('https://api.intute.biz/api/auth/login');
  expect(transport.mock.calls[0][1]?.headers).toEqual({ 'X-App-Version': '1.0', Accept: 'application/json', 'Content-Type': 'application/json' });
  transport.mockResolvedValueOnce(response([]));
  await client.lookup('fake-token', 'a+b@example.com', '+91 1234567890');
  expect(transport.mock.calls[1][0]).toContain('email=a%2Bb%40example.com&mobile=%2B91%201234567890');
  expect(transport.mock.calls[1][1]?.headers).toMatchObject({ Authorization: 'Bearer fake-token', 'X-App-Version': '1.0' });
});

test('retries submit the identical UUID and preserve duplicate flags', async () => {
  const { client, transport } = fakeClient();
  transport.mockRejectedValueOnce(new Error('offline'));
  await expect(client.createVisitor('fake-token', payload)).rejects.toMatchObject({ action: 'retry' });
  transport.mockResolvedValueOnce(response({ success: true, erp_lead_id: 42, created: false, possible_duplicate_of: 10 }));
  expect(await client.createVisitor('fake-token', payload)).toMatchObject({ erp_lead_id: 42, possible_duplicate_of: 10 });
  expect(transport.mock.calls[0][1]?.body).toBe(transport.mock.calls[1][1]?.body);
});

test('distinguishes expired tokens, maintenance, validation and permission errors', async () => {
  const { client, transport } = fakeClient();
  for (const [status, code, action] of [
    [403, 'AUTH_INVALID_TOKEN', 'sign-in'], [503, 'MAINTENANCE', 'retry'],
    [403, 'PERM_DENIED', 'forbidden'], [400, 'INVALID_INPUT', 'fix'], [409, 'CLIENT_ID_CONFLICT', 'fix'],
  ] as const) {
    transport.mockResolvedValueOnce(response({ code, error: 'untrusted text', field: 'email' }, status));
    await expect(client.createVisitor('fake-token', payload)).rejects.toMatchObject({ status, code, action, field: 'email' });
  }
  expect(new ERPError(429, 'RATE_LIMIT_EXCEEDED').action).toBe('retry');
  expect(retryDelay(0)).toBe(30_000);
  expect(retryDelay(99)).toBe(900_000);
});

test('rejects invalid server responses and invalid photos', async () => {
  const { client, transport } = fakeClient();
  transport.mockResolvedValueOnce(response({ success: true }));
  await expect(client.createVisitor('fake-token', payload)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  await expect(client.uploadPhoto('fake-token', 42, {
    uri: 'file:///test.jpg', name: 'test.jpg', type: 'image/jpeg', bytes: 10_000_001,
    kind: 'card', clientPhotoId: payload.client_visitor_id,
  })).rejects.toMatchObject({ code: 'FILE_TOO_LARGE' });
  expect(transport).toHaveBeenCalledTimes(1);
});

test('ERP permissions are determined by the exhibition endpoint and expose bounded denial message', async () => {
  const {client,transport}=fakeClient();
  transport.mockResolvedValueOnce(response({role:'admin',user_id:10,name:'Test',token:'fake-token'}));
  expect((await client.login('test@example.com','fake-password')).role).toBe('admin');
  transport.mockResolvedValueOnce(response({code:'PERM_DENIED',error:'Use your own employee login.'},403));
  await expect(client.options('fake-token')).rejects.toMatchObject({code:'PERM_DENIED',permissionMessage:'Use your own employee login.',action:'forbidden'});
});

test('private photo retrieval sends the token and app version only to the ERP photo route',async()=>{
  const {client,transport}=fakeClient();
  const blob={size:100,type:'image/jpeg'} as Blob;
  transport.mockResolvedValueOnce({ok:true,status:200,headers:{get:()=> 'image/jpeg'},blob:async()=>blob} as unknown as Response);
  expect(await client.getPhoto('fake-token',88)).toBe(blob);
  expect(transport.mock.calls[0][0]).toBe('https://api.intute.biz/api/exhibition-app/photos/88');
  expect(transport.mock.calls[0][1]?.headers).toMatchObject({Authorization:'Bearer fake-token','X-App-Version':'1.0',Accept:'image/*'});
});
