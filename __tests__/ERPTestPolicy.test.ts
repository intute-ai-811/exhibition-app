import { testExhibitions, testVisitorIssue } from '../src/erp/testPolicy';
const account = {userId:1,name:'Test',company:'compage' as const};
const event = {id:2,name:'TEST – ExhibitionApp integration',venue:'',city:'',start_date:'',end_date:''};
test('only exact dedicated test event is allowed, not other TEST names or companies',()=>{
  expect(testExhibitions(account,[event,{...event,id:8,name:'TEST – Other exhibition'},{...event,id:9,name:'Auto Expo'}])).toEqual([event]);
  expect(testExhibitions(account,[event,{...event,id:8,name:'TEST - ExhibitionApp integration'}])).toEqual([]);
  expect(testExhibitions({...account,company:'ia'},[event])).toEqual([]);
  expect(testExhibitions(account,[{...event,id:7}])).toEqual([]);
  expect(testExhibitions(account,[{...event,name:'TEST - ExhibitionApp integration'}])).toHaveLength(1);
});
test('initial test requires fictional name and reserved email domain with no mobile',()=>{
  expect(testVisitorIssue({name:'TEST Visitor',email:'qa@example.com',whatsapp:''})).toBeNull();
  expect(testVisitorIssue({name:'Visitor',email:'qa@example.com',whatsapp:''})).not.toBeNull();
  expect(testVisitorIssue({name:'TEST Visitor',email:'qa@real-company.com',whatsapp:''})).not.toBeNull();
  expect(testVisitorIssue({name:'TEST Visitor',email:'qa@example.com',whatsapp:'9876543210'})).not.toBeNull();
});
