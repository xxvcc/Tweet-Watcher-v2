'use strict';
const path = require('node:path');
const root = path.resolve(__dirname, '../../../..');
const {createOutbox}=require(path.join(root, 'lib/outbox'));
const destination='a'.repeat(64);const now=Date.now();
const doc={version:3,accounts:{alice:{sent:['20001'],watermark:'20001',acquisitionWatermark:'20001',pending:[],destination:null,gap:null}},history:[],delivered:Array.from({length:20000},(_,i)=>({id:String(i+1),destination,at:now-26*3600000}))};
const files=new Map([['delivery_state.json',doc],['delivery_state.initialized.json',{version:1}]]);
const store={readState:n=>files.has(n)?{status:'ok',value:structuredClone(files.get(n))}:{status:'missing'},writeJSON:(n,v)=>files.set(n,structuredClone(v))};
const box=createOutbox(store,200);box.flush();let error;
try{box.capture('alice',[{id:'20002',text:'new item after retention expires'}],destination,null,'20002',{targets:[{chat_id:'1',destination}]});}catch(e){error={code:e.code,message:e.message};}
console.log(JSON.stringify({oldLedgerEntries:doc.delivered.length,allOlderThan25Hours:true,error,pending:box.get('alice').pending.length,checkpoint:box.get('alice').acquisitionWatermark,persistedLedgerEntries:files.get('delivery_state.json').delivered.length}));
