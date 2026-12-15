import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Alert, Text } from 'react-native';
import App from '../App';
import * as db from '../Database/visitorDB';
import { signOutERP, runERP } from '../src/erp/service';
import { clearSession } from '../src/erp/device';
import type { ERPRegistration } from '../src/erp/types';

const testEvent={id:2,name:'TEST – ExhibitionApp integration',venue:'Hall',city:'Delhi',start_date:'2026-12-15',end_date:'2026-12-20'};
const liveEvent={...testEvent,id:8,name:'Live Expo'};
let selected:ERPRegistration|null=null;
const originalFetch=globalThis.fetch;
const response=(value:object)=>({ok:true,status:200,json:async()=>value} as Response);
beforeEach(async()=>{
  selected=null;
  jest.clearAllMocks();
  await clearSession();
  (db.readERPRegistration as jest.Mock).mockImplementation(async()=>selected);
  (db.selectERPExhibition as jest.Mock).mockImplementation(async(ref,id)=>{
    selected={mode:ref.mode,account:ref.account,exhibition:ref.exhibitions.find((e:any)=>e.id===id),localExhibitionId:'local',categories:ref.options.categories,importance:ref.options.importance,categoryId:null};
    return selected;
  });
  (db.clearERPRegistration as jest.Mock).mockImplementation(async()=>{selected=null;});
  globalThis.fetch=jest.fn(async(input)=>{
    const path=String(input);
    if(path.endsWith('/auth/login')) return response({role:'employee',token:'mock',name:'QA Employee',user_id:10});
    if(path.endsWith('/options')) return response({client:{value:'compage',label:'Compage'},categories:[{id:3,name:'OEM'}],importance:[{value:'average',label:'Average'}],statuses:[]});
    if(path.endsWith('/exhibitions')) return response([testEvent,liveEvent]);
    if(path.includes('/lookup?')) return response([]);
    throw new Error('Unexpected request in app test');
  }) as typeof fetch;
});
afterEach(async()=>{ await signOutERP();globalThis.fetch=originalFetch;jest.restoreAllMocks();});
const texts=(r:ReactTestRenderer.ReactTestRenderer)=>r.root.findAllByType(Text).map(n=>n.props.children);
const button=(r:ReactTestRenderer.ReactTestRenderer,label:string)=>r.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];
const field=(r:ReactTestRenderer.ReactTestRenderer,label:string)=>r.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onChangeText==='function')[0];
async function mount() {
  let renderer!:ReactTestRenderer.ReactTestRenderer;
  await act(async()=>{renderer=ReactTestRenderer.create(<App/>);});
  return renderer;
}
async function login(r:ReactTestRenderer.ReactTestRenderer) {
  await act(async()=>{field(r,'ERP email').props.onChangeText('test@example.com');field(r,'ERP password').props.onChangeText('fake-password');});
  await act(async()=>{button(r,'Sign in').props.onPress();});
}
test('login is mandatory, then ERP exhibition, then dashboard; logout locks it',async()=>{
  const r=await mount();
  expect(texts(r)).toContain('Employee sign-in');
  expect(texts(r)).not.toContain('Lead dashboard');
  expect(db.getDashboardSnapshot).not.toHaveBeenCalled();
  await login(r);
  expect(texts(r)).toContain('Choose exhibition');
  expect(button(r,'Select Live Expo')).toBeUndefined();
  await act(async()=>{button(r,'Select '+testEvent.name).props.onPress();});
  expect(texts(r)).toContain('Lead dashboard');
  expect(db.getDashboardSnapshot).toHaveBeenCalled();
  const logout=button(r,'Logout');
  expect(logout).toBeDefined();
  jest.spyOn(Alert,'alert').mockImplementation((_t,_m,buttons)=>buttons?.find(b=>b.text==='Logout')?.onPress?.());
  await act(async()=>{logout.props.onPress();});
  expect(texts(r)).toContain('Employee sign-in');
  expect(texts(r)).not.toContain('Lead dashboard');
  await act(async()=>r.unmount());
});
test('test registration saves account and mode through full screen flow',async()=>{
  const r=await mount();
  await login(r);
  await act(async()=>{button(r,'Select '+testEvent.name).props.onPress();});
  await act(async()=>{button(r,'Manual entry').props.onPress();});
  await act(async()=>{field(r,'Full name *').props.onChangeText('TEST QA Visitor');field(r,'Email address').props.onChangeText('qa@example.com');});
  jest.spyOn(Alert,'alert').mockImplementation((_t,_m,buttons)=>{buttons?.find(b=>b.text==='Confirm test data')?.onPress?.();});
  await act(async()=>{button(r,'Save visitor').props.onPress();});
  expect(db.insertVisitor).toHaveBeenCalledWith(expect.objectContaining({name:'TEST QA Visitor',email:'qa@example.com'}),expect.objectContaining({mode:'test',account:expect.objectContaining({userId:10}),exhibition:expect.objectContaining({id:2})}));
  await act(async()=>r.unmount());
});
test('live mode needs confirmation and never offers the test exhibition',async()=>{
  const r=await mount();
  await login(r);
  const alert=jest.spyOn(Alert,'alert').mockImplementation((_t,_m,buttons)=>buttons?.find(b=>b.text==='Enable live mode')?.onPress?.());
  const live=r.root.findAll(n=>n.props.accessibilityRole==='button'&&typeof n.props.onPress==='function').find(n=>n.findAllByType(Text).some(t=>t.props.children==='Live ERP'));
  expect(live).toBeDefined();
  await act(async()=>{live!.props.onPress();});
  expect(alert).toHaveBeenCalledWith('Enable live ERP?',expect.any(String),expect.any(Array));
  expect((globalThis.fetch as jest.Mock).mock.calls.filter(([url])=>String(url).endsWith('/auth/login'))).toHaveLength(1);
  expect(button(r,'Select '+testEvent.name)).toBeUndefined();
  await act(async()=>{button(r,'Select Live Expo').props.onPress();});
  expect(texts(r)).toContain('Lead dashboard');
  expect(db.setERPDataScope).toHaveBeenCalledWith(expect.objectContaining({userId:10}),'live');
  await act(async()=>r.unmount());
});

