import { AppState } from 'react-native';
import { useEffect, useState } from 'react';
import * as db from '../../Database/visitorDB';
import { ERP_TEST_ENABLED, ERP_APP_VERSION } from './config';
import { createERPClient, ERPError, retryDelay } from './client';
import type { EmployeeSession } from './contract';
import type { ERPAccount, ERPReference, ERPRegistration, ERPQueueRow, ERPMode } from './types';
import { saveSession, readSession, clearSession } from './device';
import { syncAccount } from './sync';
import { restrictReference } from './testPolicy';

const api = createERPClient({ appVersion: ERP_APP_VERSION, productionEnabled: ERP_TEST_ENABLED });
type UIState = {
  ready: boolean; mode: ERPMode; modes: ERPMode[]; account: ERPAccount | null; reference: ERPReference | null; registration: ERPRegistration | null;
  queue: ERPQueueRow[]; busy: boolean; message: string; signedIn: boolean;
};
let state: UIState = { ready: false, mode: 'test', modes: [], account: null, reference: null, registration: null, queue: [], busy: false, message: '', signedIn: false };
let employee: EmployeeSession | null = null;
let running = false;
let signingOut = false;
const idleWaiters: Array<()=>void> = [];
function finishOperation() {
  running=false;
  for(const resolve of idleWaiters.splice(0)) resolve();
  if(!signingOut) publish({busy:false});
}
function waitForIdle() { return running ? new Promise<void>(resolve=>idleWaiters.push(resolve)) : Promise.resolve(); }
function requireGeneration(epoch:number) { if(epoch!==generation || signingOut) throw new Error('Session changed'); }

let generation = 0;
let lastReferenceRefresh = 0;
let blocked = false;
let referenceRetryAt = 0;
let referenceAttempts = 0;
const listeners = new Set<(s: UIState) => void>();
function publish(patch: Partial<UIState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener(state);
}
export function useERPState() {
  const [snapshot, setSnapshot] = useState(state);
  useEffect(() => {
    listeners.add(setSnapshot);
    setSnapshot(state);
    return () => { listeners.delete(setSnapshot); };
  }, []);
  return snapshot;
}
const label = (error: unknown) => error instanceof ERPError
  ? error.code === 'PERM_DENIED'
    ? (error.permissionMessage || 'This login is not permitted to use ExhibitionApp.') + ' Sign in with your own permitted ERP login.'
    : error.status===401 && error.code!=='AUTH_NO_TOKEN'
      ? 'ERP rejected the credentials (HTTP 401 · '+error.code+'). Check the personal ERP email and password.'
      : error.action==='retry' ? 'ERP is unreachable or temporarily unavailable ('+error.code+').'
      : error.code
  : 'LOCAL_STORAGE_ERROR';
