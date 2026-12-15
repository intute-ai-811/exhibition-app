const { test }=require('node:test');
const assert=require('node:assert/strict');
const { validateBackup, missingRecords }=require('../Logic/backupFormat');
const key='a'.repeat(32), event='b'.repeat(32);
const form={ name:'Amit', designation:'', email:'amit@example.com', whatsapp:'', company:'',
 secondaryEmail:'', secondaryPhone:'', companyWebsite:'', personalWebsite:'', comments:'',
 visitorCategory:'Vendor', leadImportance:'Important', clientType:'Compage', exhibitionId:event };
function backup() {return {format:'ExhibitionApp',version:1,createdAt:'2026-12-15',includesPhotos:true,missingPhotos:0,
 exhibitions:[{id:event,name:'Exhibition',location:'Delhi',createdAt:'2026-12-15'}],
 visitors:[{recordKey:key,createdAt:'2026-12-15',updatedAt:'2026-12-15',form:{...form},raw_ocr:'card',selfie:null,cards:[{extension:'jpg',base64:'YWJj'}]}]};}
test('validates a versioned backup with exhibits, contacts and photos',()=>{
 assert.equal(validateBackup(backup()).visitors.length,1);
});
test('rejects incompatible backups, duplicate stable IDs, unknown exhibitions and invalid photo data',()=>{
 const b=backup(); assert.throws(()=>validateBackup({...b,version:2}));
 assert.throws(()=>validateBackup({...b,visitors:[b.visitors[0],b.visitors[0]]}));
 b.visitors[0].form.exhibitionId='c'.repeat(32);assert.throws(()=>validateBackup(b));
 const invalid=backup(); invalid.visitors[0].cards[0].extension='../file'; assert.throws(()=>validateBackup(invalid));
 const invalid2=backup(); invalid2.visitors[0].cards[0].base64='not base64!'; assert.throws(()=>validateBackup(invalid2));
});
test('non-destructive restore skips existing stable record keys',()=>{
 const records=[{recordKey:key},{recordKey:'d'.repeat(32)}];
 assert.deepEqual(missingRecords(records,[key]),[records[1]]);
});
