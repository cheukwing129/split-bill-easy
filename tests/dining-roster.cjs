const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const html=fs.readFileSync('dining.html','utf8');
const source=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
 .replace(/^import .*;\n/gm,'').replace(/\nboot\(\);\s*$/,'\n');
const storage=new Map();
const key='split-bill-dining-participants-v1';
let storedSession,writeCount=0,failWrite=false,failStorage=false;
const alerts=[];
function setup(){
 const app={innerHTML:''},input={value:'',focus(){}};
 const context=vm.createContext({console:{error(){}},window:{addEventListener(){}},
  location:{hash:'#/d/roster-test'},document:{getElementById(id){return id==='app'?app:id==='newParticipant'?input:null;}},
  defineLumenCard(){},initializeApp(){},getFirestore(){},doc(_db,...path){return path.join('/');},
  localStorage:{getItem(k){return storage.get(k)||null;},setItem(k,v){if(failStorage)throw new Error('storage denied');storage.set(k,v);}},
  alert(message){alerts.push(message);},
  async runTransaction(_db,callback){
   let pending;
   await callback({get:async()=>({exists:()=>true,data:()=>structuredClone(storedSession)}),update(_ref,data){pending=structuredClone(data);}});
   if(failWrite)throw new Error('write rejected');
   if(pending){Object.assign(storedSession,pending);writeCount++;}
  }
 });
 vm.runInContext(source,context);
 const run=code=>vm.runInContext(code,context);
 return {run,app,input};
}
let {run,app,input}=setup();
const parsed=code=>JSON.parse(JSON.stringify(run(code)));
function session(people=['A','B','C','D']){
 storedSession={participants:people,payer:people[0],archived:false,discountAllocation:'proportional'};
 run(`state.session=${JSON.stringify(storedSession)};state.items=[];state.selected=new Set(['A']);state.savedSelected.clear();`);
}
(async()=>{
 // Previously saved rosters remain usable; placeholders and case-insensitive duplicates are filtered.
 storage.set(key,JSON.stringify(['A','陳同學','B','Chan','chan','李同學']));
 assert.deepEqual(parsed('loadSavedParticipants()'),['陳同學','Chan','李同學']);
 session();
 run('renderActive()');
 assert.match(app.innerHTML,/常用參加者/);
 assert.doesNotMatch(app.innerHTML,/id="peopleManager"/,'Picker must be available without opening management');
 // Only selected people are loaded, existing payer/discount/assignee references follow renamed placeholders.
 storedSession.discountAllocation='person';storedSession.discountRecipient='B';
 run("state.savedSelected=new Set(['陳同學','李同學']);state.itemDraft='58x2';");
 await run('loadRosterIntoSession()');
 assert.deepEqual(storedSession.participants,['陳同學','李同學','C','D']);
 assert.equal(storedSession.payer,'陳同學');assert.equal(storedSession.discountRecipient,'李同學');
 assert.deepEqual(parsed('[...state.selected]'),['陳同學']);assert.equal(run('state.itemDraft'),'58x2');
 assert.equal(run('state.savedSelected.size'),0);assert.equal(run('state.rosterBusy'),false);
 // Saving merges rather than replaces the historical local list; defaults are never remembered.
 await run('saveCurrentRoster()');
 assert.deepEqual(JSON.parse(storage.get(key)),['陳同學','Chan','李同學']);
 input.value='王同學';await run('addParticipant({preventDefault(){}})');
 assert.deepEqual(storedSession.participants,['陳同學','李同學','王同學','D']);
 assert.ok(JSON.parse(storage.get(key)).includes('王同學'));
 // A new page instance reads the same persisted names, with no automatic addition to its session.
 const fresh=setup();fresh.run("state.session={participants:['A','B','C','D']};renderActive()");
 assert.match(fresh.app.innerHTML,/王同學/);
 assert.deepEqual(JSON.parse(JSON.stringify(fresh.run('state.session.participants'))),['A','B','C','D']);
 // More than four selected people replace all placeholders and append remaining people.
 storage.set(key,JSON.stringify(['甲','乙','丙','丁','戊']));session();
 run("state.savedSelected=new Set(['甲','乙','丙','丁','戊'])");await run('loadRosterIntoSession()');
 assert.deepEqual(storedSession.participants,['甲','乙','丙','丁','戊']);
 // Already-added names cannot be duplicated; forgetting a saved name leaves the meal/session untouched.
 run("state.showPeopleManage=true;renderActive()");assert.match(app.innerHTML,/已加入/);
 const before=JSON.stringify(storedSession);run("forgetSavedParticipant('甲')");
 assert.equal(JSON.stringify(storedSession),before);assert.ok(!JSON.parse(storage.get(key)).includes('甲'));
 // Failed writes keep the choice so the user can retry, and release the busy state.
 session();run("state.savedSelected.add('乙')");failWrite=true;
 await run('loadRosterIntoSession()');failWrite=false;
 assert.deepEqual(storedSession.participants,['A','B','C','D']);
 assert.equal(run("state.savedSelected.has('乙')"),true);assert.equal(run('state.rosterBusy'),false);
 // In-use placeholders are protected, so no meal is left assigned to a missing participant.
 run("state.items=[{amount:1000,responsible:['A']}]");const writesBefore=writeCount;
 await run('loadRosterIntoSession()');assert.equal(writeCount,writesBefore);assert.match(alerts.at(-1),/已有負責的餐點/);
 // Existing names are case-insensitively deduplicated; unselected saved names stay out.
 session(['CHAN','B','C','D']);storage.set(key,JSON.stringify(['Chan','李同學','王同學']));
 run("state.savedSelected=new Set(['Chan','李同學'])");await run('loadRosterIntoSession()');
 assert.deepEqual(storedSession.participants,['CHAN','李同學','C','D']);
 // The participant cap fails atomically; no remembered selection is discarded.
 session(Array.from({length:100},(_,i)=>'Person'+i));run("state.savedSelected.add('王同學')");
 await run('loadRosterIntoSession()');assert.equal(storedSession.participants.length,100);assert.equal(run("state.savedSelected.has('王同學')"),true);
 // Storage unavailable: a successful remote add remains usable and reports that it wasn't remembered.
 session();input.value='新同學';failStorage=true;await run('addParticipant({preventDefault(){}})');
 assert.equal(storedSession.participants[0],'新同學');assert.match(run('state.statusMessage'),/無法儲存/);failStorage=false;
 // No selection or archived sessions never write; malformed local data does not break the page.
 session();const count=writeCount;await run('loadRosterIntoSession()');assert.equal(writeCount,count);
 run("state.session.archived=true;state.savedSelected.add('王同學')");await run('loadRosterIntoSession()');assert.equal(writeCount,count);
 storage.set(key,'broken JSON');assert.deepEqual(parsed('loadSavedParticipants()'),[]);
 storage.set(key,JSON.stringify(['<小明>','"小美"']));session();run('renderActive()');
 assert.match(app.innerHTML,/&lt;小明&gt;/);assert.doesNotMatch(app.innerHTML,/<小明>/);
 console.log('PASS: local name persistence across page instances, selectable subset, ABCD replacement, appended members, merged legacy rosters, automatic remembering, forgetting, deduplication, payer/discount references, draft preservation, transaction/storage failures and limits.');
})().catch(error=>{console.error(error);process.exitCode=1;});