export async function refreshERPQueue() {
  // The signed-in employee sees their own queue only. Signed-out users see no
  // account-specific queue details; pending data remains on the device.
  const account = state.account;
  const rows = account ? await db.getERPQueue(account) : [];
  if (state.account === account) publish({ queue: rows.filter(q => (q.mode || 'test') === state.mode) });
}
async function loadReferences(session: EmployeeSession, epoch = generation, mode = state.mode) {
  const options = await api.options(session.token);
  requireGeneration(epoch);
  const exhibitions = await api.exhibitions(session.token);
  requireGeneration(epoch);
  const account: ERPAccount = { userId: session.user_id, name: session.name, company: options.client.value };
  if (employee && state.account && (state.account.userId !== account.userId || state.account.company !== account.company)) {
    throw new ERPError(403, 'PERM_DENIED');
  }
  const raw = { account, options, exhibitions, refreshedAt: new Date().toISOString() };
  const modes = (['test','live'] as ERPMode[]).filter(m=>restrictReference(raw,m).exhibitions.length>0);
  const ref = restrictReference(raw, mode);
  const registration = await db.readERPRegistration();
  if (registration && (registration.account.userId !== account.userId || registration.account.company !== account.company || (registration.mode || 'test') !== mode ||
      !ref.exhibitions.some(e => e.id === registration.exhibition.id))) await db.clearERPRegistration();
  requireGeneration(epoch);
  await db.cacheERPReference(ref);
  requireGeneration(epoch);
  await saveSession({ employee: session, account, mode });
  requireGeneration(epoch);
  const active = await db.readERPRegistration();
  // Refresh lists for newly opened drafts without changing older draft IDs.
  const fresh = active ? await db.selectERPExhibition(ref, active.exhibition.id) : null;
  requireGeneration(epoch);
  db.setERPDataScope(account, mode);
  publish({ account, mode, modes, reference: ref, registration: fresh, signedIn: true, message: ref.exhibitions.length ? (mode === 'test' ? 'Test exhibition available. Use fictional visitor data only.' : 'Choose your active ERP exhibition.') : mode==='live' ? 'Login succeeded, but ERP returned no active live exhibition for this account. Ask Rahul to assign a live exhibition.' : 'Login succeeded. This account has no dedicated test exhibition; select Live ERP if an active live exhibition is available.' });
  lastReferenceRefresh = Date.now(); referenceRetryAt = 0; referenceAttempts = 0;
}
async function expire() {
  employee = null; generation++;
  publish({ signedIn: false, account: null, reference: null, registration: null, queue: [], message: 'Session ended. Sign in again; queued records are safe.' });
  db.setERPDataScope(null);
  try { await clearSession(); } catch { publish({message:'Session locked. Secure storage could not be cleared; sign in again.'}); }
}
export async function signInERP(email: string, password: string, mode: ERPMode = 'test') {
  if (!ERP_TEST_ENABLED || running || signingOut || state.signedIn) return;
  const epoch = generation;
  let stage = 'login';
  running = true; publish({ busy: true, message: '', mode });
  try {
    const session = await api.login(email, password);
    requireGeneration(epoch);
    stage = 'access';
    // The employee's company is authoritative only after /options succeeds.
    await loadReferences(session,epoch,mode);
    requireGeneration(epoch);
    employee = session; generation++; blocked = false;
    await refreshERPQueue();
  } catch (error) {
    if (!signingOut && epoch===generation) publish({message: stage==='login'
      ? 'ERP sign-in failed: '+label(error)
      : 'Credentials accepted, but ERP exhibition access could not be loaded: '+label(error)});
  } finally { finishOperation(); }
  if (employee) void runERP();
}
export async function signOutERP() {
  if (signingOut) return;
  signingOut = true;
  generation++; employee = null;
  api.cancelPending();
  publish({ signedIn:false, account:null, reference:null, registration:null, modes:[], queue:[], busy:true,
    message:'Signing out safely…' });
  db.setERPDataScope(null);
  try {
    // Await any current storage checkpoint before removing the secure session.
    await waitForIdle();
    await clearSession();
    await db.clearERPRegistration();
    publish({message:'Signed out. Unsynced visitors are retained on this device.'});
  } catch (error) { publish({message:'Sign-out incomplete: '+label(error)}); }
  finally { signingOut=false; publish({busy:false}); }
}

