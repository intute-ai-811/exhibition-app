import { syncAccount } from '../src/erp/sync';
import { ERPError, createERPClient } from '../src/erp/client';
import * as db from '../Database/visitorDB';
import { preparePhoto } from '../src/erp/device';
import type { ERPAccount, ERPQueueRow, ERPQueuedPhoto } from '../src/erp/types';

jest.mock('../Database/visitorDB', () => ({
  getERPQueue: jest.fn(), getERPRecord: jest.fn(), getERPPhotos: jest.fn(),
  checkpointERPLead: jest.fn(), checkpointERPPhoto: jest.fn(), finishERPRecord: jest.fn(), failERPRecord: jest.fn(),
}));
jest.mock('../src/erp/device', () => ({ preparePhoto: jest.fn() }));
const account: ERPAccount = {userId:10,company:'compage',name:'Test Employee'};
const recordKey = '00112233445566778899aabbccddeeff';
const clientVisitorId = '00112233-4455-4677-8899-aabbccddeeff';
const row: ERPQueueRow = {
  recordKey,userId:10,company:'compage',clientVisitorId,exhibitionId:2,categoryId:3,
  state:'pending',error:null,erpLeadId:null,revision:1,syncedRevision:0,duplicateOf:null,attempts:0,nextAttemptAt:0,
};
const photo: ERPQueuedPhoto = {recordKey,clientPhotoId:'11112233-4455-4677-8899-aabbccddeeff',path:'/front.jpg',kind:'card',uploaded:0};
const mock = <T extends (...args: any[])=>any>(fn:T) => fn as jest.MockedFunction<T>;
function client() {
  return {
    getVisitor: jest.fn(async () => ({erp_lead_id:99,client_visitor_id:clientVisitorId,client:'compage',exhibition:{id:2}})),
    createVisitor: jest.fn(async () => ({success:true,erp_lead_id:99,created:true,possible_duplicate_of:null})),
    updateVisitor: jest.fn(async () => ({success:true,erp_lead_id:99,possible_duplicate_of:null})),
    uploadPhoto: jest.fn(async () => ({success:true,photo:{id:1,kind:'card',url:'test'}})),
  };
}
beforeEach(() => {
  jest.clearAllMocks();
  mock(db.getERPQueue).mockResolvedValue([row]);
  mock(db.getERPRecord).mockResolvedValue({
    id:1,recordKey,name:'TEST QA',email:'qa@example.com',whatsapp:'',company:'',designation:'',
    secondaryEmail:'',secondaryPhone:'',companyWebsite:'',personalWebsite:'',comments:'',
    visitorCategory:'OEM',leadImportance:'Average',clientType:'Compage',exhibitionId:'local',
    exhibitionName:'TEST',selfiePath:null,cardPhotos:[photo.path],raw_ocr:'',
    createdAt:'2026-12-15T10:00:00Z',updatedAt:'2026-12-15T10:00:00Z',
  });
  mock(db.getERPPhotos).mockResolvedValue([photo]);
  mock(preparePhoto).mockResolvedValue({input:{uri:'file:///front.jpg',name:'front.jpg',type:'image/jpeg',bytes:100,kind:'card',clientPhotoId:photo.clientPhotoId},cleanup:jest.fn(async()=>{})});
});
const run = (c: ReturnType<typeof client>, active = () => true) => syncAccount(c as unknown as ReturnType<typeof createERPClient>,account,'fake-token',active,2);

test('checkpoints ERP ID before uploading photos and marks complete last', async () => {
  const c=client();
  expect(await run(c)).toBe('done');
  expect(db.getERPQueue).toHaveBeenCalledWith(account);
  expect(c.createVisitor).toHaveBeenCalledWith('fake-token',expect.objectContaining({client_visitor_id:clientVisitorId}));
  expect(db.checkpointERPLead).toHaveBeenCalledWith(recordKey,1,99,null);
  expect(c.uploadPhoto).toHaveBeenCalledWith('fake-token',99,expect.objectContaining({clientPhotoId:photo.clientPhotoId}));
  expect(db.checkpointERPPhoto).toHaveBeenCalledWith(photo.clientPhotoId);
  expect(db.finishERPRecord).toHaveBeenCalledWith(recordKey,1);
  expect(mock(db.checkpointERPLead).mock.invocationCallOrder[0]).toBeLessThan(c.uploadPhoto.mock.invocationCallOrder[0]);
});