test('test-only account authenticates but cannot select live mode without an active live exhibition',async()=>{
  const r=await mount();
  const original=(globalThis.fetch as jest.Mock).getMockImplementation();
  (globalThis.fetch as jest.Mock).mockImplementation(async(input,init)=>String(input).endsWith('/exhibitions')?response([testEvent]):original!(input,init));
  await login(r);
  expect(texts(r)).toContain('Choose exhibition');
  expect(texts(r).some(t=>typeof t==='string'&&t.includes('Live ERP is unavailable'))).toBe(true);
  expect(r.root.findAll(n=>n.props.accessibilityRole==='button'&&typeof n.props.onPress==='function').some(n=>n.findAllByType(Text).some(t=>t.props.children==='Live ERP'))).toBe(false);
  await act(async()=>r.unmount());
});
test('invalid credentials and successful login with denied exhibition access are distinguished',async()=>{
  const r=await mount();
  (globalThis.fetch as jest.Mock).mockImplementation(async()=>({ok:false,status:401,json:async()=>({code:'AUTH_INVALID_CREDENTIALS'})}));
  await login(r);
  expect(texts(r).some(t=>typeof t==='string'&&t.includes('HTTP 401'))).toBe(true);
  (globalThis.fetch as jest.Mock).mockImplementation(async(input)=>String(input).endsWith('/auth/login')
    ?response({role:'employee',token:'mock',name:'QA',user_id:10})
    :({ok:false,status:403,json:async()=>({code:'PERM_DENIED',error:'Access denied'})}));
  await login(r);
  expect(texts(r).some(t=>typeof t==='string'&&t.includes('Credentials accepted, but ERP exhibition access'))).toBe(true);
  await act(async()=>r.unmount());
});

test('logout interrupts an active reference refresh, without restoring the prior session',async()=>{
  const r=await mount();
  await login(r);
  await act(async()=>{button(r,'Select '+testEvent.name).props.onPress();});
  const original=(globalThis.fetch as jest.Mock).getMockImplementation();
  (globalThis.fetch as jest.Mock).mockImplementation((input,init)=>String(input).endsWith('/options')
    ? new Promise((_resolve,reject)=>{init.signal.addEventListener('abort',()=>reject(new Error('aborted')));})
    : original!(input,init));
  let operation!:Promise<void>;
  await act(async()=>{operation=runERP(true);});
  expect(texts(r)).toContain('Lead dashboard');
  await act(async()=>{await signOutERP();await operation;});
  expect(texts(r)).toContain('Employee sign-in');
  expect(texts(r)).not.toContain('Lead dashboard');
  await act(async()=>r.unmount());
});