export async function switchERPMode(mode: ERPMode) {
  if (!employee || !state.signedIn || running || signingOut || mode===state.mode || !state.modes.includes(mode)) return;
  const session=employee, epoch=generation;
  running=true; publish({busy:true,message:''});
  try { await loadReferences(session,epoch,mode); await refreshERPQueue(); }
  catch(error) {
    if(epoch===generation&&!signingOut) {
      if(error instanceof ERPError&&(error.action==='sign-in'||error.action==='forbidden')) await expire();
      else publish({message:'Could not switch mode: '+label(error)});
    }
  } finally {finishOperation();}
}
export async function chooseERPExhibition(id: number) {
  if (!state.reference || !employee || running || signingOut || !state.reference.exhibitions.some(e => e.id === id)) return;
  const epoch=generation;
  running = true; publish({ busy: true });
  try { const registration=await db.selectERPExhibition(state.reference, id); if(epoch===generation&&!signingOut) publish({registration,message:'ERP exhibition selected. New registrations will use this account.'}); }
  catch (error) { publish({ message: label(error) }); }
  finally { finishOperation(); }
}
export async function stopERPRegistration() {
  if (running) return;
  running = true; publish({ busy: true });
  try { await db.clearERPRegistration(); publish({ registration: null, message: 'New visitors will be saved locally only.' }); }
  catch (error) { publish({ message: label(error) }); }
  finally { finishOperation(); }
}
export async function runERP(force = false) {
  if (!ERP_TEST_ENABLED || running || signingOut || !employee || !state.account || blocked || (!force && Date.now() < referenceRetryAt)) return;
  const session = employee, account = state.account, epoch = generation;
  running = true; publish({ busy: true });
  try {
    const queue = await db.getERPQueue(account);
    const allowed = state.reference?.exhibitions[0]?.id;
    const firstPending = queue.find(q => q.state === 'pending' && (q.mode || 'test') === state.mode && (state.mode === 'live' || q.exhibitionId === allowed));
    const hasEligible = !!firstPending && firstPending.nextAttemptAt <= Date.now();
    // Re-check the exact dedicated event with ERP before each write batch.
    if (force || hasEligible || Date.now() - lastReferenceRefresh > 300_000) await loadReferences(session,epoch);
    requireGeneration(epoch);
    if (state.account?.company !== account.company || state.account?.userId !== account.userId) {
      blocked = true; publish({ message: 'ERP account changed. Sign out and sign in again.' }); return;
    }
    const testId = state.reference?.exhibitions[0]?.id;
    if (state.mode === 'test' && !testId) { publish({ message: 'Test exhibition unavailable; uploads are blocked.' }); await refreshERPQueue(); return; }
    const result = await syncAccount(api, account, session.token, () => epoch === generation && AppState.currentState !== 'background', testId || 0, state.mode);
    if (epoch!==generation || signingOut) return;
    if (result === 'sign-in') { await expire(); return; }
    publish({ message: result === 'retry' ? 'Connection unavailable. Retrying automatically.' : 'Sync queue checked.' });
    await refreshERPQueue();
  } catch (error) {
    if (epoch!==generation || signingOut) return;
    if (error instanceof ERPError && (error.action === 'sign-in' || error.action === 'forbidden')) { await expire(); publish({message: label(error)}); }
    else {
      referenceRetryAt = Date.now() + retryDelay(referenceAttempts++);
      blocked = error instanceof ERPError && error.action === 'forbidden';
      publish({ message: 'ERP unavailable: ' + label(error) });
    }
  } finally { finishOperation(); }
}
export async function retryFailedERP() {
  if (running || !state.account || !employee) return;
  try { await db.retryERPFailed(state.account,state.mode); await runERP(true); }
  catch (error) { publish({ message: label(error) }); }
}

