const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const html=fs.readFileSync('dining.html','utf8');
const moduleSource=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const source=moduleSource.replace(/^import .*;\n/gm,'').replace(/\nboot\(\);\s*$/,'\n');
const app={innerHTML:''};
let summary=null;
const calls=[];
const context=vm.createContext({
  console,
  window:{addEventListener(){}},
  location:{hash:'#/d/existing-session'},
  document:{getElementById(id){return id==='app'?app:id==='personSummary'?summary:null;}},
  defineLumenCard(){},initializeApp(){},getFirestore(){},
  setDoc(){throw new Error('Summary navigation must not create a dining session');}
});
vm.runInContext(source,context);
const run=code=>vm.runInContext(code,context);
for(const archived of [false,true]){
  run(`state.session={id:'existing-session',participants:['A','B'],archived:${archived}};
    state.items=[{id:'meal',amount:12000,responsible:['A','B']}];
    state.selected=new Set(['A']);state.itemDraft='58x2+20';state.editItemId='meal';
    state.participantDraft='陳同學';state.showAdjustments=true;
    globalThis.originalSession=state.session;globalThis.originalItems=state.items;
    globalThis.originalSelected=state.selected;
    state.unsub=[()=>{throw new Error('Summary navigation must not unsubscribe');}];
    renderActive();`);
  const overview=app.innerHTML.match(/<div class="mobile-overview">([\s\S]*?)<\/div>/)[1];
  assert.doesNotMatch(overview,/<a\b/,'Summary action must not overwrite the hash route');
  const button=overview.match(/<button\b([^>]*)>查看每人應付<\/button>/);
  assert.ok(button,'Summary navigation should be a button');
  assert.match(button[1],/type="button"/);
  assert.match(button[1],/aria-controls="personSummary"/);
  assert.match(app.innerHTML,/<aside id="personSummary" tabindex="-1"/);
  assert.match(app.innerHTML,/HK\$60\.00/);
  const handler=button[1].match(/onclick="([^"]+)"/)[1];
  assert.equal(typeof context.window.showPersonSummary,'function');
  summary={focus(options){assert.equal(options.preventScroll,true);calls.push('focus');},
    scrollIntoView(options){assert.equal(options.block,'start');calls.push('scroll');}};
  const rendered=app.innerHTML;
  for(let i=0;i<3;i++)run(`window.${handler}`);
  assert.equal(context.location.hash,'#/d/existing-session');
  assert.equal(app.innerHTML,rendered);
  assert.equal(run('state.session===originalSession&&state.items===originalItems&&state.selected===originalSelected'),true);
  assert.equal(run('diningId()'),'existing-session');
  assert.equal(run('state.itemDraft'),'58x2+20');
  assert.equal(run('state.editItemId'),'meal');
  assert.equal(run('state.participantDraft'),'陳同學');
  assert.equal(run('state.showAdjustments'),true);
  assert.equal(run('calculate().total'),12000);
}
assert.equal(calls.length,12);
summary=null;
assert.doesNotThrow(()=>run('showPersonSummary()'));
console.log('PASS: summary navigation preserves session route, items, totals, editing drafts and subscriptions; scrolls and focuses; works for archived sessions and repeated clicks.');
