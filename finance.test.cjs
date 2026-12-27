// Run with: node --test finance.test.cjs (no dependencies or network).
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
process.env.TZ='Europe/Paris';
const html=fs.readFileSync(require('node:path').join(__dirname,'index.html'),'utf8');
const source=html.match(/<script>([\s\S]*?)<\/script>/)[1].split('/* ---------- boot ---------- */')[0].replace('(function(){','');
function setup(){
 const nodes=new Map(),storage=new Map();
 class Clock extends Date{constructor(...args){super(...(args.length?args:['2026-09-22T10:00:00Z']));}static now(){return 1790071200000;}}
 const ctx=vm.createContext({Date:Clock,Intl,Set,Map,TextEncoder,TextDecoder,console,setTimeout:()=>0,clearTimeout(){},window:{matchMedia:()=>({matches:true,addEventListener(){}})},navigator:{onLine:false},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},document:{addEventListener(){},getElementById(id){if(!nodes.has(id))nodes.set(id,{});return nodes.get(id);}}});
 ctx.window.addEventListener=()=>{};vm.runInContext(source,ctx);
 ctx.showToast=()=>{};ctx.renderNav=()=>{};ctx.renderPageShell=()=>{};ctx.renderBackupBanner=()=>{};
 ctx.state.accounts=[account('a',1000),account('b',500)];ctx.state.storageAvailable=true;
 return ctx;
}
function account(id,initialBalance=0){return {id,name:id,type:'Compte courant',color:'#2E5A4E',initialBalance,updatedAt:1};}
function tx(overrides={}){return {id:'t',accountId:'a',type:'expense',amount:100,category:'Logement',date:'2026-09-20',note:'',updatedAt:1,...overrides};}
function rule(overrides={}){return {id:'r',accountId:'a',type:'expense',amount:100,category:'Logement',day:5,startDate:'2026-07-01',active:true,updatedAt:1,...overrides};}
function plain(x){return JSON.parse(JSON.stringify(x));}
test('transfer is atomic, moves both accounts and never affects income/expense or total',()=>{
 const c=setup();c.genId=()=> 'transfer';const data=tx({type:'transfer',toAccountId:'b',amount:200,category:'Virement interne'});
 assert.equal(c.createTransaction(data),true);assert.equal(c.state.transactions.length,1);assert.equal(c.accountBalance(c.state.accounts[0]),800);assert.equal(c.accountBalance(c.state.accounts[1]),700);assert.equal(c.totalBalance(),1500);assert.equal(c.monthSum('2026-09','income'),0);assert.equal(c.monthSum('2026-09','expense'),0);
 c.state.txFilters.account='b';assert.equal(c.filteredTransactions().length,1);
 c.updateTransaction('transfer',{...data,amount:50});assert.equal(c.accountBalance(c.state.accounts[0]),950);assert.equal(c.accountBalance(c.state.accounts[1]),550);
 c.deleteTransaction('transfer');assert.equal(c.totalBalance(),1500);assert.equal(c.accountBalance(c.state.accounts[0]),1000);
});
test('invalid or same-account transfer is refused; future transfer does not affect current balance',()=>{
 const c=setup();c.genId=()=> 'future';assert.equal(c.createTransaction(tx({type:'transfer',toAccountId:'a'})),false);assert.equal(c.createTransaction(tx({type:'transfer',toAccountId:'missing'})),false);assert.equal(c.createTransaction(tx({amount:Infinity})),false);assert.equal(c.state.transactions.length,0);
 c.createTransaction(tx({type:'transfer',toAccountId:'b',amount:200,date:'2026-09-30'}));assert.equal(c.accountBalance(c.state.accounts[0]),1000);assert.equal(c.monthForecast().accounts[0].balance,800);assert.equal(c.monthForecast().balance,1500);
});
test('month end forecast includes future transactions and only uncovered active recurrences',()=>{
 const c=setup();c.state.transactions=[tx(),tx({id:'internal',type:'transfer',toAccountId:'b',amount:200,date:'2026-09-22'}),tx({id:'income',type:'income',amount:100,date:'2026-09-30'}),tx({id:'expense',amount:20,date:'2026-09-29'}),tx({id:'later-transfer',type:'transfer',toAccountId:'b',amount:50,date:'2026-09-30'})];
 c.state.recurring=[rule({day:30,amount:40,startDate:'2026-09-01'}),rule({id:'paused',day:30,active:false}),rule({id:'october',startDate:'2026-10-01'})];
 const f=c.monthForecast();assert.equal(f.current,1400);assert.equal(f.balance,1440);assert.equal(f.income,100);assert.equal(f.expense,60);assert.equal(f.accounts[0].balance,690);assert.equal(f.accounts[1].balance,750);assert.equal(f.date,'2026-09-30');assert.equal(c.state.transactions.length,5);
 c.state.transactions.push(tx({id:'rec_r_2026-09-30',recurringId:'r',amount:40,date:'2026-09-30'}));assert.equal(c.monthForecast().balance,1440,'no duplicate');
 c.state.transactions.pop();c.tombs('transactions')['rec_r_2026-09-30']=1;assert.equal(c.monthForecast().balance,1480,'deleted occurrence stays deleted');
});
test('editing the recurring day keeps history and generates at most one entry per month',()=>{
 const c=setup();c.state.recurring=[rule()];c.materializeRecurring();assert.equal(c.state.transactions.length,3);
 c.updateRecurring('r',{day:10,amount:150});assert.equal(c.state.transactions.length,3);assert.ok(c.state.transactions.every(t=>t.amount===100));
 c.todayStr=()=> '2026-10-12';c.materializeRecurring();c.materializeRecurring();assert.equal(c.state.transactions.length,4);assert.equal(c.state.transactions[0].date,'2026-10-10');assert.equal(c.state.transactions[0].amount,150);
});
test('legacy occurrence IDs and deletion markers prevent duplicates after a day change',()=>{
 const c=setup();const r=rule({day:10,startDate:'2026-09-01'});c.state.recurring=[r];c.state.transactions=[tx({id:'rec_r_2026-09-05',date:'2026-09-05',recurringId:'r'})];c.materializeRecurring();assert.equal(c.state.transactions.length,1);
 c.state.transactions=[];c.tombs('transactions')['rec_r_2026-09-05']=5;c.materializeRecurring();assert.equal(c.state.transactions.length,0);
});
test('moving a generated transaction keeps its original recurrence period',()=>{
 const c=setup();c.state.transactions=[tx({id:'rec_r_2026-09-05',date:'2026-09-05',recurringId:'r'})];c.updateTransaction('rec_r_2026-09-05',tx({date:'2026-10-01'}));assert.equal(c.state.transactions[0].recurringMonth,'2026-09');
});
test('resuming a paused rule does not catch up suspended months',()=>{
 const c=setup();c.todayStr=()=> '2026-07-06';c.state.recurring=[rule()];c.materializeRecurring();c.toggleRecurringActive('r');c.todayStr=()=> '2026-09-22';c.toggleRecurringActive('r');assert.equal(c.state.transactions.length,1);c.todayStr=()=> '2026-10-06';c.materializeRecurring();assert.equal(c.state.transactions.length,2);
});
test('account deletion removes recurrences, transfers and stale remote links',()=>{
 const c=setup();c.state.recurring=[rule()];c.materializeRecurring();c.state.transactions.push(tx({id:'transfer',accountId:'b',toAccountId:'a',type:'transfer'}));const remote=plain(c.dataPayload());c.deleteAccount('a');assert.equal(c.state.recurring.length,0);assert.equal(c.state.transactions.length,0);
 remote.transactions.push(tx({id:'late',updatedAt:Date.now()+1000}));c.mergeRemoteIntoState(remote);c.todayStr=()=> '2026-10-10';c.materializeRecurring();assert.equal(c.state.accounts.length,1);assert.equal(c.state.transactions.length,0);assert.equal(c.state.recurring.length,0);
});
test('restoration preserves transfers and propagates omitted budget deletions',()=>{
 const c=setup();c.state.transactions=[tx({type:'transfer',toAccountId:'b'})];const backup=plain(c.dataPayload());c.state.budget={targets:{Transport:100},ts:{Transport:1}};
 c.pendingImport=c.validatePayload(backup,true);c.applyPendingImport();assert.equal(c.state.transactions[0].type,'transfer');assert.equal(c.mergeBudget(c.state.budget,{targets:{Transport:100},ts:{Transport:1}}).targets.Transport,undefined);
});
test('invalid imports are rejected; old backups with the removed Compte Charge stay readable',()=>{
 const c=setup(),data=plain(c.dataPayload());assert.throws(()=>c.validatePayload({},true));assert.throws(()=>c.validatePayload({...data,formatVersion:99},true));assert.throws(()=>c.validatePayload({...data,transactions:[tx({amount:'100'})]},true));assert.throws(()=>c.validatePayload({...data,transactions:[tx({date:'2026-02-30'})]},true));assert.throws(()=>c.validatePayload({...data,transactions:[tx({type:'transfer',toAccountId:'missing'})]},true));
 const legacy={...data,formatVersion:2};assert.ok(c.validatePayload(legacy,true));
 // a backup or a synced file from before the removal: its Compte Charge lines are ignored, even odd ones
 const old={...data,charges:[{id:'ch',name:'Internet',type:'debit',amount:30,updatedAt:1},{id:'odd'}],tombstones:{charges:{x:1}}};
 const v=plain(c.validatePayload(old,true));assert.equal(v.charges,undefined);assert.equal(v.tombstones.charges,undefined);
 c.pendingImport=c.validatePayload(old,true);c.applyPendingImport();assert.equal(plain(c.dataPayload()).charges,undefined);
});
test('failed import persistence restores the previous in-memory state',()=>{
 const c=setup(),before=plain(c.dataPayload());const backup=plain(c.dataPayload());backup.accounts[0].name='Imported';c.pendingImport=c.validatePayload(backup,true);c.persist=()=>false;c.applyPendingImport();assert.deepEqual(plain(c.dataPayload()),before);
});
test('chart cutoffs use local calendar months, including Paris UTC offset',()=>{
 const c=setup(),dates=[];c.computeBalanceAt=d=>{dates.push(d);return 0;};c.trendChartSVG();assert.deepEqual(dates,['2026-04-30','2026-05-31','2026-06-30','2026-07-31','2026-08-31','2026-09-22']);
});
test('transfer data survive two-device merge and repeated synchronization; old Compte Charge lines are ignored',()=>{
 const a=setup(),b=setup();a.state.transactions=[tx({type:'transfer',toAccountId:'b',amount:25})];const remote={...plain(a.dataPayload()),charges:[{id:'c',name:'Internet',type:'debit',amount:30,updatedAt:1}]};b.mergeRemoteIntoState(remote);a.mergeRemoteIntoState(plain(b.dataPayload()));assert.equal(a.state.transactions.length,1);assert.equal(b.accountBalance(b.state.accounts[1]),525);assert.equal(b.state.charges,undefined);assert.equal(plain(b.dataPayload()).charges,undefined);assert.equal(a.totalBalance(),1500);
});
function pop(overrides={}){return {id:'p',number:'123',name:'Darth Vader',series:'Star Wars',status:'owned',updatedAt:1,...overrides};}
test('pop collection is validated, searchable, sorted by number and kept apart from balances',()=>{
 const c=setup();c.state.pops=[pop({id:'b',number:'1000',name:'Groot',series:'Marvel'}),pop({id:'a',number:'12',name:'Élise',series:undefined,status:'wanted'}),pop({id:'x',number:'SE',name:'Special'})];
 assert.deepEqual(c.filteredPops().map(p=>p.id),['a','b','x']);
 c.state.popFilters.search='elise';assert.deepEqual(c.filteredPops().map(p=>p.id),['a']);
 c.state.popFilters.search='#1000 marvel';assert.deepEqual(c.filteredPops().map(p=>p.id),['b']);
 c.state.popFilters.search='';c.state.popFilters.status='wanted';assert.deepEqual(c.filteredPops().map(p=>p.id),['a']);
 assert.equal(c.samePopNumber('#12').length,1);assert.equal(c.samePopNumber('12','a').length,0);
 assert.equal(c.totalBalance(),1500);
 const data=plain(c.dataPayload());assert.equal(data.formatVersion,4);assert.equal(c.validatePayload(data,true).pops.length,3);
 assert.throws(()=>c.validatePayload({...data,pops:[pop({name:' '})]},true));
 assert.throws(()=>c.validatePayload({...data,pops:[pop({status:'maybe'})]},true));
 assert.throws(()=>c.validatePayload({...data,pops:[pop({photoUrl:'javascript:alert(1)'})]},true));
 assert.throws(()=>c.validatePayload({...data,pops:[pop({photoId:'../x'})]},true));
 assert.throws(()=>c.validatePayload({...data,formatVersion:5},true));
 const legacy={...data,formatVersion:3};delete legacy.pops;assert.deepEqual(plain(c.validatePayload(legacy,true).pops),[]);
});
test('pop creation, edit and deletion merge across two devices without resurrection',()=>{
 const a=setup(),b=setup();a.genId=()=> 'p1';a.createPop({number:'123',name:'Vader',series:'',note:'',status:'owned',photoUrl:'',photoId:''});
 assert.deepEqual(Object.keys(a.state.pops[0]).sort(),['createdAt','id','name','number','status','updatedAt']);
 b.mergeRemoteIntoState(plain(a.dataPayload()));assert.equal(b.state.pops.length,1);
 b.now=()=>Date.now()+1000;b.updatePop('p1',{status:'wanted'});a.mergeRemoteIntoState(plain(b.dataPayload()));assert.equal(a.state.pops[0].status,'wanted');
 a.now=()=>Date.now()+2000;a.deletePop('p1');b.mergeRemoteIntoState(plain(a.dataPayload()));assert.equal(b.state.pops.length,0);a.mergeRemoteIntoState(plain(b.dataPayload()));assert.equal(a.state.pops.length,0);
});
test('import replaces the pop collection and records removed pops',()=>{
 const c=setup();c.state.pops=[pop({id:'kept'})];const backup=plain(c.dataPayload());c.state.pops=[pop({id:'local'})];
 c.pendingImport=c.validatePayload(backup,true);c.applyPendingImport();assert.deepEqual(plain(c.state.pops.map(p=>p.id)),['kept']);assert.ok(c.tombs('pops').local);
});
test('photos removed before upload are never deleted remotely; uploaded ones are',()=>{
 const c=setup();c.URL={createObjectURL:()=> 'blob:x',revokeObjectURL(){}};
 c.photoQueue.upload.push('fresh');c.forgetPhoto('fresh');assert.deepEqual(plain(c.photoQueue),{upload:[],remove:[]});
 c.forgetPhoto('sent');assert.deepEqual(plain(c.photoQueue.remove),['sent']);
 c.sync.path='data/grand-livre.json';assert.equal(c.photoPath('abc'),'data/grand-livre-photos/abc.jpg');
});
test('catalogue search matches names and licences, ignores accents and accepts version-1 files',()=>{
 const c=setup(),catalog=JSON.parse(fs.readFileSync(require('node:path').join(__dirname,'pop-catalog.json'),'utf8'));
 const index=c.catalogIndex(catalog);assert.ok(index.length>20000);
 const spider=c.searchCatalog(index,'spider-man',12);assert.equal(spider.length,12);assert.ok(spider.every(r=>/spider-man/i.test(r.name+' '+r.series)));assert.ok(spider.some(r=>/^https:\/\//.test(r.image)));assert.ok(spider.every((r,i)=>!i||(spider[i-1].year||'')>=(r.year||'')||c.normalizeSearch(r.name).indexOf('spider man')===0),'newest first');
 assert.ok(c.searchCatalog(index,'vader star wars',5).length>0);assert.deepEqual(plain(c.searchCatalog(index,'a',5)),[]);
 const tiny=c.catalogIndex({imageBase:'https://x/',items:[['Élodie','Disney','e.jpg'],['Groot','Marvel','']]});
 assert.equal(c.searchCatalog(tiny,'elodie',5)[0].image,'https://x/e.jpg');assert.equal(c.searchCatalog(tiny,'groot marvel',5)[0].image,'');
 assert.equal(c.searchCatalog(tiny,'groot',5)[0].number,'');
});
test('catalogue finds Pops by number, number plus name, and barcode',()=>{
 const c=setup(),index=c.catalogIndex(JSON.parse(fs.readFileSync(require('node:path').join(__dirname,'pop-catalog.json'),'utf8')));
 const n=c.searchCatalog(index,'1362',12);assert.ok(n.length>=5);assert.ok(n.every(r=>r.number==='1362'));
 assert.ok(n.some(r=>r.name==='Deadpool'));assert.deepEqual(plain(c.searchCatalog(index,'#1362',12)).map(r=>r.name),plain(n).map(r=>r.name));
 const ariel=c.searchCatalog(index,'1362 ariel',12);assert.ok(ariel.length>=1);assert.ok(ariel.every(r=>r.number==='1362'&&/ariel/i.test(r.name)));
 const byUpc=c.searchCatalog(index,n[0].upc,5);assert.equal(byUpc.length,1);assert.equal(byUpc[0].name,n[0].name);
 const one=c.searchCatalog(index,'7',50);assert.ok(one.length>0);assert.ok(one.every(r=>r.number==='7'||/\b7\b/.test(r.name+' '+r.series)));
 const tiny=c.catalogIndex({imageBase:'https://x/',items:[['Blade Runner 2049 K','Movies','','1234'],['Hulk','Marvel','','2049'],['Hulk 120','Marvel','','5']]});
 assert.deepEqual(plain(c.searchCatalog(tiny,'2049',5)).map(r=>r.name),['Hulk','Blade Runner 2049 K']);
 assert.deepEqual(plain(c.searchCatalog(tiny,'12',5)),[]);
});
test('a shared number alone does not mark another licence’s Pop as owned',()=>{
 const c=setup();c.state.pops=[{id:'p',number:'1362',name:'Deadpool',series:'Deadpool & Wolverine',status:'owned',updatedAt:1}];
 assert.equal(!!c.suggestionPop({number:'1362',name:'Deadpool',series:'Deadpool & Wolverine'}),true);
 assert.equal(!!c.suggestionPop({number:'1362',name:'Ariel',series:'The Little Mermaid Live Action'}),false);
 assert.equal(!!c.suggestionPop({number:'',name:'deadpool',series:''}),true);
});
test('a device with an outdated copy of a rule cannot debit it early: occurrences are realigned on the current rule',()=>{
 const c=setup();const D=Date.parse;
 const rule=(day,start,upd,extra={})=>({id:'r',accountId:'a',type:'expense',amount:541.04,day,startDate:start,category:'Charges',note:'Virement',active:true,updatedAt:upd,...extra});
 const occ=(month,date,created,extra={})=>({id:'rec_r_'+month,accountId:'a',type:'expense',amount:541.04,category:'Charges',note:'Virement',date,recurringId:'r',recurringMonth:month,createdAt:new Date(created).toISOString(),updatedAt:created,...extra});
 // shared file: rule moved to the 30th on 2026-09-21; September and an earlier legit occurrence
 const remote={app:'grand-livre',accounts:[account('a',1000),account('b',500)],recurring:[rule(30,'2026-08-01',D('2026-09-21T08:00:00Z'),{effectiveFrom:'2026-09-21'})],
  transactions:[occ('2026-08','2026-08-01',D('2026-08-01T08:00:00Z')),occ('2026-09','2026-09-01',D('2026-09-01T08:00:00Z'))],charges:[],pops:[],tombstones:{}};
 // stale device (rule still "on the 1st") opened on 2026-09-22: generated the September... already covered; the clock in setup is 2026-09-22
 c.state.recurring=[rule(1,'2026-08-01',D('2026-08-01T07:00:00Z'))];
 c.state.transactions=[occ('2026-09','2026-09-01',D('2026-09-01T08:00:00Z'))];
 c.recurringHold=true;assert.equal(c.materializeRecurring(),false,'held until the first sync');
 c.recurringHold=false;
 // what happened to Simon: stale device generated October/November on the 1st/2nd after the rule had changed
 c.state.transactions.push(occ('2026-10','2026-10-01',D('2026-09-22T09:00:00Z')));
 c.mergeRemoteIntoState(JSON.parse(JSON.stringify(remote)));
 c.materializeRecurring();
 const byId=Object.fromEntries(c.state.transactions.map(t=>[t.id,t]));
 assert.equal(byId['rec_r_2026-08'].date,'2026-08-01','history before the change is kept');
 assert.equal(byId['rec_r_2026-09'].date,'2026-09-01','paid under the old schedule, before effectiveFrom: kept');
 assert.equal(byId['rec_r_2026-10'].date,'2026-10-30','stale early debit moved to its real date');
 assert.ok(c.untouchedOccurrence(byId['rec_r_2026-10']));
 assert.equal(c.accountBalance(c.state.accounts[0]),-82.08,'the future October debit no longer counts today');
 assert.equal(c.materializeRecurring(),false,'stable: nothing more to repair or create');
});
test('repair leaves hand-edited occurrences alone and drops stale ones of a paused rule',()=>{
 const c=setup();const D=Date.parse;
 c.state.recurring=[{id:'r',accountId:'a',type:'expense',amount:50,day:30,startDate:'2026-08-01',category:'X',active:true,updatedAt:D('2026-09-10T00:00:00Z'),effectiveFrom:'2026-09-10'},
                    {id:'p',accountId:'a',type:'expense',amount:20,day:2,startDate:'2026-08-01',category:'Y',active:false,updatedAt:D('2026-09-10T00:00:00Z')}];
 c.state.transactions=[
  {id:'rec_r_2026-09',accountId:'a',type:'expense',amount:55,category:'X',date:'2026-09-15',recurringId:'r',recurringMonth:'2026-09',createdAt:'2026-09-12T00:00:00.000Z',updatedAt:D('2026-09-13T00:00:00Z')},
  {id:'rec_p_2026-09',accountId:'a',type:'expense',amount:20,category:'Y',date:'2026-09-02',recurringId:'p',recurringMonth:'2026-09',createdAt:'2026-09-12T00:00:00.000Z',updatedAt:D('2026-09-12T00:00:00Z')}];
 c.materializeRecurring();
 const t=c.state.transactions.find(x=>x.id==='rec_r_2026-09');assert.equal(t.date,'2026-09-15');assert.equal(t.amount,55);
 assert.equal(c.state.transactions.some(x=>x.id==='rec_p_2026-09'),false);assert.ok(c.state.tombstones.transactions['rec_p_2026-09']);
});
test('eBay relay parses listings, filters other numbers and enforces its allowed origin',async()=>{
 const relay=await import('./relay/ebay-relay.mjs');
 assert.deepEqual(relay.parseListing('Funko Pop! Marvel Spider-Man #1362 Vinyl Figure NEW','1362'),{number:'1362',name:'Marvel Spider-Man'});
 assert.deepEqual(relay.parseListing('Funko POP Spider-Man 1362 w/ protector','1362'),{number:'1362',name:'Spider-Man'});
 const items=[{title:'Funko Pop! Marvel Spider-Man #1362',image:{imageUrl:'https://i.ebayimg.com/a.jpg'}},{title:'Funko Pop Marvel Spider-Man #1362 NIB'},{title:'Funko Pop Hulk #1363'},{title:'Funko Pop!'}];
 const out=relay.summarize(items,'1362');assert.equal(out.length,1);assert.equal(out[0].image,'https://i.ebayimg.com/a.jpg');
 const calls=[];const realFetch=global.fetch;
 global.fetch=async(url,opts={})=>{calls.push(String(url));if(String(url).includes('oauth2'))return new Response(JSON.stringify({access_token:'tok',expires_in:7200}));assert.equal(opts.headers.Authorization,'Bearer tok');return new Response(JSON.stringify({itemSummaries:items}));};
 try{
  const env={EBAY_CLIENT_ID:'id',EBAY_CLIENT_SECRET:'secret',ALLOWED_ORIGIN:'https://app.example/'};
  const denied=await relay.default.fetch(new Request('https://relay/?q=1362',{headers:{Origin:'https://evil.example'}}),env);assert.equal(denied.status,403);
  const ok=await relay.default.fetch(new Request('https://relay/?q=%231362',{headers:{Origin:'https://app.example'}}),env);assert.equal(ok.status,200);assert.equal(ok.headers.get('Access-Control-Allow-Origin'),'https://app.example');
  assert.equal((await ok.json()).results[0].number,'1362');
  await relay.default.fetch(new Request('https://relay/?q=groot',{headers:{Origin:'https://app.example'}}),env);
  assert.equal(calls.filter(u=>u.includes('oauth2')).length,1,'token reused');assert.ok(calls.some(u=>u.includes('q=funko+pop+1362')));
  assert.equal((await relay.default.fetch(new Request('https://relay/?q=x',{headers:{Origin:'https://app.example'}}),env)).status,400);
  assert.equal((await relay.default.fetch(new Request('https://relay/?q=groot',{headers:{Origin:'https://app.example'}}),{ALLOWED_ORIGIN:'https://app.example'})).status,500);
 }finally{global.fetch=realFetch;}
});
function finances(c){return {accounts:c.state.accounts.length,transactions:c.state.transactions.length,recurring:c.state.recurring.length,targets:Object.keys(c.state.budget.targets).length};}
function fill(c){
 c.state.transactions=[tx(),tx({id:'t2',type:'income',amount:50})];c.state.recurring=[rule()];
 c.state.pops=[{id:'pop1',number:'61',name:'Vader',status:'owned',updatedAt:1}];c.tombs('pops').gone=5;
 c.state.budget={targets:{Transport:100},ts:{Transport:1}};
}
test('reset erases finances with tombstones and keeps the Pop collection, sync settings and display',()=>{
 const c=setup();fill(c);c.sync.token='tok';c.sync.repo='grand-livre-data';c.state.theme='light';
 assert.equal(c.resetFinances(),true);
 assert.deepEqual(finances(c),{accounts:0,transactions:0,recurring:0,targets:0});
 for(const [kind,ids] of [['accounts',['a','b']],['transactions',['t','t2']],['recurring',['r']]]) for(const id of ids) assert.ok(c.tombs(kind)[id]>=c.now(),kind+' '+id);
 assert.equal(c.state.pops.length,1);assert.equal(c.tombs('pops').gone,5);assert.ok(c.state.budget.ts.Transport>=c.now());
 assert.equal(c.sync.token,'tok');assert.equal(c.sync.repo,'grand-livre-data');assert.equal(c.state.theme,'light');
 assert.equal(c.totalBalance(),0);assert.ok(c.validatePayload(plain(c.dataPayload()),true));
});
test('a reset reaches other devices, a device left offline cannot bring the old data back, and no recurrence comes back',()=>{
 const a=setup(),b=setup(),stale=setup();fill(a);fill(b);fill(stale);
 a.resetFinances();const after=plain(a.dataPayload());
 b.mergeRemoteIntoState(after);b.materializeRecurring();
 assert.deepEqual(finances(b),{accounts:0,transactions:0,recurring:0,targets:0});assert.equal(b.state.pops.length,1);
 a.mergeRemoteIntoState(plain(b.dataPayload()));assert.deepEqual(finances(a),{accounts:0,transactions:0,recurring:0,targets:0});
 stale.mergeRemoteIntoState(after);stale.materializeRecurring();
 assert.deepEqual(finances(stale),{accounts:0,transactions:0,recurring:0,targets:0});
 a.mergeRemoteIntoState(plain(stale.dataPayload()));assert.equal(a.state.transactions.length,0,'nothing resurrected');
});
test('if the reset cannot be saved, nothing is lost',()=>{
 const c=setup();fill(c);const before=plain(c.dataPayload());c.persist=()=>false;
 assert.equal(c.resetFinances(),false);assert.deepEqual(plain(c.dataPayload()),before);
});
test('the backup is copied into the private data repository before anything is erased',async()=>{
 const c=setup();fill(c);const calls=[];
 c.btoa=s=>Buffer.from(s,'binary').toString('base64');c.navigator.onLine=true;
 Object.assign(c.sync,{token:'tok',owner:'me',repo:'grand-livre-data',path:'data/grand-livre.json',branch:'main'});
 c.downloadFile=()=>Promise.resolve(true);c.renderResetDialog=()=>{};
 c.fetch=async(url,opts)=>{calls.push([url,opts.method,JSON.parse(opts.body)]);return {ok:true,status:201,json:async()=>({}),text:async()=>''};};
 assert.equal(c.backupRepoPath(new Date(2026,11,5,9,7,3)),'data/sauvegardes/grand-livre-sauvegarde-2026-12-05-09h07m03s.json');
 await c.runResetBackup();
 assert.equal(c.resetFlow.step,'confirm');assert.match(c.resetFlow.repoPath,/^data\/sauvegardes\/grand-livre-sauvegarde-/);
 const [url,method,body]=calls[0];assert.equal(method,'PUT');assert.match(url,/^https:\/\/api\.github\.com\/repos\/me\/grand-livre-data\/contents\/data\/sauvegardes\//);
 assert.equal(body.sha,undefined);assert.equal(body.branch,'main');
 const saved=JSON.parse(new TextDecoder().decode(Buffer.from(body.content,'base64')));assert.equal(saved.transactions.length,2);assert.equal(saved.pops.length,1);
 assert.equal(c.state.transactions.length,2,'nothing erased yet');
 c.fetch=async()=>({ok:false,status:403,text:async()=>''});await c.runResetBackup();
 assert.equal(c.resetFlow.step,'intro');assert.match(c.resetFlow.error,/Accès refusé/);assert.equal(c.state.transactions.length,2);
 c.navigator.onLine=false;await c.runResetBackup();assert.match(c.resetFlow.error,/hors ligne/);
});
function pay(o={}){return {id:'ap_1',amount:12.5,merchant:'Carrefour City',date:'2026-09-20',...o};}
test('an Apple Pay payment lands once on the Apple Pay account, marked and « À classer »',()=>{
 const c=setup();
 assert.equal(c.addApplePayPayment(pay()),'no-account','nothing is added until an account receives Apple Pay');assert.equal(c.state.transactions.length,0);
 c.setApplePayAccount('a',true);
 assert.equal(c.addApplePayPayment(pay({amount:12.499})),'added');
 const t=c.state.transactions[0];assert.equal(t.accountId,'a');assert.equal(t.type,'expense');assert.equal(t.amount,12.5);
 assert.equal(t.source,'applepay');assert.equal(t.merchant,'Carrefour City');assert.equal(t.note,'Carrefour City');assert.equal(t.category,'À classer');
 assert.equal(c.accountBalance(c.state.accounts[0]),987.5);
 assert.equal(c.addApplePayPayment(pay()),'duplicate');assert.equal(c.state.transactions.length,1);
 c.deleteTransaction('ap_1');assert.equal(c.addApplePayPayment(pay()),'duplicate','a deleted payment never comes back');
 for(const bad of [pay({id:'ap/1'}),pay({id:'x',amount:0}),pay({id:'y',amount:'12'}),pay({id:'z',date:'2026-02-30'}),pay({id:'w',amount:Infinity})]) assert.equal(c.addApplePayPayment(bad),'invalid');
 assert.equal(c.addApplePayPayment(pay({id:'ap_2',merchant:'  '})),'added');assert.equal(c.state.transactions.find(x=>x.id==='ap_2').merchant,'Paiement Apple Pay');
 assert.ok(c.validatePayload(plain(c.dataPayload()),true));
 assert.throws(()=>c.validatePayload({...plain(c.dataPayload()),transactions:[tx({source:'bank'})]},true));
 assert.throws(()=>c.validatePayload({...plain(c.dataPayload()),accounts:[account('a'),{...account('b'),applePay:'yes'}]},true));
});
test('classifying a merchant once classifies its other unsorted payments and the next ones',()=>{
 const c=setup();c.setApplePayAccount('a',true);
 c.addApplePayPayment(pay({id:'p1',merchant:'Carrefour City'}));c.addApplePayPayment(pay({id:'p2',merchant:'CARREFOUR  city'}));c.addApplePayPayment(pay({id:'p3',merchant:'Fnac'}));
 assert.equal(c.unsortedCount(),3);
 assert.equal(c.classifyTransaction('p1','Alimentation'),true);
 assert.equal(c.state.transactions.find(t=>t.id==='p2').category,'Alimentation');assert.equal(c.state.transactions.find(t=>t.id==='p3').category,'À classer');assert.equal(c.unsortedCount(),1);
 c.addApplePayPayment(pay({id:'p4',merchant:'Carrefour City'}));assert.equal(c.state.transactions.find(t=>t.id==='p4').category,'Alimentation');
 c.now=()=>Date.now()+5000;c.updateTransaction('p4',{...tx(),type:'expense',accountId:'a',amount:12.5,date:'2026-09-20',category:'Courses',note:'Carrefour City'});
 c.addApplePayPayment(pay({id:'p5',merchant:'carrefour city'}));assert.equal(c.state.transactions.find(t=>t.id==='p5').category,'Courses','the latest choice wins');
 assert.equal(c.classifyTransaction('p3','À classer'),false);assert.equal(c.classifyTransaction('missing','Loisirs'),false);
});
test('editing an unsorted payment through the form also classifies the same merchant',()=>{
 const c=setup();c.setApplePayAccount('a',true);c.addApplePayPayment(pay({id:'p1',merchant:'Fnac'}));c.addApplePayPayment(pay({id:'p2',merchant:'Fnac'}));
 c.updateTransaction('p1',{type:'expense',accountId:'a',amount:12.5,date:'2026-09-20',category:'Loisirs',note:'Fnac'});
 assert.equal(c.state.transactions.find(t=>t.id==='p2').category,'Loisirs');assert.equal(c.state.transactions.find(t=>t.id==='p1').source,'applepay');
});
test('only one account receives Apple Pay, even when two devices choose different ones',()=>{
 const c=setup();c.setApplePayAccount('a',true);c.setApplePayAccount('b',true);
 assert.equal(c.applePayAccount().id,'b');assert.equal(c.state.accounts[0].applePay,undefined);
 c.setApplePayAccount('b',false);assert.equal(c.applePayAccount(),null);
 const x=setup(),y=setup();x.setApplePayAccount('a',true);y.now=()=>Date.now()+1000;y.setApplePayAccount('b',true);
 x.mergeRemoteIntoState(plain(y.dataPayload()));assert.equal(x.applePayAccount().id,'b');
});
test('inbox amounts are read in every format the iPhone may use',()=>{
 const c=setup();
 for(const [v,want] of [['12,50 €',12.5],['12.50',12.5],['−12,50 €',12.5],['-12.5',12.5],['1 234,56 €',1234.56],['1.234,56',1234.56],['1,234.56',1234.56],['1.234',1234],['1,234',1234],['€ 7',7],['0,99 €',0.99],[42.1,42.1],[-3,3]]) assert.equal(c.parseInboxAmount(v),want,String(v));
 for(const v of ['','€','abc',null,NaN,Infinity]) assert.ok(Number.isNaN(c.parseInboxAmount(v)),String(v));
});
test('an inbox file becomes a payment whose id is its file name',()=>{
 const c=setup();
 const p=c.parseInboxEntry('20261205-104200-4821.json','{"montant":"12,50 €","commercant":"Carrefour City","carte":"Boursobank","date":"2026-12-05T10:42:00"}');
 assert.deepEqual(plain(p),{id:'ap_20261205-104200-4821',amount:12.5,merchant:'Carrefour City',card:'Boursobank',date:'2026-12-05'});
 assert.equal(c.parseInboxEntry('20261130-090000.json','{"amount":3,"merchant":"Paul"}').date,'2026-11-30','date from the file name when missing');
 assert.equal(c.parseInboxEntry('x y/z.json','{"montant":1}').id,'ap_x-y-z');
 assert.equal(c.parseInboxEntry('a.json','not json'),null);assert.equal(c.parseInboxEntry('a.json','[1]'),null);
 assert.equal(c.parseInboxEntry('nodate.json','{"montant":1}').date,c.todayStr());
});
function fakeGitHub(c,files){
 const log=[];c.atob=s=>Buffer.from(s,'base64').toString('binary');c.btoa=s=>Buffer.from(s,'binary').toString('base64');c.navigator.onLine=true;
 Object.assign(c.sync,{token:'tok',owner:'me',repo:'grand-livre-data',path:'grand-livre.json',branch:'main'});
 c.fetch=async(url,opts={})=>{const path=decodeURIComponent(new URL(url).pathname.split('/contents/')[1]);const m=opts.method||'GET';log.push(m+' '+path);
  const ok=(body,status=200)=>({ok:true,status,json:async()=>body,text:async()=>''});
  if(m==='GET'&&path==='apple-pay-inbox') return ok([...files.keys()].map(p=>({type:'file',name:p.split('/')[1],path:p,sha:'sha-'+p})));
  if(m==='GET'){const f=files.get(path);return f===undefined?{ok:false,status:404,text:async()=>''}:ok({content:Buffer.from(f).toString('base64')});}
  if(m==='DELETE'){files.delete(path);return ok({});}
  throw new Error('unexpected '+m);};
 return log;
}
test('inbox payments are added, and their files are removed only at the next sync',async()=>{
 const c=setup();c.setApplePayAccount('a',true);
 const files=new Map([['apple-pay-inbox/20261205-104200-1.json','{"montant":"12,50 €","commercant":"Carrefour City","date":"2026-09-20T10:42:00"}'],['apple-pay-inbox/20261205-110000-2.json','{"montant":"4,20 €","commercant":"Paul"}']]);
 const log=fakeGitHub(c,files);
 assert.equal(await c.syncInbox(),true);
 assert.equal(c.state.transactions.length,2);assert.ok(c.state.transactions.every(t=>t.source==='applepay'&&t.accountId==='a'));
 assert.equal(files.size,2,'files stay until the data file is on GitHub');assert.equal(c.inbox.deletes.length,2);
 assert.ok(!log.some(l=>l.startsWith('DELETE')));
 assert.equal(await c.syncInbox(),true);
 assert.equal(files.size,0);assert.equal(c.inbox.deletes.length,0);assert.equal(c.state.transactions.length,2,'read twice, counted once');
});
test('two devices reading the same payment count it once; without an Apple Pay account it waits; unreadable files stay',async()=>{
 const a=setup(),b=setup();a.setApplePayAccount('a',true);b.setApplePayAccount('a',true);
 const body='{"montant":"9,90 €","commercant":"Fnac"}';
 const fa=new Map([['apple-pay-inbox/p1.json',body]]),fb=new Map([['apple-pay-inbox/p1.json',body]]);
 fakeGitHub(a,fa);fakeGitHub(b,fb);await a.syncInbox();await b.syncInbox();
 a.mergeRemoteIntoState(plain(b.dataPayload()));assert.equal(a.state.transactions.length,1);
 const c=setup();const fc=new Map([['apple-pay-inbox/p2.json',body],['apple-pay-inbox/bad.json','oops']]);fakeGitHub(c,fc);
 await c.syncInbox();assert.equal(c.state.transactions.length,0);assert.equal(c.inbox.waiting,1);assert.deepEqual(plain(c.inbox.invalid),['bad.json']);assert.equal(fc.size,2);
 c.setApplePayAccount('a',true);await c.syncInbox();assert.equal(c.state.transactions.length,1);
 await c.syncInbox();assert.equal(fc.size,1,'only the unreadable file remains');assert.ok(fc.has('apple-pay-inbox/bad.json'));
 c.deleteTransaction('ap_p2');fc.set('apple-pay-inbox/p2.json',body);await c.syncInbox();await c.syncInbox();
 assert.equal(c.state.transactions.length,0,'a payment deleted by hand never comes back');assert.ok(!fc.has('apple-pay-inbox/p2.json'));
});
test('payments go to the account of their card, otherwise to the default account',()=>{
 const c=setup();c.state.accounts.push({...account('px'),name:'Pluxee',applePayCard:'Pluxee'});
 assert.equal(c.addApplePayPayment(pay({id:'p0',card:'BoursoBank'})),'no-account','no default and no matching card: it waits');
 assert.equal(c.addApplePayPayment(pay({id:'p1',card:'Carte PLUXÉE'})),'added','a matching card works even without a default account');
 assert.equal(c.state.transactions.find(t=>t.id==='p1').accountId,'px');assert.equal(c.state.transactions.find(t=>t.id==='p1').card,'Carte PLUXÉE');
 c.setApplePayAccount('a',true);
 assert.equal(c.addApplePayPayment(pay({id:'p2',card:'BoursoBank'})),'added');assert.equal(c.state.transactions.find(t=>t.id==='p2').accountId,'a');
 assert.equal(c.addApplePayPayment(pay({id:'p3'})),'added');assert.equal(c.state.transactions.find(t=>t.id==='p3').accountId,'a');assert.equal(c.state.transactions.find(t=>t.id==='p3').card,undefined);
 assert.equal(c.accountForCard('Pluxeeplus'),null,'only whole words match');
 c.state.accounts.push({...account('px2'),name:'Pluxee pro',applePayCard:'Pluxee Pro'});
 assert.equal(c.accountForCard('Carte Pluxee Pro').id,'px2','the most precise card name wins');assert.equal(c.accountForCard('Pluxee').id,'px');
 assert.ok(c.validatePayload(plain(c.dataPayload()),true));
 assert.throws(()=>c.validatePayload({...plain(c.dataPayload()),accounts:[account('a'),{...account('b'),applePayCard:3}]},true));
});
test('the inbox reads the card, and the name when the merchant is empty',()=>{
 const c=setup();
 const p=c.parseInboxEntry('1-2.json','{"commercant":"","nom":"Le Bistrot","carte":"Pluxee","montant":"11,90 €","date":"2026-12-05"}');
 assert.equal(p.merchant,'Le Bistrot');assert.equal(p.card,'Pluxee');assert.equal(p.amount,11.9);
});
test('the dashboard headline shows the default Apple Pay account, otherwise the total',()=>{
 const c=setup();
 assert.deepEqual(plain({label:c.heroBalance().label,value:c.heroBalance().value}),{label:'Solde total',value:1500});
 c.setApplePayAccount('b',true);c.state.transactions=[tx({accountId:'b',amount:40})];
 const h=c.heroBalance();assert.equal(h.label,'Solde · b');assert.equal(h.value,460);assert.equal(h.account.id,'b');assert.equal(c.totalBalance(),1460);
});
test('the Christmas theme follows the season in automatic mode, or the setting',()=>{
 const c=setup();
 for(const [d,want] of [['2026-12-01',true],['2026-12-25',true],['2027-01-06',true],['2027-01-07',false],['2026-11-30',false],['2026-07-14',false]]) assert.equal(c.isFestiveSeason(d),want,d);
 c.todayStr=()=> '2026-12-24';assert.equal(c.festiveActive(),true);c.state.festive='off';assert.equal(c.festiveActive(),false);
 c.todayStr=()=> '2026-06-01';c.state.festive='on';assert.equal(c.festiveActive(),true);c.state.festive='auto';assert.equal(c.festiveActive(),false);
});
test('French public holidays, including the ones that move with Easter',()=>{
 const c=setup();
 assert.equal(c.easterSunday(2026),'2026-04-05');assert.equal(c.easterSunday(2027),'2027-03-28');assert.equal(c.easterSunday(2025),'2025-04-20');
 for(const [d,want] of [['2026-12-25','Noël'],['2027-01-01','Jour de l’an'],['2026-04-06','Lundi de Pâques'],['2026-05-14','Ascension'],['2026-05-25','Lundi de Pentecôte'],['2026-07-14','Fête nationale'],['2026-11-11','Armistice'],['2026-12-07',null],['2026-04-05',null]]) assert.equal(c.frenchHoliday(d),want,d);
});
test('daily limit: what is left today, closed on Sundays and holidays, capped by the card balance',()=>{
 const c=setup();const px={...account('px',156.68),name:'Pluxee',dailyLimit:25,limitOffDays:true};c.state.accounts.push(px);
 assert.equal(c.dailyLimitInfo(c.state.accounts[0]),null,'no limit, no card');
 c.state.transactions=[tx({id:'1',accountId:'px',amount:7.38,date:'2026-12-07'}),tx({id:'2',accountId:'px',amount:5.02,date:'2026-12-07'}),tx({id:'3',accountId:'px',amount:25,date:'2026-12-05'}),tx({id:'4',accountId:'px',type:'income',amount:100,date:'2026-12-07'}),tx({id:'5',accountId:'a',amount:30,date:'2026-12-07'})];
 let x=c.dailyLimitInfo(px,'2026-12-07');assert.equal(x.off,null);assert.equal(x.spent,12.4);assert.equal(x.left,12.6);assert.equal(x.over,0);
 x=c.dailyLimitInfo(px,'2026-12-06');assert.equal(x.off,'dimanche');assert.equal(x.left,0);assert.equal(x.next,'2026-12-07');
 x=c.dailyLimitInfo(px,'2026-12-25');assert.equal(x.off,'Noël');assert.equal(x.next,'2026-12-26');
 assert.equal(c.nextUsableDay(px,'2027-03-28'),'2027-03-30','Easter Sunday then Easter Monday');
 c.state.transactions.push(tx({id:'6',accountId:'px',amount:20,date:'2026-12-07'}));x=c.dailyLimitInfo(px,'2026-12-07');assert.equal(x.left,0);assert.equal(x.over,7.4);
 const low={...account('low',10),dailyLimit:25};c.state.accounts.push(low);x=c.dailyLimitInfo(low,'2026-12-07');assert.equal(x.left,10);assert.equal(x.byBalance,true);
 assert.equal(c.cardOffReason({...px,limitOffDays:false},'2026-12-06'),null,'Sunday allowed when the box is unticked');
 const data=plain(c.dataPayload());assert.doesNotThrow(()=>c.validatePayload(data,true));
 assert.throws(()=>c.validatePayload({...data,accounts:[{...px,dailyLimit:-5}]},true));assert.throws(()=>c.validatePayload({...data,accounts:[{...px,limitOffDays:'oui'}]},true));
});
test('quick classify offers the categories used most recently, then the default list',()=>{
 const c=setup();
 assert.deepEqual(plain(c.topExpenseCategories(4)),['Logement','Alimentation','Transport','Santé'],'empty ledger: default list');
 c.state.transactions=[tx({id:'1',category:'Restaurant',date:'2026-09-20'}),tx({id:'2',category:'Restaurant',date:'2026-09-10'}),tx({id:'3',category:'Alimentation',date:'2026-09-01'}),
  tx({id:'4',category:'Loisirs',date:'2025-01-01'}),tx({id:'5',category:'Loisirs',date:'2025-01-02'}),tx({id:'6',category:'Loisirs',date:'2025-01-03'}),tx({id:'7',category:'À classer'}),tx({id:'8',type:'income',category:'Salaire'})];
 assert.deepEqual(plain(c.topExpenseCategories(4)),['Restaurant','Alimentation','Loisirs','Logement']);
 c.state.transactions.push(tx({id:'ap',category:'À classer',merchant:'Boulangerie test',source:'applepay'}),tx({id:'ap2',category:'À classer',merchant:'Boulangerie test',source:'applepay'}));
 const html=c.classifySelectHTML(c.state.transactions.find(t=>t.id==='ap'));assert.match(html,/data-act="quick-classify" data-id="ap" data-cat="Restaurant"/);assert.doesNotMatch(html,/<option value="Restaurant">/,'chips are not repeated in the menu');
 assert.equal(c.classifyTransaction('ap','Restaurant'),true);assert.equal(c.state.transactions.find(t=>t.id==='ap2').category,'Restaurant','same merchant follows');
});
test('token expiry reminder: two weeks ahead, on the day, and after expiry',()=>{
 const c=setup();assert.deepEqual(plain(c.tokenExpiryWarnings('2026-12-07')),[]);
 c.sync.tokenExpires='2027-03-01';c.sync.shortcutExpires='2026-12-21';
 let w=plain(c.tokenExpiryWarnings('2026-12-07'));assert.equal(w.length,1);assert.equal(w[0].key,'shortcutExpires');assert.equal(w[0].days,14);
 assert.equal(c.tokenExpiryWarnings('2026-12-06').length,0,'15 days ahead: quiet');
 assert.match(c.tokenWarningText(c.tokenExpiryWarnings('2026-12-20')[0]),/expire demain/);
 assert.match(c.tokenWarningText(c.tokenExpiryWarnings('2026-12-21')[0]),/expire aujourd’hui/);
 assert.match(c.tokenWarningText(c.tokenExpiryWarnings('2026-12-30')[0]),/a expiré le/);
 c.sync.tokenExpires='pas une date';assert.equal(c.tokenExpiryWarnings('2026-12-30').length,1,'invalid date ignored');
});
test('daily allowance: balance minus what is planned before payday, divided by the days left',()=>{
 const c=setup();c.state.accounts[0].initialBalance=5000;c.setApplePayAccount('a',true);
 let x=c.dailyAllowance('2026-09-22');assert.equal(x.payday,null);assert.equal(x.end,'2026-09-30');assert.equal(x.days,9);assert.equal(x.available,5000);assert.equal(x.perDay,555.55);
 c.state.recurring=[rule({id:'pay',type:'income',amount:2000,category:'Salaire',day:28}),rule({id:'rent',amount:120,day:25}),rule({id:'other',accountId:'b',amount:999,day:26})];
 c.state.transactions=[tx({id:'f',amount:30,date:'2026-09-24'}),tx({id:'fb',accountId:'b',amount:50,date:'2026-09-24'}),tx({id:'s1',amount:1300,date:'2026-09-01'}),tx({id:'s2',amount:1300,date:'2026-09-15'})];
 x=c.dailyAllowance('2026-09-22');assert.equal(x.payday,'2026-09-28');assert.equal(x.days,6);assert.equal(x.balance,2400);assert.equal(x.planned,-150);assert.equal(x.available,2250);assert.equal(x.perDay,375);
 assert.equal(x.pace,100,'2600 € over 26 days since the last pay on 28 Aug');assert.equal(x.level,'green');
 c.state.transactions.push(tx({id:'s3',amount:9000,date:'2026-09-20'}));x=c.dailyAllowance('2026-09-22');assert.equal(x.level,'red');assert.ok(x.available<0);
 c.setApplePayAccount('a',false);x=c.dailyAllowance('2026-09-22');assert.equal(x.account,null,'no default account: all accounts');
});
test('subscriptions: same merchant, same amount, every month, not Apple Pay, not already a recurrence',()=>{
 const c=setup();
 const m=(id,note,amount,date,extra={})=>tx({id,note,amount,date,category:'Loisirs',...extra});
 c.state.transactions=[m('n1','Netflix',13.49,'2026-07-05'),m('n2','Netflix',13.49,'2026-08-05'),m('n3','Netflix',13.49,'2026-09-05'),
  m('g1','Salle de sport',29.9,'2026-08-10'),m('g2','Salle de sport',30.5,'2026-09-10'),
  m('o1','Cadeau',80,'2026-09-12'),m('x1','Ancien abo',9,'2026-03-01'),m('x2','Ancien abo',9,'2026-04-01'),
  m('a1','Café test',3,'2026-08-15',{source:'applepay',merchant:'Café test'}),m('a2','Café test',3,'2026-09-15',{source:'applepay',merchant:'Café test'}),
  m('sp1','Spotify',10.99,'2026-08-03'),m('sp2','Spotify',10.99,'2026-09-03'),m('v1','Variable',10,'2026-08-03'),m('v2','Variable',40,'2026-09-03')];
 c.state.recurring=[rule({id:'sp',note:'Spotify',amount:10.99,day:3})];
 let subs=plain(c.detectSubscriptions('2026-09-22'));assert.deepEqual(subs.map(s=>s.label),['Salle de sport','Netflix']);
 assert.deepEqual({amount:subs[1].amount,day:subs[1].day,count:subs[1].count,category:subs[1].category},{amount:13.49,day:5,count:3,category:'Loisirs'});
 c.ignoreSubscription('salle de sport');assert.deepEqual(plain(c.detectSubscriptions('2026-09-22')).map(s=>s.label),['Netflix']);
 c.materializeRecurring();const before=c.state.transactions.length;c.genId=()=> 'netflix';assert.equal(c.acceptSubscription('netflix'),true);
 const r=c.state.recurring.find(x=>x.id==='netflix');assert.equal(r.startDate,'2026-09-06');assert.equal(r.day,5);assert.equal(r.amount,13.49);assert.equal(c.state.transactions.length,before,'September not doubled');
 assert.equal(c.detectSubscriptions('2026-09-22').length,0);
});
test('variable salary: the payday comes from the settings or the last salary entered, and a reminder asks for the amount',()=>{
 const c=setup();c.state.accounts[0].initialBalance=3000;c.setApplePayAccount('a',true);
 c.state.transactions=[tx({id:'s1',type:'income',category:'Salaire',amount:2310.55,date:'2026-08-27'})];
 let x=c.dailyAllowance('2026-09-22');assert.equal(x.payday,'2026-09-27','learned from the last salary');assert.equal(x.paySource,'learned');assert.equal(x.days,5);
 c.state.payDay=31;x=c.dailyAllowance('2026-09-22');assert.equal(x.payday,'2026-09-30','day 31 is moved to the last day of the month');assert.equal(x.paySource,'setting');
 c.state.payDay=0;
 assert.equal(c.paydayReminder('2026-09-26'),null,'before payday');
 let r=c.paydayReminder('2026-09-28');assert.equal(r.date,'2026-09-27');assert.equal(r.lastAmount,2310.55);assert.equal(r.category,'Salaire');
 assert.equal(c.paydayReminder('2026-10-01'),null,'more than 3 days later');
 c.state.transactions.push(tx({id:'s2',type:'income',category:'Salaire',amount:2198.4,date:'2026-09-26'}));assert.equal(c.paydayReminder('2026-09-28'),null,'salary entered (paid a day early)');
 c.state.transactions.pop();c.state.payDismissed='2026-09-27';assert.equal(c.paydayReminder('2026-09-28'),null,'"not yet" hides it for this pay');
 c.state.transactions=[tx({id:'old',type:'income',category:'Salaire',amount:2000,date:'2026-05-27'})];assert.equal(c.dailyAllowance('2026-09-22').payday,null,'too old to guess: end of month');
});
test('transactions by month: current month by default, all months when searching or sorting',()=>{
 const c=setup();c.state.transactions=[tx({id:'sep',date:'2026-09-20',note:'Courses'}),tx({id:'aug',date:'2026-08-03',note:'Courses août'}),tx({id:'u',date:'2026-07-01',category:'À classer'})];
 assert.deepEqual(plain(c.filteredTransactions().map(t=>t.id)),['sep']);
 c.state.txMonth='2026-08';assert.deepEqual(plain(c.filteredTransactions().map(t=>t.id)),['aug']);
 c.state.txFilters.search='courses';assert.equal(c.filteredTransactions().length,2,'search covers every month');c.state.txFilters.search='';
 c.state.txFilters.category='À classer';assert.deepEqual(plain(c.filteredTransactions().map(t=>t.id)),['u']);c.state.txFilters.category='all';
 c.state.txMonth='all';assert.equal(c.filteredTransactions().length,3);
 assert.equal(c.shiftMonth('2026-01',-1),'2025-12');assert.equal(c.shiftMonth('2026-12',1),'2027-01');assert.equal(c.monthLabel('2026-12'),'Décembre 2026');
 const d=c.dayHeader('2026-09-20',[tx({id:'1',date:'2026-09-20',amount:12.5}),tx({id:'2',type:'income',date:'2026-09-20',amount:2.5}),tx({id:'3',type:'transfer',toAccountId:'b',date:'2026-09-20',amount:99})]);
 assert.equal(d.net,-10);assert.match(d.label,/^Dimanche 20 septembre/);
});
test('monthly report: in, out, saved, top categories, change from the month before, meal card use',()=>{
 const c=setup();c.state.accounts.push({...account('px',100),name:'Pluxee',dailyLimit:25,limitOffDays:true});
 c.state.transactions=[tx({id:'i',type:'income',category:'Salaire',amount:2000,date:'2026-08-28'}),tx({id:'r',amount:700,category:'Logement',date:'2026-08-05'}),tx({id:'f',amount:300,category:'Alimentation',date:'2026-08-12'}),
  tx({id:'p1',accountId:'px',amount:20,category:'Restaurant',date:'2026-08-03'}),tx({id:'p2',accountId:'px',amount:5,category:'Restaurant',date:'2026-08-03'}),tx({id:'v',type:'transfer',toAccountId:'b',amount:500,date:'2026-08-10'}),
  tx({id:'old',amount:800,category:'Logement',date:'2026-07-05'})];
 const r=plain(c.monthReport('2026-08'));
 assert.equal(r.income,2000);assert.equal(r.expense,1025);assert.equal(r.saved,975);assert.equal(r.prevExpense,800);assert.equal(r.delta,28);
 assert.deepEqual(r.top.map(t=>t.cat),['Logement','Alimentation','Restaurant']);
 assert.deepEqual(r.cards[0],{name:'Pluxee',spent:25,days:1,max:625,usable:25},'August 2026: 31 days, 5 Sundays, 15 Aug holiday (Saturday)');
 assert.equal(c.dashboardReportHTML('2026-09-03').includes('Bilan de août'),true);assert.equal(c.dashboardReportHTML('2026-09-08'),'','only the first week');
 c.state.reportSeen='2026-08';assert.equal(c.dashboardReportHTML('2026-09-03'),'','closed');
});
test('Siri summary speaks the daily allowance, the balance and the meal card',()=>{
 const c=setup();assert.equal(c.speakMoney(32.81),'32 euros 81');assert.equal(c.speakMoney(1),'1 euro');assert.equal(c.speakMoney(-12.05),'moins 12 euros 05');assert.equal(c.speakMoney(25),'25 euros');
 c.state.accounts[0].initialBalance=1000;c.setApplePayAccount('a',true);c.state.accounts.push({...account('px',100),name:'Pluxee',dailyLimit:25,limitOffDays:true});
 c.state.transactions=[tx({id:'s',type:'income',category:'Salaire',amount:2000,date:'2026-08-28'}),tx({id:'p',accountId:'px',amount:7.4,category:'Restaurant',date:'2026-09-22'})];
 let s=c.siriSummary('2026-09-22');
 assert.equal(s.phrase,'Point du mardi 22 septembre. Il te reste 3 000 euros par jour jusqu’à la paie du 28 septembre. Solde a : 3 000 euros. Pluxee : 17 euros 60 disponibles aujourd’hui.'.replace(/3 000 euros par jour/,c.speakMoney(c.dailyAllowance('2026-09-22').perDay)+' par jour').replace(/3 000 euros\./,c.speakMoney(3000)+'.'));
 assert.equal(s.pluxee,17.6);assert.equal(s.paie,'2026-09-28');
 s=c.siriSummary('2026-09-27');assert.match(s.phrase,/Pluxee : carte inutilisable aujourd’hui, c’est dimanche\./);
 assert.equal(c.siriPath(),'resume-siri.json');c.sync.path='data/grand-livre.json';assert.equal(c.siriPath(),'data/resume-siri.json');
});
test('what I owe my partner: advances add up, repayments subtract, and a repayment can leave my account',()=>{
 const c=setup();let n=0;c.genId=()=> 'id'+(++n);
 assert.equal(c.owedBalance(),0);assert.equal(c.owedSummaryText(),'Je ne dois rien à ma compagne');
 assert.equal(c.addOwed('debt',42.5,'  Courses   test ','2026-09-20'),true);assert.equal(c.addOwed('debt',18,'','2026-09-21'),true);
 assert.equal(c.owedBalance(),60.5);assert.equal(c.state.debts[1].label,'Courses test');assert.equal(c.state.debts[0].label,undefined);
 assert.equal(c.addOwed('debt',-5,'','2026-09-21'),true,'sign ignored');assert.equal(c.owedBalance(),65.5);
 assert.equal(c.addOwed('debt',0,'','2026-09-21'),false);assert.equal(c.addOwed('debt',5,'','2026-02-30'),false);
 const before=c.accountBalance(c.state.accounts[0]);
 assert.equal(c.addOwed('repay',50,'virement','2026-09-22','a'),true);
 const rep=c.state.debts.find(d=>d.type==='repay');assert.ok(rep.txId);const t=c.state.transactions.find(x=>x.id===rep.txId);
 assert.deepEqual({type:t.type,amount:t.amount,category:t.category,note:t.note},{type:'expense',amount:50,category:'Remboursement',note:'Remboursement à ma compagne : virement'});
 assert.equal(c.accountBalance(c.state.accounts[0]),before-50);assert.equal(c.owedBalance(),15.5);assert.equal(c.owedSummaryText(),'Je dois 15,50 € à ma compagne'.replace(/ /g,c.fmtMoney(1).includes(' ')?' ':' ').replace('15,50 €',c.fmtMoney(15.5)));
 assert.equal(c.addOwed('repay',10,'','2026-09-22'),true,'repayment without touching my accounts');assert.equal(c.state.transactions.length,1);
 assert.equal(c.deleteOwed(rep.id),true);assert.equal(c.state.transactions.length,0,'its expense goes too');assert.ok(c.tombs('transactions')[rep.txId]);assert.ok(c.tombs('debts')[rep.id]);
 assert.equal(c.owedBalance(),55.5);
 const data=plain(c.dataPayload());assert.doesNotThrow(()=>c.validatePayload(data,true));
 assert.throws(()=>c.validatePayload({...data,debts:[{id:'x',type:'gift',amount:5,date:'2026-09-01',updatedAt:1}]},true));
 const legacy={...data};delete legacy.debts;assert.deepEqual(plain(c.validatePayload(legacy,true).debts),[]);
});
test('debts sync between devices and a deletion is not undone',()=>{
 const a=setup(),b=setup();a.genId=()=> 'd1';a.addOwed('debt',30,'Resto','2026-09-20');a.state.debts[0].updatedAt=1;
 b.mergeRemoteIntoState(plain(a.dataPayload()));assert.equal(b.owedBalance(),30);
 assert.notEqual(b.signature(plain(b.dataPayload())),b.signature({...plain(b.dataPayload()),debts:[]}),'debts count in the signature');
 b.deleteOwed('d1');a.mergeRemoteIntoState(plain(b.dataPayload()));assert.equal(a.owedBalance(),0);assert.equal(a.state.debts.length,0);
});
test('one-tap Pop add from a suggestion: add, already there, wanted then bought',()=>{
 const c=setup();let n=0;c.genId=()=> 'p'+(++n);let opened=null;c.openPopForm=(id,pre)=>{opened=pre;};c.adoptRemotePhoto=()=>{};
 const spidey={number:'1362',name:'Spider-Man',series:'Marvel',image:'https://example.com/a.png',source:'Catalogue'};
 assert.equal(c.quickAddPop(spidey,'owned'),'added');assert.deepEqual(plain(c.state.pops.map(p=>[p.number,p.name,p.series,p.status,p.photoUrl])),[['1362','Spider-Man','Marvel','owned','https://example.com/a.png']]);
 assert.equal(c.quickAddPop(spidey,'owned'),'same');assert.equal(c.state.pops.length,1);
 const other={number:'1362',name:'Groot',series:'Les Gardiens',source:'Catalogue'};assert.equal(c.suggestionPop(other),null,'same number, other licence');
 assert.equal(c.quickAddPop(other,'wanted'),'added');assert.equal(c.state.pops[1].status,'wanted');assert.equal(c.state.pops[1].photoUrl,undefined);
 assert.equal(c.quickAddPop(other,'owned'),'moved');assert.equal(c.state.pops[1].status,'owned');assert.equal(c.state.pops.length,2);
 assert.equal(c.quickAddPop({name:'Annonce sans numéro',image:'',source:'eBay'},'wanted'),'form');assert.equal(opened.status,'wanted');assert.equal(c.state.pops.length,2);
});
test('a Pop missing from the catalogue is understood from what was typed',()=>{
 const c=setup();c.suggest.catalogIndex=c.catalogIndex({imageBase:'',items:[['Pikachu','Pokemon','',' 353'],['Groot','Marvel','']]});
 assert.deepEqual(plain(c.parsePopQuery('pokemon 884 espeon pastel')),{number:'884',name:'Espeon Pastel',series:'Pokemon',image:'',source:'Saisie'});
 assert.deepEqual(plain(c.parsePopQuery('#1362 deadpool')),{number:'1362',name:'Deadpool',series:'',image:'',source:'Saisie'});
 assert.equal(c.parsePopQuery('espeon').number,'');assert.equal(c.parsePopQuery('   '),null);
 c.state.pops=[{id:'x',number:'10',name:'Thing',series:'Les Quatre Fantastiques',status:'owned',updatedAt:1}];
 assert.equal(c.parsePopQuery('les quatre fantastiques 77 torche').series,'Les Quatre Fantastiques','licence from my own collection');
 let n=0;c.genId=()=> 'q'+(++n);c.adoptRemotePhoto=()=>{};
 assert.equal(c.quickAddPop(c.parsePopQuery('pokemon 884 espeon pastel'),'wanted'),'added');assert.equal(c.state.pops[1].name,'Espeon Pastel');assert.equal(c.state.pops[1].series,'Pokemon');
});
test('a Pop gets its photo afterwards: pasted image address, and the official search link',()=>{
 const c=setup();let n=0;c.genId=()=> 'p'+(++n);const adopted=[];c.adoptRemotePhoto=(id,url)=>adopted.push([id,url]);
 assert.equal(c.quickAddPop(c.parsePopQuery('884 espeon'),'owned'),'added');assert.equal(c.state.lastPopId,'p1');
 assert.equal(c.setPopPhotoUrl('p1','pas une adresse'),false);assert.equal(c.state.pops[0].photoUrl,undefined);
 assert.equal(c.setPopPhotoUrl('p1',' https://example.com/espeon.png '),true);assert.equal(c.state.pops[0].photoUrl,'https://example.com/espeon.png');assert.deepEqual(adopted,[['p1','https://example.com/espeon.png']]);
 assert.equal(c.funkoSearchUrl('Espeon Pastel Pokemon'),'https://funko.com/search?q=Espeon%20Pastel%20Pokemon');
});
test('FunkoDex records become catalogue rows and only add what the built-in catalogue lacks',()=>{
 const c=setup();
 const rows=plain(c.funkodexRows([
  {title:'Espeon (Soft Color)',funkoNumber:'884',releaseDate:'2026-04-02',category:'Pop! Games',imageUrl:'https://funko.com/x/espeon.png',upc:'889698919631'},
  {title:'Espeon (Soft Color)',funkoNumber:'884'},
  {title:'Pikachu &amp; Friends',funkoNumber:'#12',pcSeries:'Pokemon',isChase:true,exclusiveRetailer:'Target',imageUrl:'not a url'},
  {title:'Pop Protector Case'},{title:''},null,{title:'Sans numéro',funkoNumber:'abc',releaseDate:'1999'}]));
 assert.deepEqual(rows,[['Espeon (Soft Color)','Games','https://funko.com/x/espeon.png','884','2026','','889698919631'],['Pikachu & Friends','Pokemon','','12','','Chase · Exclusivité Target'],['Sans numéro']]);
 const base=c.catalogIndex({imageBase:'https://x/',items:[['Espeon','Pokemon','e.png','884','2022']]});
 const merged=c.mergeCatalogIndex(base,c.catalogIndex({imageBase:'',items:rows.concat([['Espeon','Pokemon','','884']])},'FunkoDex'));
 assert.deepEqual(merged.map(i=>i.name+'/'+i.source),['Espeon/Catalogue','Espeon (Soft Color)/FunkoDex','Pikachu & Friends/FunkoDex','Sans numéro/FunkoDex']);
 assert.equal(c.searchCatalog(merged,'884 soft',5)[0].name,'Espeon (Soft Color)');
});
test('batch Pop add: the shelf list is parsed, matched by number, then added at once',()=>{
 const c=setup();
 const rows=plain(c.parseBatchText('**Étagère 1** : 2-pack Simon & Lea (sans numéro) · 1553 Lady with Puppy · SE Sulley\n- 01 Darth Vader\n1744 Stitch with Voodoo Chart (Chase) · 1744 Stitch with Voodoo Chart (Chase) · 1250 Winnie the Pooh (floqué)\n\n**À part** : 1331 Bell in Lantern'));
 assert.deepEqual(rows,[{number:'',name:'2-pack Simon & Lea',note:'',count:1},{number:'1553',name:'Lady with Puppy',note:'',count:1},{number:'SE',name:'Sulley',note:'',count:1},
  {number:'01',name:'Darth Vader',note:'',count:1},{number:'1744',name:'Stitch with Voodoo Chart',note:'Chase',count:2},{number:'1250',name:'Winnie the Pooh',note:'floqué',count:1},{number:'1331',name:'Bell in Lantern',note:'',count:1}]);
 const idx=c.catalogIndex({imageBase:'https://x/',items:[['Lady With Puppy','Disney','l.png','1553'],['Darth Vader','Star Wars','v.png','1'],['Winnie the Pooh [Flocked]','Winnie the Pooh','wf.png','1250'],['Winnie the Pooh (Glow)','Winnie the Pooh','wg.png','1250'],['Tinker Bell in Lantern','Disney 100','t.png','1331'],['Sulley','Disney','s.png','4'],['Groot','Marvel','','1744']]});
 c.state.pops=[{id:'own',number:'1331',name:'Tinker Bell in Lantern',series:'Disney 100',status:'owned',updatedAt:1}];
 const b=c.buildBatchRows(c.state&&'1553 Lady with Puppy\nSE Sulley\n01 Darth Vader\n1250 Winnie the Pooh (floqué)\n1744 Stitch with Voodoo Chart (Chase) · 1744 Stitch with Voodoo Chart (Chase)\n1331 Bell in Lantern\n2-pack Simon & Lea (sans numéro)',idx);
 assert.equal(b[0].match.item.name,'Lady With Puppy');assert.equal(b[1].match,null,'SE: no guess');assert.equal(b[2].match.item.number,'1','01 = 1');
 assert.equal(b[3].match.item.name,'Winnie the Pooh [Flocked]','the variant you named');assert.equal(b[4].match,null,'1744 Groot is not a Stitch');
 assert.ok(b[5].mine);assert.equal(b[5].include,false,'already owned');assert.equal(b[6].include,false,'no number: unticked');
 let n=0;c.genId=()=> 'b'+(++n);c.adoptRemotePhoto=()=>{};
 const res=c.addBatchPops(b,'owned');assert.deepEqual(plain(res),{added:5,skipped:0});
 const by=k=>c.state.pops.find(p=>p.name===k);
 assert.equal(by('Lady With Puppy').photoUrl,'https://x/l.png');assert.equal(by('Sulley').number,'SE');assert.equal(by('Stitch with Voodoo Chart').note,'Chase · En double (×2)');
 assert.equal(by('Winnie the Pooh [Flocked]').note,'floqué');assert.equal(c.state.pops.length,6);
 assert.deepEqual(plain(c.addBatchPops(b,'owned')),{added:0,skipped:5},'running it twice adds nothing');
});
test('Pop collection by licence: grouped, accents merged, biggest first, sorted by number',()=>{
 const c=setup();const P=(id,number,name,series,status='owned')=>({id,number,name,series,status,updatedAt:1});
 const g=plain(c.popLicenceGroups([P('a','884','Espeon','Pokemon'),P('b','25','Pikachu','Pokémon','wanted'),P('c','1','Darth Vader','Star Wars'),P('d','SE','Sulley',''),P('e','10','Pichu','pokemon')]));
 assert.deepEqual(g.map(x=>[x.label,x.pops.map(p=>p.number),x.owned]),[['Pokemon',['10','25','884'],2],['Star Wars',['1'],1],['Sans licence',['SE'],1]]);
});
test('monthly automatic backup: once a month, accepted if another device did it, keeps the last 12',async()=>{
 const c=setup();c.btoa=s=>Buffer.from(s,'binary').toString('base64');c.sync.token='t';c.sync.owner='o';c.sync.repo='grand-livre-data';c.sync.path='grand-livre.json';c.todayStr=()=> '2026-12-07';
 const calls=[];let existing=false;
 c.fetch=(url,opt={})=>{calls.push((opt.method||'GET')+' '+url.split('/contents/')[1].split('?')[0]);
  if(opt.method==='PUT') return Promise.resolve(existing?{ok:false,status:422,text:()=>Promise.resolve('{"message":"Invalid request. \\"sha\\" wasn\'t supplied."}')}:{ok:true,status:201,text:()=>Promise.resolve('{}')});
  if(opt.method==='DELETE') return Promise.resolve({ok:true,status:200,text:()=>Promise.resolve('')});
  const names=['grand-livre-2025-10.json','grand-livre-2025-11.json'].concat(Array.from({length:12},(_,i)=>'grand-livre-2026-'+String(i+1).padStart(2,'0')+'.json'),['notes.txt']);
  return Promise.resolve({ok:true,status:200,json:()=>Promise.resolve(names.map(n=>({name:n,path:'sauvegardes/auto/'+n,sha:'s-'+n})))});};
 assert.equal(await c.runAutoBackup(),true);
 assert.deepEqual(calls,['PUT sauvegardes/auto/grand-livre-2026-12.json','GET sauvegardes/auto','DELETE sauvegardes/auto/grand-livre-2025-11.json','DELETE sauvegardes/auto/grand-livre-2025-10.json']);
 assert.equal(c.sync.autoBackupMonth,'2026-12');calls.length=0;
 assert.equal(await c.runAutoBackup(),false,'already done this month');assert.deepEqual(calls,[]);
 c.sync.autoBackupMonth='';existing=true;assert.equal(await c.runAutoBackup(),true,'another device already did it');
 c.sync.autoBackupMonth='';c.sync.autoBackup=false;calls.length=0;assert.equal(await c.runAutoBackup(),false);assert.deepEqual(calls,[]);
});
test('the Funko Wiki catalogue (CC BY-SA) loads, has valid image links and completes the search',()=>{
 const c=setup(),path=require('node:path');
 const wiki=JSON.parse(fs.readFileSync(path.join(__dirname,'pop-catalog-wiki.json'),'utf8'));
 assert.equal(wiki.license,'CC BY-SA 3.0');assert.match(wiki.source,/funko\.fandom\.com/);assert.ok(wiki.items.length>10000);
 const w=c.catalogIndex(wiki,'Wiki');assert.ok(w.every(i=>!i.image||c.validPhotoUrl(i.image)),'every image link is a clean https URL');
 const idx=c.mergeCatalogIndex(c.catalogIndex(JSON.parse(fs.readFileSync(path.join(__dirname,'pop-catalog.json'),'utf8'))),w);
 const espeon=c.searchCatalog(idx,'884 soft color',5)[0];assert.equal(espeon.name,'Espeon (Soft Color)');assert.equal(espeon.source,'Wiki');assert.equal(espeon.year,'2026');assert.match(espeon.image,/^https:\/\/funko\.fandom\.com\/wiki\/Special:FilePath\//);
 assert.equal(c.searchCatalog(idx,'1709 stitch balloon',5)[0].name,'Stitch with Balloon','a 2026 Disney release');
});
test('credits: a pasted bank schedule is read, with its header, and the status follows the date',()=>{
 const c=setup();
 const fr=n=>n.toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,' ')+'€';const fd=iso=>iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4);
 const sched=plain(c.computeLoanSchedule(1200,9,24,'2026-01-04'));
 assert.equal(sched.length,24);assert.equal(sched[23][4],0);assert.equal(sched[0][1],54.82);
 const text='Montant emprunté: 1 200,00 €\nDurée de remboursement: 24 mois\nTAEG: 9,00 %\nAssurance: -\nDate de mise à disposition des fonds: 05/12/2025\n\nDate Montant de la mensualité Capital amorti Montant des intérêts inclus dans la mensualité Capital restant dû\n'+
  sched.map(r=>fd(r[0])+'\n'+fr(r[1])+'\n'+fr(r[2])+'\n'+fr(r[3])+'\n'+fr(r[4])).join('\n');
 const p=plain(c.parseLoanText(text));
 assert.deepEqual({principal:p.principal,months:p.months,rate:p.rate,insurance:p.insurance,fundsDate:p.fundsDate,n:p.rows.length},{principal:1200,months:24,rate:9,insurance:0,fundsDate:'2025-12-05',n:24});
 assert.deepEqual(p.rows,sched,'every row read back exactly');
 assert.deepEqual(plain(c.parseLoanText(text.replace(/\n(?=\d{2},|\d{1,3} \d{3},)/g,' '))).rows,sched,'cells on one line too');
 const st=c.loanStatus({principal:1200,schedule:sched},'2026-09-22');
 assert.equal(st.paidCount,9);assert.equal(st.restCount,15);assert.equal(st.capitalLeft,sched[8][4]);assert.equal(st.next,'2026-10-04');assert.equal(st.end,'2027-12-04');
 assert.equal(Math.round((st.paid+st.remainingToPay)*100),Math.round(st.totalCost*100));assert.equal(st.done,false);
 assert.equal(c.loanStatus({principal:1200,schedule:sched},'2028-01-01').done,true);
});
test('credits: monthly payments are recorded from the next due date only, and count in the daily allowance',()=>{
 const c=setup();let n=0;c.genId=()=> 'L'+(++n);c.state.accounts[0].initialBalance=3000;c.setApplePayAccount('a',true);
 const sched=c.computeLoanSchedule(1200,9,24,'2026-01-04');
 const loan=c.createLoan({name:'Prêt test',principal:1200,rate:9,schedule:sched,accountId:'a'});
 assert.equal(loan.recordFrom,'2026-09-23');assert.equal(c.materializeLoans('2026-09-22'),false,'no back-filling');
 assert.equal(c.dailyAllowance('2026-09-22').planned,0,'nothing due before the end of September');assert.equal(c.dailyAllowance('2026-10-01').planned,-sched[9][1],'the 4 October payment is planned');
 assert.equal(c.materializeLoans('2026-10-05'),true);const t=c.state.transactions.find(t=>t.id==='loan_L1_2026-10-04');
 assert.deepEqual({a:t.accountId,amount:t.amount,cat:t.category},{a:'a',amount:sched[9][1],cat:'Crédit'});
 assert.equal(c.materializeLoans('2026-10-05'),false,'only once');
 c.state.transactions=c.state.transactions.filter(x=>x.id!==t.id);c.markDeleted('transactions',t.id);assert.equal(c.materializeLoans('2026-10-05'),false,'a deleted payment stays deleted');
 const data=plain(c.dataPayload());assert.doesNotThrow(()=>c.validatePayload(data,true));
 assert.throws(()=>c.validatePayload({...data,loans:[{...data.loans[0],schedule:[['2026-13-01',1,1,0,0]]}]},true));
 assert.equal(c.deleteLoan('L1'),true);assert.ok(c.tombs('loans').L1);
});
test('credits: payments can be counted on the 1st of the month, also on an existing loan',()=>{
 const c=setup();let n=0;c.genId=()=> 'L'+(++n);
 const sched=c.computeLoanSchedule(1200,9,24,'2026-01-04');
 const loan=c.createLoan({name:'Prêt test',principal:1200,schedule:sched,accountId:'a',recordDay:1});
 assert.equal(loan.recordDay,1);assert.equal(c.loanRecordDate(loan,'2026-10-04'),'2026-10-01');
 assert.equal(c.materializeLoans('2026-10-01'),true);assert.equal(c.state.transactions.find(t=>t.id==='loan_L1_2026-10-04').date,'2026-10-01','counted on the 1st');
 assert.equal(c.dailyAllowance('2026-10-02').planned,0,'October already counted');
 const old=c.createLoan({name:'Ancien prêt',principal:1200,schedule:sched});assert.equal(old.accountId,undefined);
 c.todayStr=()=> '2026-10-02';
 assert.equal(c.updateLoanRecording('L2','a',true),true);assert.equal(old.recordFrom,'2026-10-03');assert.equal(old.recordDay,1);
 assert.deepEqual(plain(c.state.transactions.filter(t=>t.loanId==='L2').map(t=>t.date)),['2026-10-01'],'October is not due yet (the 4th): counted at once on the 1st');
 assert.equal(c.materializeLoans('2026-11-01'),true);assert.equal(c.state.transactions.find(t=>t.id==='loan_L2_2026-11-04').date,'2026-11-01');
 c.updateLoanRecording('L2','a',false);assert.equal(old.recordDay,undefined);assert.equal(old.recordFrom,'2026-10-03','same account: start date kept');
 c.updateLoanRecording('L2','',false);assert.equal(old.accountId,undefined);assert.equal(old.recordFrom,undefined);
 assert.doesNotThrow(()=>c.validatePayload(plain(c.dataPayload()),true));
});
test('credits: an existing loan can be edited without losing its schedule',()=>{
 const c=setup();let n=0;c.genId=()=> 'L'+(++n);
 const sched=c.computeLoanSchedule(1200,9,24,'2026-01-04');
 const loan=c.createLoan({name:'Prêt test',principal:1200,rate:9,schedule:sched,fundsDate:'2025-12-05'});
 const d=c.editLoanDraft(loan);assert.equal(d.editId,'L1');assert.equal(d.first,'2026-01-04');assert.equal(d.months,24);assert.equal(d.source,'existing');
 assert.equal(c.updateLoan('L1',{name:'  Prêt   voiture ',principal:1200,rate:9,schedule:d.schedule,fundsDate:'2025-12-05'}),true);
 assert.equal(loan.name,'Prêt voiture');assert.equal(loan.schedule,sched,'same schedule kept');
 const longer=c.computeLoanSchedule(1200,9,36,'2026-01-04');c.updateLoan('L1',{name:'Prêt voiture',principal:1200,rate:9,schedule:longer});
 assert.equal(loan.months,36);assert.equal(loan.schedule.length,36);
 c.updateLoan('L1',{name:'',principal:0,rate:NaN});assert.equal(loan.name,'Prêt voiture','empty name ignored');assert.equal(loan.principal,1200);assert.equal(loan.rate,undefined);
 assert.doesNotThrow(()=>c.validatePayload(plain(c.dataPayload()),true));
});
test('credits: a schedule with insurance, deferred months (REP) and yearly totals is read correctly',()=>{
 const c=setup();const fr=n=>n.toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,' ');
 // fictional loan: 3 000 €, 5 %, insurance 4,00 € a month, months 3 and 6 deferred
 const base=c.computeLoanSchedule(3000,5,12,'2026-01-04'),rows=[];let rep=0;
 base.forEach((r,i)=>{const deferred=(i===2||i===5);if(deferred)rep+=Math.round((r[1]+4)*100)/100;rows.push({n:deferred?'REP':String(i+1).padStart(3,'0'),date:r[0],pay:deferred?null:Math.round((r[1]+4)*100)/100,cap:r[2],int:r[3],ins:4,rem:r[4],rep:rep||null});});
 let text="N° d'échéance\nDate d'échéance\nMontant de votre mensualité (en €)\nCapital amorti (en €)\nIntérêts (en €)\nPrime assurance mensuelle (en €)\nCapital restant dû (en €)\nMensualité(s) reportée(s)* (en €)\n";
 rows.forEach((r,i)=>{text+=r.n+'\n'+r.date.slice(8,10)+'/'+r.date.slice(5,7)+'/'+r.date.slice(0,4)+'\n'+(r.pay?fr(r.pay)+'\n':'')+fr(r.cap)+'\n'+fr(r.int)+'\n'+fr(r.ins)+'\n'+fr(r.rem)+'\n'+(r.rep?fr(r.rep)+'\n':'');
  if(i===5) text+="TOTAL DES INTERETS DE L'ANNEE 2026 :\n"+fr(77.77)+"\nTOTAL DES PRIMES D'ASSURANCE DE L'ANNEE 2026 :\n"+fr(24)+"\n";});
 const p=plain(c.parseLoanText(text));
 assert.equal(p.rows.length,14,'two catch-up months added for the deferred ones');assert.equal(p.catchUpAdded,2);assert.equal(p.principalFromHeader,undefined);
 rows.forEach((r,i)=>{const got=p.rows[i];assert.equal(got[0],r.date);assert.equal(got[1],r.pay||0,'payment '+i);assert.equal(got[2],r.cap);assert.equal(got[3],r.int);assert.equal(got[4],r.rem);assert.equal(got[5],4);assert.equal(got[6]||0,r.rep||0,'deferred '+i);});
 const loan={id:'X',name:'Prêt test',principal:3000,schedule:p.rows,accountId:'a',recordFrom:'2026-01-01'};c.state.loans=[loan];
 const st=c.loanStatus(loan,'2026-07-10');assert.equal(st.deferredCount,2);assert.equal(st.deferred,rows[6].rep);assert.equal(st.insuranceTotal,48);assert.equal(st.insuranceLeft,20);
 assert.equal(st.remainingToPay,Math.round((rows.slice(7).reduce((s,r)=>s+r.pay,0)+rows[11].rep)*100)/100,'unpaid deferred months still to pay');
 c.materializeLoans('2026-07-10');const made=c.state.transactions.filter(t=>t.loanId==='X');assert.equal(made.length,5,'no expense for the two deferred months');assert.ok(made.every(t=>t.amount>0));
 assert.doesNotThrow(()=>c.validatePayload(plain({...c.dataPayload(),loans:[{...loan,updatedAt:1}]}),true));
});
test('credits: the last instalment with an empty remaining cell and the catch-up rows of deferred months are read',()=>{
 const c=setup();const fr=n=>n.toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,' ');
 const base=c.computeLoanSchedule(900,6,6,'2026-01-10');let text='',rep=0;const pays=[];
 base.forEach((r,i)=>{const deferred=i===1||i===3;const pay=Math.round((r[1]+3)*100)/100;pays.push(pay);if(deferred)rep=Math.round((rep+pay)*100)/100;
  const last=i===base.length-1;
  text+=(deferred?'REP':'00'+(i+1))+'\n'+r[0].slice(8,10)+'/'+r[0].slice(5,7)+'/'+r[0].slice(0,4)+'\n'+(deferred?'':fr(pay)+'\n')+fr(r[2])+'\n'+fr(r[3])+'\n3,00\n'+(last?'':fr(r[4])+'\n')+(rep?fr(rep)+'\n':'');});
 // two catch-up months after the capital is repaid, with a yearly total in between
 text+='10/07/2026\n'+fr(pays[1])+'\n'+fr(rep-pays[1])+'\nTOTAL DES INTERETS DE L\'ANNEE 2026 :\n'+fr(12.34)+'\n10/08/2026\n'+fr(pays[3])+'\n';
 const rows=plain(c.parseLoanText(text).rows);
 assert.equal(rows.length,8);assert.equal(rows[5][4],0,'empty remaining cell = 0');assert.equal(rows[5][6],rep,'and the next number is the deferred total');
 assert.deepEqual(rows[6],['2026-07-10',pays[1],0,0,0,0,Math.round((rep-pays[1])*100)/100]);assert.deepEqual(rows[7],['2026-08-10',pays[3],0,0,0,0,0]);
 const st=c.loanStatus({principal:900,schedule:rows},'2026-06-15');
 assert.equal(st.capitalLeft,0);assert.equal(st.remainingToPay,Math.round((pays[1]+pays[3])*100)/100,'the catch-up payments are what is left, counted once');assert.equal(st.next,'2026-07-10');assert.equal(st.end,'2026-08-10');
});
test('loan: missing catch-up rows are added after the last capital, and the amount owed includes deferred months',()=>{
 const c=setup();
 // fictional loan: 1 000 €, insurance 5,00 €, one deferred month, the catch-up row is missing from the paste
 const text=['Montant emprunté: 1 000,00 €',
  '01 | 10/01/2026 | 215,00 | 200,00 | 10,00 | 5,00 | 800,00',
  'REP | 10/02/2026 | 202,00 | 8,00 | 5,00 | 598,00 | 215,00',
  '03 | 10/03/2026 | 215,00 | 204,00 | 6,00 | 5,00 | 394,00 | 215,00',
  '04 | 10/04/2026 | 215,00 | 206,00 | 4,00 | 5,00 | 188,00 | 215,00',
  '05 | 10/05/2026 | 195,00 | 188,00 | 2,00 | 5,00 | 215,00'].join('\n');
 const p=c.parseLoanText(text);
 assert.equal(p.catchUpAdded,1);assert.equal(p.rows.length,6);
 assert.deepEqual(plain(p.rows[4]),['2026-05-10',195,188,2,0,5,215]);
 assert.deepEqual(plain(p.rows[5]),['2026-06-10',215,0,0,0,0,0],'the usual payment, not the smaller last one');
 const st=c.loanStatus({principal:1000,schedule:p.rows},'2026-04-15');
 assert.equal(st.capitalLeft,188);assert.equal(st.deferred,215);assert.equal(st.owedLeft,403,'like the bank: capital + deferred months');
 assert.equal(st.count,6);assert.equal(st.end,'2026-06-10');assert.equal(st.remainingToPay,410);
 assert.equal(c.withCatchUp(p.rows).added,0,'nothing added twice');
 const longer=c.withCatchUp(p.rows.slice(0,5).map((r,i)=>i===4?[r[0],r[1],r[2],r[3],0,5,500]:r));
 assert.equal(longer.added,3);assert.deepEqual(plain(longer.rows.slice(-3).map(r=>[r[1],r[6]])),[[215,285],[215,70],[70,0]]);
 c.state.loans=[{id:'L',name:'Test',principal:1000,schedule:p.rows,updatedAt:1}];
 assert.equal(c.loansSummary('2026-04-15').capitalLeft,403);
});
test('loan: deferring the next instalment moves it to the end, notes the fee, and can be undone',()=>{
 const c=setup();
 // fictional loan: 600 €, 0 %, 6 instalments of 100 € on the 5th, recorded on the 1st of the month on account a
 const schedule=c.computeLoanSchedule(600,0,6,'2026-07-05');
 const loan={id:'D',name:'Prêt fictif',principal:600,schedule:plain(schedule),accountId:'a',recordFrom:'2026-06-01',recordDay:1,updatedAt:1};
 c.state.loans=[loan];c.materializeLoans('2026-10-02');
 assert.ok(c.state.transactions.some(t=>t.id==='loan_D_2026-10-05'),'October already recorded on the 1st');
 const before=c.loanStatus(loan,'2026-10-02');
 assert.equal(c.deferLoanPayment('D',-1,'2026-10-02'),false,'negative fee refused');
 assert.equal(c.deferLoanPayment('D',12.5,'2026-10-02'),'2026-10-05');
 const rows=plain(loan.schedule);
 assert.equal(rows.length,7);assert.equal(rows[3][1],0);assert.equal(rows[3][6],100);assert.equal(rows[5][6],100);
 assert.deepEqual(rows[6],['2027-01-05',100,0,0,0,0,0],'caught up after the last instalment');
 assert.ok(!c.state.transactions.some(t=>t.id==='loan_D_2026-10-05'),'the recorded instalment is removed');
 assert.ok(c.tombs('transactions')['loan_D_2026-10-05']);
 const fee=c.state.transactions.find(t=>t.id==='loan_D_fee_2026-10-05');assert.equal(fee.amount,12.5);assert.equal(fee.date,'2026-10-01');
 const st=c.loanStatus(loan,'2026-10-02');
 assert.equal(st.count,7);assert.equal(st.end,'2027-01-05');assert.equal(st.fees,12.5);assert.equal(st.feesLeft,12.5);
 assert.equal(st.remainingToPay,Math.round((before.remainingToPay+12.5)*100)/100,'same total, plus the fee');
 assert.equal(st.next,'2026-11-05');
 assert.doesNotThrow(()=>c.validatePayload(plain({...c.dataPayload()}),true));
 // a second deferral stacks
 assert.equal(c.deferLoanPayment('D',0,'2026-10-02'),'2026-11-05');assert.equal(loan.schedule.length,8);assert.equal(loan.schedule[5][6],200);
 assert.equal(c.undoLoanDeferral('D','2026-11-05','2026-10-02'),true);
 assert.equal(c.undoLoanDeferral('D','2026-10-05','2026-10-02'),true);
 assert.deepEqual(plain(loan.schedule),plain(schedule),'back to the original schedule');assert.equal(loan.deferrals,undefined);
 assert.ok(!c.state.transactions.some(t=>t.id==='loan_D_fee_2026-10-05'),'fee removed');
 assert.equal(loan.txRev['2026-10-05'],1);assert.ok(c.state.transactions.some(t=>t.id==='loan_D_2026-10-05_r1'&&t.amount===100),'the instalment comes back under a new id');
 c.materializeLoans('2026-10-02');assert.equal(c.state.transactions.filter(t=>t.loanId==='D'&&t.date==='2026-10-01').length,1,'no duplicate');
 assert.doesNotThrow(()=>c.validatePayload(plain({...c.dataPayload()}),true));
});
test('recurring coverage index: deleted, suffixed and hand-moved occurrences all count as covered',()=>{
 const c=setup();const r=rule({id:"r_1",day:5,startDate:'2026-06-01'});c.state.recurring=[r];
 c.state.transactions=[tx({id:'rec_r_1_2026-06-x2',recurringId:'r_1',date:'2026-06-05'}),tx({id:'manual',recurringId:'r_1',recurringMonth:'2026-07',date:'2026-07-28'})];
 c.tombs('transactions')['rec_r_1_2026-08']=1;
 const idx=c.recurringCoverIndex();
 assert.equal(c.recurringCovered(r,'2026-06-05',idx),true,'suffixed id');
 assert.equal(c.recurringCovered(r,'2026-07-05',idx),true,'moved by hand, same month');
 assert.equal(c.recurringCovered(r,'2026-08-05',idx),true,'deleted stays deleted');
 assert.equal(c.recurringCovered(r,'2026-09-05',idx),false);
 assert.equal(c.recurringCovered(r,'2026-09-05'),false,'works without a prebuilt index');
 c.materializeRecurring();
 assert.deepEqual(plain(c.state.transactions.filter(t=>t.recurringId==='r_1').map(t=>t.recurringMonth||t.date.slice(0,7)).sort()),['2026-06','2026-07','2026-09']);
});
test('credits: the TAEG typed in is converted to the monthly rate before computing the instalments',()=>{
 const c=setup();
 assert.equal(c.taegToNominal(0),0);assert.equal(Math.round(c.taegToNominal(12)*10000)/10000,11.3866);
 // fictional loan: 1 000 €, TAEG 12 %, 12 months -> instalment from the 11.3866 % monthly-based rate
 const s=c.computeLoanSchedule(1000,c.taegToNominal(12),12,'2026-01-10');
 assert.equal(s[0][1],88.56,'not 88.85, which a 12 % monthly-based rate would give');
 assert.equal(c.computeLoanSchedule(1000,12,12,'2026-01-10')[0][1],88.85);
 assert.equal(Math.round(s.reduce((t,r)=>t+r[2],0)*100)/100,1000,'the whole capital is repaid');
});
test('to do list: quick entry, sections by date and by list, priority first',()=>{
 const c=setup();let n=0;c.genId=()=> 't'+(++n);
 assert.deepEqual(plain(c.parseTodoInput('Appeler le garage demain #auto !','2026-09-22')),{title:'Appeler le garage',list:'auto',due:'2026-09-23',prio:true});
 assert.deepEqual(plain(c.parseTodoInput("Courses aujourd’hui",'2026-09-22')),{title:'Courses',list:'',due:'2026-09-22',prio:false});
 assert.equal(c.createTodo({title:'   '}),null,'empty title refused');
 c.createTodo({title:'Sans date'});c.createTodo({title:'En retard',due:'2026-09-20',list:'Admin'});c.createTodo({title:'Aujourd’hui',due:'2026-09-22'});
 c.createTodo({title:'Important',due:'2026-09-22',prio:true,list:'Admin'});c.createTodo({title:'Plus tard',due:'2026-11-01'});
 const g=plain(c.todoGroups('date','2026-09-22'));
 assert.deepEqual(g.map(x=>x.section),['overdue','today','later','none']);
 assert.deepEqual(g[1].items.map(t=>t.title),['Important','Aujourd’hui'],'priority first');
 assert.deepEqual(plain(c.todoGroups('list','2026-09-22')).map(x=>x.label),['Admin','Sans liste']);
 assert.deepEqual(plain(c.todoCounts('2026-09-22')),{overdue:1,today:2,pending:5,done:0});
 assert.match(c.todayCardHTML('2026-09-22'),/3 tâches<\/strong><span>dont 1 en retard/);
 assert.doesNotThrow(()=>c.validatePayload(plain(c.dataPayload()),true));
});
test('to do list: a repeating task leaves a done copy and moves to its next date; done tasks can be cleared',()=>{
 const c=setup();let n=0;c.genId=()=> 't'+(++n);
 const t=c.createTodo({title:'Sortir les poubelles',due:'2026-09-15',repeat:'week'});
 assert.equal(c.toggleTodo(t.id,'2026-09-22'),true);
 assert.equal(t.due,'2026-09-29','next date after today, no catch-up series');assert.equal(t.done,undefined);
 const copy=c.state.todos.find(x=>x.done);assert.equal(copy.title,'Sortir les poubelles');assert.equal(copy.done,'2026-09-22');assert.equal(copy.repeat,undefined);
 assert.equal(c.nextTodoDue('2026-01-31','month','2026-01-31'),'2026-02-28');assert.equal(c.nextTodoDue('2026-09-22','day','2026-09-22'),'2026-09-23');
 const once=c.createTodo({title:'Une fois'});c.toggleTodo(once.id,'2026-09-22');assert.equal(once.done,'2026-09-22');
 c.toggleTodo(once.id,'2026-09-22');assert.equal(once.done,undefined,'unchecked');
 c.toggleTodo(once.id,'2026-09-22');
 assert.equal(c.createTodo({title:'Sans date qui revient',repeat:'day'}).repeat,undefined,'no repetition without a date');
 assert.equal(c.clearDoneTodos(),2);assert.ok(c.tombs('todos')[once.id]);assert.equal(c.state.todos.filter(x=>x.done).length,0);
 assert.equal(c.deleteTodo(t.id),true);assert.ok(c.tombs('todos')[t.id]);
});
test('to do list: tasks sync between two devices, deletions win, and bad tasks are refused',()=>{
 const a=setup(),b=setup();let n=0;a.genId=()=> 'x'+(++n);
 const t=a.createTodo({title:'Renouveler la carte',list:'Admin',due:'2026-10-01'});
 b.mergeRemoteIntoState(plain(a.dataPayload()));assert.equal(b.state.todos.length,1);assert.equal(b.state.todos[0].list,'Admin');
 b.toggleTodo(t.id,'2026-09-22');b.state.todos[0].updatedAt+=1000;/* frozen test clock */a.mergeRemoteIntoState(plain(b.dataPayload()));assert.equal(a.state.todos[0].done,'2026-09-22');
 a.state.todos[0].updatedAt=0;a.deleteTodo(t.id);a.tombs('todos')[t.id]+=5000;b.mergeRemoteIntoState(plain(a.dataPayload()));assert.equal(b.state.todos.length,0,'deleted everywhere');
 const data=plain(a.dataPayload());
 assert.throws(()=>a.validatePayload({...data,todos:[{id:'z',title:'',updatedAt:1}]},true));
 assert.throws(()=>a.validatePayload({...data,todos:[{id:'z',title:'Ok',repeat:'hourly',updatedAt:1}]},true));
 assert.throws(()=>a.validatePayload({...data,todos:[{id:'z',title:'Ok',due:'2026-02-30',updatedAt:1}]},true));
 const legacy={...data};delete legacy.todos;assert.deepEqual(plain(a.validatePayload(legacy,true).todos),[],'older backups stay readable');
});
test('shopping lists: named lists, aisles, no doubles, basket, duplicate and delete',()=>{
 const c=setup();let n=0;c.genId=()=> 's'+(++n);
 const r=t=>c.shopRayon(t).key;
 assert.equal(r('Tomates'),'fruits');assert.equal(r('2 paquets de pâtes'),'sale');assert.equal(r('Crème solaire'),'hygiene','longest keyword wins');
 assert.equal(r('Crème fraîche'),'frais');assert.equal(r('Liquide vaisselle'),'maison');assert.equal(r('Œufs'),'frais','œ is read as oe');assert.equal(r('Cadeau'),'autre');
 assert.equal(c.createShopList('  ','🍕'),null,'a name is needed');
 const pizza=c.createShopList('Pizza maison','🍕');assert.equal(pizza.emoji,'🍕');
 assert.equal(c.createShopList('Bizarre','💥').emoji,'🛒','unknown emoji falls back');
 assert.equal(c.addShopListItem(pizza.id,'mozzarella'),'added');assert.equal(c.shopItemsOf(pizza.id)[0].title,'Mozzarella','capitalised');
 assert.equal(c.addShopListItem(pizza.id,'Mozzarella'),'already');c.addShopListItem(pizza.id,'Champignons');c.addShopListItem(pizza.id,'Farine');
 assert.deepEqual(plain(c.shopGroups(c.shopItemsOf(pizza.id))).map(g=>g.key),['s:fruits','s:frais','s:sucre'],'store order');
 const farine=c.shopItemsOf(pizza.id).find(i=>i.title==='Farine');c.toggleShopItem(farine.id,'2026-09-22');
 assert.deepEqual(plain(c.shopStats(pizza.id)),{total:3,done:1,pending:2,subs:0});
 assert.equal(c.addShopListItem(pizza.id,'farine'),'back','back from the basket');c.toggleShopItem(farine.id,'2026-09-22');
 assert.equal(c.restockShopList(pizza.id),1);c.toggleShopItem(farine.id,'2026-09-22');
 const copy=c.createShopList('Pizza bis','🍕',pizza.id);assert.equal(c.shopItemsOf(copy.id).length,3,'duplicated, all to buy');assert.ok(c.shopItemsOf(copy.id).every(i=>!i.done));
 assert.equal(c.clearShopBasket([pizza.id]),1);assert.ok(c.tombs('shopItems')[farine.id]);
 assert.equal(c.updateShopList(pizza.id,'Pizza du samedi','🧀'),true);assert.equal(c.shopListById(pizza.id).emoji,'🧀');
 assert.equal(c.deleteShopList(copy.id),true);assert.equal(c.shopItemsOf(copy.id).length,0);assert.ok(c.tombs('shopLists')[copy.id]);
 assert.doesNotThrow(()=>c.validatePayload(plain(c.dataPayload()),true));
 assert.throws(()=>c.validatePayload({...plain(c.dataPayload()),shopItems:[{id:'z',listId:'x',title:'',updatedAt:1}]},true));
});
test('shopping lists: store mode gathers the chosen lists; old Courses items move to the Courses list once, on every device',()=>{
 const c=setup();let n=0;c.genId=()=> 'm'+(++n);
 const a=c.createShopList('Semaine','🛒'),b=c.createShopList('Apéro','🥂');
 c.addShopListItem(a.id,'Lait');c.addShopListItem(b.id,'Citrons');c.addShopListItem(b.id,'Eau gazeuse');
 assert.deepEqual(plain(c.storeListIds()),[a.id,b.id]);c.state.shopStoreOff=[b.id];assert.deepEqual(plain(c.storeListIds()),[a.id]);
 assert.equal(c.shopPendingCount(),3);
 // migration from the old Courses view of the to do list
 const old=setup();old.state.todos=[{id:'o1',title:'Tomates',list:'Courses',createdAt:'2026-09-01T00:00:00Z',updatedAt:1},{id:'o2',title:'Pain',list:'courses',done:'2026-09-20',updatedAt:1},{id:'t',title:'Vraie tâche',updatedAt:1}];
 const twin=setup();twin.state.todos=plain(old.state.todos);
 assert.equal(old.normalizeState(),true);assert.equal(old.normalizeState(),false,'only once');
 assert.deepEqual(plain(old.state.shopLists).map(l=>[l.id,l.name,l.emoji]),[['courses','Courses','🛒']]);
 assert.deepEqual(plain(old.state.shopItems).map(i=>[i.id,i.title,i.done||'']),[['o1','Tomates',''],['o2','Pain','2026-09-20']]);
 assert.deepEqual(plain(old.state.todos).map(t=>t.id),['t']);assert.ok(old.tombs('todos').o1);
 twin.normalizeState();twin.mergeRemoteIntoState(plain(old.dataPayload()));
 assert.equal(twin.state.shopLists.length,1,'no double Courses list from two devices');assert.equal(twin.state.shopItems.length,2);
 // #courses from the to do list goes to the Courses list
 assert.equal(old.addShopItem('Beurre'),'added');assert.equal(old.shopItemsOf('courses').length,3);
});
test('weak network: GitHub calls give up after a delay, the app goes offline, keeps the changes and retries by itself',async()=>{
 const c=setup();const timers=[];c.setTimeout=(f,ms)=>{timers.push({f,ms});return timers.length;};c.clearTimeout=()=>{};
 c.AbortController=AbortController;
 // a request that never answers, until it is aborted
 c.fetch=(url,o)=>new Promise((res,rej)=>{const stop=()=>{const e=new Error('aborted');e.name='AbortError';rej(e);};if(o.signal.aborted)stop();else o.signal.addEventListener('abort',stop);});
 const p=c.ghFetch('https://api.github.com/x',{headers:{}});
 const t=timers.find(x=>x.ms===25000);assert.ok(t,'25 s delay');t.f();
 await assert.rejects(p,e=>e.offline===true&&/délai dépassé/.test(e.message));
 timers.length=0;c.ghFetch('https://api.github.com/x',{method:'PUT',body:'x'.repeat(200000)}).catch(()=>{});
 assert.equal(timers[0].ms,35000,'a bigger upload gets more time');
 // a sync on that network: offline status, changes kept, a retry is planned
 c.sync.token='fictif';c.sync.owner='compte-test';c.sync.repo='depot-test';c.sync.path='grand-livre.json';c.sync.branch='main';c.navigator.onLine=true;c.sync.dirty=true;
 c.fetch=()=>Promise.reject(Object.assign(new Error('Réseau trop lent : délai dépassé.'),{offline:true}));
 c.saveSyncSettings=()=>{};timers.length=0;
 assert.equal(await c.syncNow(),false);
 assert.equal(c.sync.status,'offline');assert.equal(c.sync.dirty,true,'changes still waiting');
 assert.ok(timers.some(x=>x.ms===20000),'retry in 20 s');
 c.scheduleSyncRetry();assert.ok(timers.some(x=>x.ms===40000),'then 40 s');
});
test('calendar reminders: a valid .ics for a task (with repetition) and for the remaining loan payments',()=>{
 const c=setup();
 const ics=c.todoIcs({id:'t1',title:'Payer, vite; la cantine',due:'2026-10-05',repeat:'week',note:'Ligne 1\nLigne 2'});
 assert.match(ics,/^BEGIN:VCALENDAR\r\n/);assert.match(ics,/END:VCALENDAR\r\n$/);
 assert.match(ics,/DTSTART:20261005T090000\r\n/);assert.match(ics,/DTEND:20261005T091500\r\n/);
 assert.match(ics,/SUMMARY:Payer\\, vite\\; la cantine\r\n/,'commas and semicolons escaped');
 assert.match(ics,/RRULE:FREQ=WEEKLY\r\n/);assert.match(ics,/DESCRIPTION:Ligne 1\\nLigne 2/);
 assert.match(ics,/UID:todo-t1@grand-livre/);assert.match(ics,/BEGIN:VALARM[\s\S]*TRIGGER:-PT0M[\s\S]*END:VALARM/);
 assert.ok(ics.split('\r\n').every(l=>l.length<=74),'lines folded');
 const sched=c.computeLoanSchedule(1200,0,12,'2026-01-04');
 const l=c.loanIcs({id:'L',name:'Prêt fictif',schedule:sched},'2026-09-22');
 assert.match(l,/DTSTART:20261004T090000/);assert.match(l,/RRULE:FREQ=MONTHLY;COUNT=3/);assert.match(l,/TRIGGER:-P1D/,'the day before');
 assert.equal(c.loanIcs({id:'L',name:'x',schedule:sched},'2027-01-05'),null,'nothing left');
});
test('Apple Pay duplicates: same amount within a day is flagged, and can be resolved three ways',()=>{
 const c=setup();c.saveUiPrefs=()=>{};
 const ap=(id,amount,date,extra={})=>tx({id,amount,date,note:'Boulangerie test',merchant:'Boulangerie test',source:'applepay',category:'À classer',...extra});
 c.state.transactions=[ap('ap1',10,'2026-09-20'),tx({id:'m1',amount:10,date:'2026-09-21',note:'Pain',category:'Alimentation'}),
  ap('ap2',4.5,'2026-09-18'),tx({id:'m2',amount:4.5,date:'2026-09-15',note:'Trop loin'}),
  ap('ap3',7,'2026-09-10'),tx({id:'r1',amount:7,date:'2026-09-10',recurringId:'x'}),
  ap('ap4',12,'2026-09-05'),tx({id:'m4',amount:12,date:'2026-09-05',note:'Autre chose'})];
 let d=c.applePayDuplicates().map(p=>p.ap.id+'/'+p.manual.id);
 assert.deepEqual(plain(d),['ap1/m1','ap4/m4'],'3 days apart and recurring entries are not flagged');
 assert.equal(c.resolveDuplicate('ap1','m1','ap'),true);
 const kept=c.state.transactions.find(t=>t.id==='ap1');assert.equal(kept.category,'Alimentation','your category kept');assert.equal(kept.note,'Pain');
 assert.ok(!c.state.transactions.some(t=>t.id==='m1'));assert.ok(c.tombs('transactions').m1);
 assert.equal(c.resolveDuplicate('ap4','m4','both'),true);assert.equal(c.applePayDuplicates().length,0,'not a duplicate: remembered');
 c.state.dupIgnored=[];c.resolveDuplicate('ap4','m4','manual');assert.ok(!c.state.transactions.some(t=>t.id==='ap4'));assert.ok(c.tombs('transactions').ap4);
 assert.match(c.duplicatesBannerHTML()||'x',/x|doublon/);
});
test('Siri summary also says the tasks due today and the shopping list',()=>{
 const c=setup();let n=0;c.genId=()=> 'q'+(++n);
 c.createTodo({title:'Tâche',due:'2026-09-22'});c.createTodo({title:'Vieille',due:'2026-09-01'});c.addShopItem('Lait');c.addShopItem('Pain');
 const s=c.siriSummary('2026-09-22');
 assert.match(s.phrase,/2 tâches pour aujourd’hui, dont 1 en retard\. 2 articles sur ta liste de courses\.$/);
 assert.equal(s.taches,2);assert.equal(s.courses,2);
});
test('shopping sub-lists: one level, totals include them, duplicated and deleted with their list, store mode follows',()=>{
 const c=setup();let n=0;c.genId=()=> 'u'+(++n);
 const ny=c.createShopList('Nouvel an','🥂');c.addShopListItem(ny.id,'Champagne');
 const boursin=c.createShopList('Feuilleté boursin','🧀','',ny.id);assert.equal(boursin.parentId,ny.id);
 c.addShopListItem(boursin.id,'Pâte feuilletée');c.addShopListItem(boursin.id,'Boursin');
 assert.equal(c.createShopList('Trop profond','🍕','',boursin.id),null,'only one level');
 assert.deepEqual(plain(c.topShopLists()).map(l=>l.name),['Nouvel an']);
 assert.deepEqual(plain(c.childShopLists(ny.id)).map(l=>l.name),['Feuilleté boursin']);
 assert.deepEqual(plain(c.shopStats(ny.id)),{total:3,done:0,pending:3,subs:1},'totals include the sub-list');
 const pate=c.shopItemsOf(boursin.id)[0];c.toggleShopItem(pate.id,'2026-12-30');
 assert.equal(c.restockShopList(ny.id),1,'restock reaches the sub-lists');c.toggleShopItem(pate.id,'2026-12-30');
 assert.equal(c.clearShopBasket(c.shopTreeIds(ny.id)),1);
 // a recipe reused in another list
 const other=c.createShopList('Apéro','🍕');const reuse=c.createShopList('Feuilleté boursin','🧀',boursin.id,other.id);
 assert.equal(c.shopItemsOf(reuse.id).length,1,'items of the recipe copied');
 // duplicate a whole list: sub-lists come along
 const copy=c.createShopList('Nouvel an 2028','🥂',ny.id);
 assert.equal(c.childShopLists(copy.id).length,1);assert.equal(c.shopStats(copy.id).total,2);
 // store mode: an included list brings its sub-lists
 c.state.shopStoreOff=[other.id,copy.id];assert.deepEqual(plain(c.storeListIds()).sort(),[ny.id,boursin.id].sort());
 // delete the list: its sub-lists and items go too
 assert.equal(c.deleteShopList(ny.id),true);
 assert.ok(!c.state.shopLists.some(l=>l.id===boursin.id));assert.ok(c.tombs('shopLists')[boursin.id]);assert.equal(c.shopItemsOf(boursin.id).length,0);
 // an orphan sub-list (parent deleted on another device) becomes a main list
 c.state.shopLists.push({id:'orph',name:'Orpheline',emoji:'🍕',parentId:'gone',updatedAt:1});
 assert.ok(c.topShopLists().some(l=>l.id==='orph'));
 assert.doesNotThrow(()=>c.validatePayload(plain(c.dataPayload()),true));
 assert.throws(()=>c.validatePayload({...plain(c.dataPayload()),shopLists:[{id:'x',name:'X',emoji:'🍕',parentId:'x',updatedAt:1}]},true),'a list cannot be its own parent');
});
test('shopping aisles know common cheese brands',()=>{
 const c=setup();for(const t of ['Boursin','Kiri','Babybel','Feta','Mascarpone','Fromage râpé']) assert.equal(c.shopRayon(t).key,'frais',t);
});
test('budgets: a monthly cap per category, orange from 80 %, red over 100 %, synced with their own timestamps',()=>{
 const c=setup();
 c.state.transactions=[tx({id:'r1',amount:170,category:'Restaurant',date:'2026-09-10'}),tx({id:'r2',amount:30,category:'Restaurant',date:'2026-08-10'}),
  tx({id:'c1',amount:260,category:'Courses',date:'2026-09-12'}),tx({id:'l1',amount:20,category:'Loisirs',date:'2026-09-05'})];
 assert.equal(c.setBudget('Restaurant','200'),true);assert.equal(c.setBudget('Courses',250),true);assert.equal(c.setBudget('Loisirs','100,5'),true);
 assert.equal(c.setBudget('Restaurant',200),false,'unchanged');
 const st=plain(c.budgetStatus('2026-09'));
 assert.deepEqual(st.map(b=>[b.cat,b.spent,b.pct,b.level]),[['Courses',260,104,'over'],['Restaurant',170,85,'warn'],['Loisirs',20,20,'ok']]);
 assert.equal(st[1].left,30);assert.equal(st[0].left,-10);
 assert.equal(c.setBudget('Loisirs',''),true,'empty removes it');assert.equal(c.state.budget.targets.Loisirs,undefined);assert.ok(c.state.budget.ts.Loisirs>0);
 assert.match(c.budgetCardHTML(),/Dépassé de 10,00/);
 // another device changes Restaurant later: its value wins
 const remote=plain(c.dataPayload());remote.budget.targets.Restaurant=300;remote.budget.ts.Restaurant=c.state.budget.ts.Restaurant+1000;
 c.mergeRemoteIntoState(remote);assert.equal(c.state.budget.targets.Restaurant,300);
 assert.ok(!c.budgetCategories().includes('À classer'));
});
test('shopping: share text by aisle with sub-lists, and habitual items come back as shortcuts',()=>{
 const c=setup();let n=0;c.genId=()=> 'h'+(++n);
 const ny=c.createShopList('Nouvel an','🥂');c.addShopListItem(ny.id,'Champagne');
 const sub=c.createShopList('Feuilleté boursin','🧀','',ny.id);c.addShopListItem(sub.id,'Boursin');c.addShopListItem(sub.id,'Pâte feuilletée');
 c.toggleShopItem(c.shopItemsOf(ny.id)[0].id,'2026-12-30');
 assert.equal(c.shopShareText(ny.id),'🥂 Nouvel an\n\n🧀 Frais\n• Boursin (Feuilleté boursin)\n• Pâte feuilletée (Feuilleté boursin)','only what is left, by aisle, with the sub-list');
 assert.match(c.shopShareText(c.createShopList('Vide','🛒').id),/Rien à acheter/);
 c.recordShopBought('Lait','2026-12-01');c.recordShopBought('lait','2026-12-08');c.recordShopBought('Pain','2026-12-08');
 c.recordShopBought('Pain','2026-12-09');c.recordShopBought('Pain','2026-12-10');c.recordShopBought('Café','2026-12-10');
 assert.deepEqual(plain(c.shopHabituals(ny.id)),['Pain','lait'],'bought at least twice, most often first');
 c.addShopListItem(ny.id,'Pain');assert.deepEqual(plain(c.shopHabituals(ny.id)),['lait'],'not shown when already on the list');
});
test('bank CSV import: columns recognised, labels cleaned, duplicates and older lines unchecked, never imported twice',()=>{
 const c=setup();c.state.accounts[0].initialBalance=1000;
 c.state.transactions=[tx({id:'mine',amount:4.2,date:'2026-09-14',note:'Boulangerie',category:'Alimentation',merchant:'Boulangerie test'}),
  tx({id:'k',amount:30,date:'2026-09-01',merchant:'Cafe Test',category:'Restaurant'})];
 // fictional BoursoBank-style export
 const csv='\uFEFFdateOp;dateVal;label;category;categoryParent;supplierFound;amount;comment;accountNum;accountLabel;accountbalance\n'+
  '2026-09-20;2026-09-20;"CARTE 19/09/26 CAFE TEST CB*0000";Restaurants;Loisirs;cafe test;-12,50;;00000000000;Compte test;987,30\n'+
  '2026-09-18;2026-09-18;"VIR SEPA RECU /FRM EMPLOYEUR FICTIF SALAIRE";Salaire;Revenus;;"2 100,00";;00000000000;Compte test;999,80\n'+
  '2026-09-15;2026-09-15;"CARTE 14/09/26 BOULANGERIE TEST CB*0000";Alimentation;Alimentation;;-4,20;;00000000000;Compte test;0\n'+
  '2026-09-20;2026-09-20;"CARTE 19/09/26 CAFE TEST CB*0000";Restaurants;Loisirs;cafe test;-12,50;;00000000000;Compte test;0\n'+
  '2026-08-01;2026-08-01;"PRLV SEPA ASSURANCE FICTIVE";Assurance;Assurance;;-20,00;;00000000000;Compte test;0\n';
 const imp=c.buildCsvImport(csv,'a');
 assert.equal(imp.error,undefined);assert.equal(imp.rows.length,5);
 const r=plain(imp.rows);
 const cafe=r.filter(x=>x.label==='Cafe Test');assert.equal(cafe.length,2,'two identical lines kept apart');assert.notEqual(cafe[0].id,cafe[1].id);
 assert.equal(cafe[0].category,'Restaurant','category remembered from the merchant');assert.equal(cafe[0].on,true);
 const sal=r.find(x=>x.type==='income');assert.equal(sal.amount,2100);assert.equal(sal.category,'Salaire');assert.equal(sal.label,'Employeur Fictif Salaire');assert.equal(c.cleanBankLabel('VIR SEPA RECU /FRM SOCIETE TEST /MOTIF PRIME /REF 123'),'Societe Test');
 assert.equal(r.find(x=>x.amount===4.2).dup,true,'already entered by hand, 1 day apart');assert.equal(r.find(x=>x.amount===4.2).on,false);
 assert.equal(r.find(x=>x.amount===20).old,true,'older than my entries: unchecked');assert.equal(r.find(x=>x.amount===20).category,'Assurance','bank category used when it exists');
 assert.deepEqual(plain(imp.bankBalance),{amount:987.3,date:'2026-09-20'});
 assert.equal(c.applyCsvImport(imp),3);assert.equal(c.state.transactions.length,5);
 const again=c.buildCsvImport(csv,'a');assert.equal(again.rows.filter(x=>x.already).length,3);assert.equal(c.applyCsvImport(again),0,'never twice');
 assert.doesNotThrow(()=>c.validatePayload(plain(c.dataPayload()),true));
 // another bank: debit / credit columns, dd/mm/yyyy, comma separator
 const other='Date,Libellé,Débit,Crédit\n21/09/2026,"PAIEMENT CB SUPERMARCHE FICTIF","35,10",\n22/09/2026,REMBOURSEMENT AMI,,"15,00"\n';
 const o=plain(c.buildCsvImport(other,'b').rows);
 assert.deepEqual(o.map(x=>[x.date,x.type,x.amount,x.label]),[['2026-09-22','income',15,'Remboursement Ami'],['2026-09-21','expense',35.1,'Supermarche Fictif']]);
 assert.match(c.buildCsvImport('pas un relevé\n1;2','a').error,/colonnes/);
 assert.equal(c.parseBankAmount('(12,00)'),-12);assert.equal(c.parseBankAmount('1.234,56'),1234.56);assert.equal(c.parseBankAmount('1,234.56'),1234.56);
});
test('shopping ticket becomes an expense; budgets in the Siri summary and the monthly report',()=>{
 const c=setup();let n=0;c.genId=()=> 'k'+(++n);
 c.state.transactions=[tx({id:'r',amount:230,category:'Restaurant',date:'2026-09-10'}),tx({id:'l',amount:90,category:'Loisirs',date:'2026-09-11'})];
 c.setBudget('Restaurant',200);c.setBudget('Loisirs',100);c.setBudget('Transport',50);
 const s=c.siriSummary('2026-09-22').phrase;
 assert.match(s,/Budget Restaurant dépassé de 30 euros\./);assert.match(s,/Budget Loisirs à 90 pour cent, il reste 10 euros\./);assert.doesNotMatch(s,/Transport/);
 const rep=plain(c.monthReport('2026-09'));assert.equal(rep.budgets.length,3);
 assert.match(c.monthReportHTML('2026-09',true),/Budgets : 2 tenus sur 3 · Restaurant dépassé de 30,00/);
 // ticket: createTransaction path used by the form
 assert.equal(c.createTransaction({type:'expense',amount:48.6,accountId:'a',category:'Alimentation',date:'2026-09-22',note:'Courses — Semaine'}),true);
 assert.equal(c.categorySpend('2026-09').Alimentation,48.6);
});
test('home « Aujourd’hui » card: today’s tasks, then debits of the next 7 days (recurring and loans)',()=>{
 const c=setup();
 c.state.accounts=[{id:'a',name:'Compte',type:'Compte courant',color:'#000',initialBalance:0,updatedAt:1}];
 c.state.recurring=[rule({id:'r1',day:25,note:'Assurance fictive',category:'Assurances',amount:30}),rule({id:'r2',day:5,note:'Loyer',amount:700}),rule({id:'r3',type:'income',day:23,category:'Salaire',note:'Prime fictive',amount:50})];
 c.state.loans=[{id:'l1',name:'Prêt test',principal:1000,schedule:[['2026-08-28',100,95,5,905],['2026-09-28',100,96,4,809],['2026-10-28',100,97,3,712]],updatedAt:1}];
 const d=plain(c.todayDebits('2026-09-22'));
 assert.deepEqual(d.map(x=>[x.kind,x.date,x.title]),[['recurring','2026-09-23','Prime fictive'],['recurring','2026-09-25','Assurance fictive'],['loan','2026-09-28','Prêt test']],'only the next 7 days, sorted');
 assert.equal(c.relDayLabel('2026-09-23','2026-09-22'),'demain');
 assert.equal(c.relDayLabel('2026-09-25','2026-09-22'),'vendredi');
 const html=c.todayCardHTML('2026-09-22');
 assert.match(html,/Prime fictive · demain/);assert.match(html,/\+/);assert.match(html,/Prêt test · lundi/);assert.match(html,/prochaine mensualité/);
 assert.doesNotMatch(html,/Loyer/,'beyond 7 days');
 assert.doesNotMatch(html,/tâche/,'no task row without tasks for today');
 c.state.recurring=[];c.state.loans=[];
 assert.match(c.todayCardHTML('2026-09-22'),/Rien à faire ni à payer/);
});