// Existing drafts carry their original binding; a new draft never silently
// inherits a newly signed-in employee's identity after an account switch.
export async function registrationForNewDraft(): Promise<ERPRegistration | null> {
  if (!ERP_TEST_ENABLED) return null;
  const registration = await db.readERPRegistration();
  const reference = state.reference;
  if (!state.signedIn || !registration || !reference || (registration.mode || 'test') !== state.mode || reference.account.userId !== registration.account.userId ||
      reference.account.company !== registration.account.company || !reference.exhibitions.some(e => e.id === registration.exhibition.id)) return null;
  return registration;
}
export async function lookupERPVisitor(email: string, mobile: string) {
  if (!employee || !state.signedIn || (!email.trim() && !mobile.trim())) return [];
  const epoch = generation;
  const lookupClient = createERPClient({appVersion:ERP_APP_VERSION,productionEnabled:true,timeoutMs:5000});
  try {
    const matches = await lookupClient.lookup(employee.token,email,mobile);
    if (epoch !== generation) throw new Error('ERP session changed');
    return matches.filter(m => state.mode === 'test' ? m.exhibition?.id === 2 : m.exhibition?.id !== 2);
  } catch (error) {
    if (error instanceof ERPError && error.action === 'retry') return [];
    if (error instanceof ERPError && (error.action==='sign-in'||error.action==='forbidden')) await expire();
    throw error;
  }
}
export function notifyERPChanged() {
  if (ERP_TEST_ENABLED) void runERP();
}
export function startERPMonitor() {
  if (!ERP_TEST_ENABLED) return () => {};
  let alive = true;
  employee = null; blocked = false; db.setERPDataScope(null);
  publish({ready:false,signedIn:false,account:null,reference:null,registration:null,modes:[],queue:[],message:''});
  void (async () => {
    try {
      const session = await readSession();
      if (!alive || !session?.account) return;
      employee = session.employee;
      const cached = await db.readERPReference(session.account);
      const mode = session.mode === 'live' ? 'live' : 'test';
      const ref = cached && (cached.mode || 'test') === mode ? restrictReference(cached, mode) : null;
      const registration = await db.readERPRegistration();
      if (!alive) return;
      db.setERPDataScope(session.account, mode);
      publish({ account: session.account, signedIn: true, mode, modes:ref?.exhibitions.length?[mode]:[], reference: ref,
        registration: registration?.account.userId === session.account.userId && registration.account.company === session.account.company && (registration.mode || 'test') === mode && ref?.exhibitions.some(e=>e.id===registration.exhibition.id) ? registration : null });
      await refreshERPQueue();
      void runERP(true);
    } catch { employee = null; db.setERPDataScope(null); publish({ signedIn: false, account: null, registration: null, message: 'Secure session unavailable. Sign in again.' }); }
    finally { if (alive) publish({ ready: true }); }
  })();
  // Foreground polling reconnects automatically without requiring a native
  // network-state dependency; app resume also triggers an immediate check.
  const timer = setInterval(() => { if (AppState.currentState === 'active') void runERP(); }, 15_000);
  const sub = AppState.addEventListener('change', status => { if (status === 'active') void runERP(true); });
  return () => { alive = false; clearInterval(timer); sub.remove(); generation++; };
}

// Private photo browsing is scoped to the local record's account and mode.
// Never use an arbitrary photo URL from ERP or expose bearer tokens to UI.
export async function loadRemoteVisitor(localId: number) {
  const account=state.account, session=employee, epoch=generation;
  if (!account || !session || !state.signedIn) throw new Error('Sign in again.');
  const local=await db.getVisitor(localId);
  const row=local && (await db.getERPQueue(account)).find(q=>q.recordKey===local.recordKey && (q.mode||'test')===state.mode);
  if (epoch!==generation || !row?.erpLeadId) throw new Error('Visitor is not synced yet.');
  const remote=await api.getVisitor(session.token,row.erpLeadId);
  if (epoch!==generation || remote.client!==account.company || remote.erp_lead_id!==row.erpLeadId || remote.client_visitor_id!==row.clientVisitorId || remote.exhibition?.id!==row.exhibitionId) throw new Error('ERP record ownership changed.');
  return remote;
}
export async function loadRemotePhoto(localId: number, photoId: number): Promise<string> {
  const session=employee, epoch=generation;
  const remote=await loadRemoteVisitor(localId);
  if (!session || epoch!==generation || !remote.photos?.some(p=>p.id===photoId)) throw new Error('Photo not available.');
  const blob=await api.getPhoto(session.token,photoId);
  try {
    if (blob.size>10_000_000 || epoch!==generation) throw new Error('Photo unavailable.');
    const data=await new Promise<string>((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>typeof reader.result==='string'?resolve(reader.result):reject(new Error('Image unavailable'));
      reader.onerror=()=>reject(new Error('Image unavailable'));
      reader.readAsDataURL(blob);
    });
    if(epoch!==generation)throw new Error('Session changed.');
    return data;
  } finally { (blob as Blob & {close?:()=>void}).close?.(); }
}
