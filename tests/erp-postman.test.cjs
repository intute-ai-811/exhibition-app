const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {randomUUID} = require('node:crypto');
const source = require('../ExhibitionApp_ERP.postman_collection.json');
const safe = require('../ExhibitionApp_ERP_TEST.postman_collection.json');
const getScript=(index,listen)=>safe.item[index].event.find(e=>e.listen===listen).script.exec.join('\n');
const execute=(index,listen,vars,body={},status=200,raw=safe.item[index].request.body?.raw)=>{
  const local={};
  let skipped=false;
  const pm={collectionVariables:{get:k=>vars[k],set:(k,v)=>{vars[k]=v;}},
    execution:{skipRequest:()=>{skipped=true;}},
    variables:{set:(k,v)=>{local[k]=v;},replaceIn:s=>s.replace(/\{\{(\w+)\}\}/g,(_m,k)=>local[k]??vars[k]??'')},
    request:{body:{raw}},response:{code:status,json:()=>body},
    test:()=>{},expect:()=>({to:{equal:()=>{}}})};
  try {vm.runInNewContext(getScript(index,listen),{pm,console:{warn:()=>{}},require:()=>({v4:randomUUID})});}
  catch(e){if(!skipped) throw e;}
  return skipped;
};
test('test collection preserves original nine operations, no credentials and only fixed ERP host',()=>{
  assert.equal(source.item.length,9); assert.equal(safe.item.length,9);
  assert.equal(safe.variable.find(v=>v.key==='token').value,'');
  assert.equal(safe.variable.find(v=>v.key==='password').value,'');
  assert.ok(safe.item.every(i=>i.request.url.raw.startsWith('https://api.intute.biz/api/')));
  assert.equal(JSON.parse(safe.item[4].request.body.raw).exhibition_id,2);
  assert.ok(safe.item[8].request.url.raw.endsWith('{{photoId}}'));
});
test('exact test exhibition is verified, never first result or duplicate name',()=>{
  const vars={token:'mock',company:'compage'};
  execute(2,'test',vars,[{id:1,name:'Real expo'},{id:2,name:'TEST – ExhibitionApp integration'}]);
  assert.equal(vars.verifiedExhibitionId,'2');
  execute(2,'prerequest',vars);
  execute(2,'test',vars,[{id:3,name:'TEST – ExhibitionApp integration'}]);
  assert.equal(vars.verifiedExhibitionId,'');
  execute(2,'test',vars,[{id:2,name:'TEST – ExhibitionApp integration'},{id:3,name:'TEST - ExhibitionApp integration'}]);
  assert.equal(vars.verifiedExhibitionId,'');
});
test('writes require verified event and explicit fictional consent; visitor ID stable on retry',()=>{
  const vars={token:'mock',company:'compage',verifiedExhibitionId:'1',confirmFictionalData:'YES'};
  assert.equal(execute(4,'prerequest',vars),true);
  vars.verifiedExhibitionId='2';vars.confirmFictionalData='';
  assert.equal(execute(4,'prerequest',vars),true);
  vars.confirmFictionalData='YES';
  assert.equal(execute(4,'prerequest',vars),false);
  const id=vars.clientVisitorId;
  assert.equal(execute(4,'prerequest',vars),false);
  assert.equal(vars.clientVisitorId,id);
  const tampered=safe.item[4].request.body.raw.replace('"exhibition_id": 2','"exhibition_id": 3');
  assert.equal(execute(4,'prerequest',vars,{},200,tampered),true);
});
test('patch and photo require verified lead; photo ID remains stable across retries',()=>{
  const vars={token:'mock',company:'compage',verifiedExhibitionId:'2',confirmFictionalData:'YES',erpLeadId:'9'};
  assert.equal(execute(6,'prerequest',vars),true);
  vars.verifiedLeadId='9';
  assert.equal(execute(6,'prerequest',vars),false);
  assert.equal(execute(7,'prerequest',vars),true);
  vars.verifiedLeadId='9';
  assert.equal(execute(7,'prerequest',vars),false);
  const id=vars.clientPhotoId;
  vars.verifiedLeadId='9';
  assert.equal(execute(7,'prerequest',vars),false);
  assert.equal(vars.clientPhotoId,id);
});