test('resumes photo upload without resending unchanged lead after interruption',async()=>{
  mock(db.getERPQueue).mockResolvedValue([{...row,erpLeadId:99,syncedRevision:1}]);
  const c=client();
  expect(await run(c)).toBe('done');
  expect(c.createVisitor).not.toHaveBeenCalled();expect(c.updateVisitor).not.toHaveBeenCalled();
  expect(c.uploadPhoto).toHaveBeenCalledTimes(1);
});

test('edits use PATCH and transient errors preserve pending retry', async()=>{
  mock(db.getERPQueue).mockResolvedValue([{...row,erpLeadId:99,syncedRevision:1,revision:2}]);
  const c=client();
  c.updateVisitor.mockRejectedValueOnce(new ERPError(503,'MAINTENANCE'));
  expect(await run(c)).toBe('retry');
  expect(c.createVisitor).not.toHaveBeenCalled();
  expect(db.failERPRecord).toHaveBeenCalledWith(recordKey,2,'MAINTENANCE',expect.any(Number));
  expect(db.finishERPRecord).not.toHaveBeenCalled();
});

test('expired auth stops without marking data failed; inactive worker sends nothing', async()=>{
  const c=client();c.createVisitor.mockRejectedValueOnce(new ERPError(403,'SESSION_ENDED'));
  expect(await run(c)).toBe('sign-in');
  expect(db.failERPRecord).not.toHaveBeenCalled();
  expect(await run(c,()=>false)).toBe('stopped');
  expect(c.createVisitor).toHaveBeenCalledTimes(1);
});

test('waits for a persisted backoff deadline without sending later records',async()=>{
  mock(db.getERPQueue).mockResolvedValue([{...row,nextAttemptAt:Date.now()+60_000},{...row,recordKey:'next'}]);
  const c=client();
  expect(await run(c)).toBe('retry');
  expect(c.createVisitor).not.toHaveBeenCalled();
});

test('test mode never sends other exhibitions or accounts', async()=>{
  mock(db.getERPQueue).mockResolvedValue([{...row,exhibitionId:8},{...row,userId:20},{...row,company:'ia'}]);
  const c=client();
  expect(await run(c)).toBe('done');
  expect(c.createVisitor).not.toHaveBeenCalled();
  expect(c.uploadPhoto).not.toHaveBeenCalled();
});
test('test mode rejects real contact data before any ERP write', async()=>{
  const original=await db.getERPRecord(recordKey);
  mock(db.getERPRecord).mockResolvedValue({...original!, name:'Real Visitor',email:'person@business.com'});
  const c=client();
  expect(await run(c)).toBe('done');
  expect(c.createVisitor).not.toHaveBeenCalled();
  expect(db.failERPRecord).toHaveBeenCalledWith(recordKey,1,'TEST_DATA_REQUIRED',0);
});
test('test mode blocks a remotely moved or mismatched lead before patch or photo',async()=>{
  mock(db.getERPQueue).mockResolvedValue([{...row,erpLeadId:99,syncedRevision:1,revision:2}]);
  const c=client();c.getVisitor.mockResolvedValueOnce({erp_lead_id:99,client_visitor_id:clientVisitorId,client:'compage',exhibition:{id:8}});
  expect(await run(c)).toBe('done');
  expect(c.updateVisitor).not.toHaveBeenCalled();
  expect(c.uploadPhoto).not.toHaveBeenCalled();
  expect(db.failERPRecord).toHaveBeenCalledWith(recordKey,2,'TEST_LEAD_MISMATCH',0);
});

test('live mode sends only live records, never test records',async()=>{
  const real={...row,recordKey:'live',mode:'live' as const,exhibitionId:8};
  mock(db.getERPQueue).mockResolvedValue([row,real]);
  const record=await db.getERPRecord(recordKey);
  mock(db.getERPRecord).mockResolvedValue({...record!,name:'Real Visitor',email:'visitor@company.com'});
  mock(db.getERPPhotos).mockResolvedValue([]);
  const c=client();
  expect(await syncAccount(c as unknown as ReturnType<typeof createERPClient>,account,'fake-token',()=>true,0,'live')).toBe('done');
  expect(c.createVisitor).toHaveBeenCalledTimes(1);
  expect(c.createVisitor).toHaveBeenCalledWith('fake-token',expect.objectContaining({exhibition_id:8,name:'Real Visitor'}));
  expect(db.getERPRecord).toHaveBeenCalledWith('live');
});
