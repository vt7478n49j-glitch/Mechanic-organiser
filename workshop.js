/* App presentation and the single sync scheduler. No navigation records are rewritten. */
(()=>{
 'use strict';
 const APP_VERSION='45.1';
 // Configure native spelling tools as dynamic forms appear, without changing their values.
 function spellingField(el){
 if(!el||!['INPUT','TEXTAREA'].includes(el.tagName))return;
 const kind=String(el.type||'text').toLowerCase();
 const identity=[el.id,el.name,el.dataset?.field,el.dataset?.result,el.getAttribute('placeholder'),el.getAttribute('aria-label'),el.previousElementSibling?.tagName==='LABEL'?el.previousElementSibling.textContent:''].filter(Boolean).join(' ').replace(/([a-z])([A-Z])/g,'$1 $2');
 const codes=/\b(vin|registration|reg|reference|part.?number|sku|code|password|token|url|email|phone|mileage|measurement|date|engine|make|model|template|search)\b/i;
 const codeIds=/^(jr|jd|jbooked|creg|cv|cp|ce|ivn|ivd|ivpaydate|ivc|ive|qnum|qdate|qreg|qemail|jcmanual|cn|ca|ps|jmake|jmodel|jengine|vehicleReg|cmake|cmodel|cengine)$/i;
 const enabled=(el.tagName==='TEXTAREA'||kind==='text')&&!codes.test(identity)&&!codeIds.test(el.id||'')&&!el.classList.contains('date-safe');
 el.setAttribute('spellcheck',String(enabled));el.setAttribute('autocorrect',enabled?'on':'off');if(enabled)el.setAttribute('lang','en-GB');
 }
 function spellingTree(root){spellingField(root);root?.querySelectorAll?.('input,textarea').forEach(spellingField);}
 spellingTree(document);
 document.addEventListener('focusin',event=>spellingField(event.target),true);
 if(typeof MutationObserver!=='undefined')new MutationObserver(changes=>{for(const change of changes)for(const node of change.addedNodes)spellingTree(node);}).observe(document.body,{childList:true,subtree:true});
 const transport=window.mmCloudTransport;
 const top=document.querySelector('.topbar'),nav=document.getElementById('nav');
 document.body.classList.add('workshop');
 const brand=document.createElement('div');brand.id='workshopBrand';brand.innerHTML='<span aria-hidden="true">🔧</span><span>Mechanic Mate</span>';document.body.insertBefore(brand,top);
 const clock=document.createElement('div');clock.id='workshopClock';clock.innerHTML='<time id="workshopTime"></time><div id="workshopDate"></div>';top.appendChild(clock);
 const syncButton=document.createElement('button');syncButton.id='workshopSync';syncButton.type='button';syncButton.onclick=()=>window.mmSync.conflicts.length?window.mmReviewConflicts():window.mmSync.retryNow();top.appendChild(syncButton);
 let syncState='Saved on device',syncDetail='',lastDay=MMDate.today();
 function tick(){const d=new Date();document.getElementById('workshopTime').textContent=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(d);document.getElementById('workshopDate').textContent=MMDate.format(MMDate.today())+' · '+new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'long'}).format(d);if(lastDay!==MMDate.today()){lastDay=MMDate.today();if(!editing())render();}}
 tick();setInterval(tick,1000);
 function editing(){const modal=document.getElementById('modal');return !!(modal?.innerHTML.trim()||window.MMInspections?.busy||document.activeElement?.matches('input,select,textarea,[contenteditable=true]'));}
 function journal(){let promise;return ()=>promise||(promise=new Promise((resolve,reject)=>{const request=indexedDB.open('mechanic-mate-sync-v2',1);request.onupgradeneeded=()=>request.result.createObjectStore('ancestors');request.onerror=()=>reject(Error('Device sync storage is unavailable. Enable browser storage before syncing.'));request.onsuccess=()=>resolve(request.result);request.onblocked=()=>reject(Error('Close older Mechanic Mate tabs to open sync storage.'));}));}
 const openJournal=journal();
 async function readBase(uid){const store=await openJournal();return new Promise((resolve,reject)=>{const tx=store.transaction('ancestors','readonly'),r=tx.objectStore('ancestors').get(uid);r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error);});}
 async function saveBase(uid,value){const store=await openJournal();return new Promise((resolve,reject)=>{const tx=store.transaction('ancestors','readwrite');tx.objectStore('ancestors').put(value,uid);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(Error('Could not save sync checkpoint: '+tx.error));tx.onabort=()=>reject(Error('Sync checkpoint could not be saved.'));});}
 function refreshSyncUI(){const engine=window.mmSync;syncButton.textContent=syncState==='Synced'?'✓ Synced · '+new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(engine.lastVerified)):syncState;syncButton.dataset.state=/failed|Review|paused|full/.test(syncState)?'attention':syncState==='Synced'?'synced':'pending';syncButton.title=syncDetail||'Check and sync both copies';const panel=document.getElementById('workshopSyncStatus');if(panel){panel.textContent=syncState+(syncState==='Synced'?' · '+MMDate.stamp(engine.lastVerified):syncDetail?' — '+syncDetail:'');}const badge=document.getElementById('cloudBadge');if(badge)badge.hidden=true;}
 window.mmUpdateSyncUI=refreshSyncUI;
 const engine=new MMSyncCore.Engine({
   online:()=>navigator.onLine,account:()=>transport.account(),ready:()=>MMSafeStorage.flush(),retry:()=>MMSafeStorage.retry(),saving:()=>MMSafeStorage.pending,loadBase:readBase,saveBase:async(uid,value)=>{await saveBase(uid,value);transport.acknowledged(value.revision);},
   readRevision:()=>transport.readRevision(),read:()=>transport.read(),write:(data,revision,meta)=>transport.write(data,revision,meta),get:()=>transport.get(),editing,
   install:async data=>{await transport.install(data);if(!editing())render();},
   status:(status,detail)=>{syncState=status;syncDetail=status==='Synced'?MMDate.stamp(detail):detail;transport.status(status,syncDetail);refreshSyncUI();},
   conflicts:()=>refreshSyncUI()
 });
 window.mmSync=engine;
 function summary(value,deleted,path=[]){if(deleted)return 'Deleted';if(path[0]==='invoices'&&path.at(-1)==='paid'&&typeof value==='boolean')return value?'Paid':'Unpaid';if(value===undefined)return 'Not set';if(value===null||value==='')return 'Empty';if(typeof value==='object'){if(value.name||value.title||value.number)return String(value.name||value.title||value.number);if(Array.isArray(value))return value.length+' items';return 'Record details changed';}const text=String(value);return text.startsWith('data:')?'Attachment changed':text.length>200?text.slice(0,200)+'…':text;}
 function conflictLabel(c){const names={jobs:'Job',customers:'Customer',parts:'Part',suppliers:'Supplier',invoices:'Invoice',quotes:'Quote',inspections:'Inspection',settings:'Business settings'};const collection=c.path[0],record=Array.isArray(db[collection])?db[collection].find(x=>x.id===c.path[1]):null;return [names[collection]||collection,record?.title||record?.name||record?.number||record?.reg,c.path.slice(Array.isArray(db[collection])?2:1).join(' / ')].filter(Boolean).join(' · ');}
 window.mmReviewConflicts=function(){const conflicts=engine.conflicts;if(!conflicts.length){alert('No overlapping changes are waiting for review. Sync checks run automatically.');return;}engine.reviewing=true;openModal('Choose overlapping changes','<p>Choose the correct value for each field. Cloud is not automatically newer or more accurate. For invoices, Paid means payment has been received.</p>'+conflicts.map((c,index)=>'<div class="sync-conflict"><b>'+esc(conflictLabel(c))+'</b><label><input type="radio" name="conflict-'+index+'" value="device"> This device: '+esc(summary(c.device,c.deviceDeleted,c.path))+'</label><label><input type="radio" name="conflict-'+index+'" value="cloud"> Cloud: '+esc(summary(c.cloud,c.cloudDeleted,c.path))+'</label></div>').join('')+'<button class="primary" id="applySyncChoices">Apply choices and sync</button>');document.getElementById('applySyncChoices').onclick=async()=>{const choices={};for(let n=0;n<conflicts.length;n++){const choice=document.querySelector('input[name="conflict-'+n+'"]:checked');if(!choice){alert('Choose a version for every field.');return;}choices[conflicts[n].key]=choice.value;}const button=document.getElementById('applySyncChoices');button.disabled=true;try{const saved=await engine.resolve(choices,{sync:false});if(saved){closeM();await engine.retryNow();}}catch(e){alert(e.message);}finally{if(button.isConnected)button.disabled=false;}};};
 window.mmShowSyncDetails=function(){const info={version:APP_VERSION,status:engine.status,paused:engine.blocked,lastVerified:engine.lastVerified||null,overlappingFields:engine.conflicts.length,storage:MMSafeStorage.info,pendingDiskWrite:MMSafeStorage.pending,lastCheck:engine.lastDiagnostic};openModal('Sync details','<p>This contains sync response information, not your saved records or login tokens.</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(JSON.stringify(info,null,2))+'</pre>');};
 // Date inputs present the requested format but existing save routines receive validated ISO dates.
 const dateIds=['jd','jbooked','ivd','ivpaydate','qdate'];
 const oldOpen=openModal;window.openModal=function(...args){oldOpen(...args);for(const id of dateIds){const input=document.getElementById(id);if(input){input.value=MMDate.format(input.value);input.placeholder='DD-MM-YYYY';input.inputMode='numeric';}}};
 function saveDates(fn,ids){return function(...args){const inputs=ids.map(id=>document.getElementById(id)).filter(Boolean),values=[];for(const input of inputs){const parsed=MMDate.iso(input.value);if(parsed===null||(!parsed&&!['jbooked','ivpaydate'].includes(input.id))){alert('Enter a valid '+(input.id==='ivpaydate'?'payment date':'date')+' as DD-MM-YYYY.');input.focus();return;}values.push(parsed);}inputs.forEach((input,n)=>input.value=values[n]);const restore=()=>inputs.forEach(input=>{if(input.isConnected)input.value=MMDate.format(input.value);});try{const result=fn(...args);if(result&&typeof result.then==='function')return result.finally(restore);restore();return result;}catch(e){restore();throw e;}};}
 window.saveJob=saveDates(window.saveJob,['jd','jbooked']);window.saveInvoice=saveDates(window.saveInvoice,['ivd','ivpaydate']);window.saveQuote=saveDates(window.saveQuote,['qdate']);
 const icons={Dashboard:'▦',Jobs:'⚒',Quotes:'▤',Customers:'♙',Vehicles:'▱',Parts:'▣',Suppliers:'◇',Invoices:'▧',Inspections:'✓',Settings:'⚙'};
 function decorate(){for(const button of nav.querySelectorAll('button')){const label=button.dataset.label||button.textContent.trim();if(icons[label]){button.dataset.label=label;button.innerHTML='<span aria-hidden="true" class="nav-symbol">'+icons[label]+'</span><span>'+esc(label)+'</span>';button.setAttribute('aria-current',button.classList.contains('on')?'page':'false');}}if(page==='Settings'&&!transport.recovery()){const card=document.querySelector('.cloud-card');if(card&&!document.getElementById('runningAppVersion')){const version=document.createElement('p');version.id='runningAppVersion';version.textContent='Running on this device: Mechanic Mate v'+APP_VERSION;card.insertBefore(version,card.children[1]||null);}if(card&&!document.getElementById('workshopSyncStatus')){const p=document.createElement('p');p.id='workshopSyncStatus';p.setAttribute('role','status');card.insertBefore(p,card.children[1]||null);}}refreshSyncUI();}
 const oldRender=window.render;window.render=function(){oldRender();decorate();};
 const oldClose=window.closeM;window.closeM=function(){engine.reviewing=false;oldClose();engine.schedule(500);};
 window.addEventListener('focus',()=>engine.schedule(250));window.addEventListener('online',()=>engine.schedule(0));window.addEventListener('offline',()=>engine.state('Offline — saved on device'));
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')engine.schedule(200);});
 document.addEventListener('focusout',()=>{if(!engine.conflicts.length)engine.schedule(700);});
 window.addEventListener('mm:storage-status',event=>{window.MMInspections?.refreshSaveStatus?.();if(event.detail.state==='error'){engine.failure(MMSafeStorage.lastError||Error('Saved data could not be written'));}else if(event.detail.state==='saved'&&engine.status==='Saving on device…'){engine.changed();}});
 setInterval(()=>{if(document.visibilityState==='visible')engine.schedule(0);},15000);
 render();engine.schedule(0);
})();


// V45 presentation preferences belong to this device only.
;(()=>{
'use strict';
const root=document.documentElement,main=document.getElementById('app'),menu=document.getElementById('nav');
const key='mm-interface-v45';
let mode='dark', query='', lastPage='', more=false;
try{mode=localStorage.getItem(key)||mode}catch{}
const paths={
Dashboard:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
Jobs:'M3 7h18v14H3z M8 7V4h8v3 M3 12h18 M10 12v3h4v-3',
Quotes:'M5 3h14v18H5z M9 8h6 M9 12h4 M9 16h3',
Customers:'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21v-2a8 5 0 0 1 16 0v2',
Vehicles:'M3 16v-5l3-6h12l3 6v6H3z M3 11h18 M6 14h2 M16 14h2 M5 17v3 M19 17v3',
Parts:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M8 5l9 5',
Suppliers:'M2 6h12v11H8 M4 17H2 M14 10h5l3 4v3h-2 M14 17h2 M8 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M20 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
Invoices:'M5 3h14v18l-4-2-3 2-3-2-4 2z M15 8c-3-3-6-1-5 3v2l-1 2h6 M8 11h5',
Inspections:'M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 14l3 3 5-6',
Settings:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
More:'M4 12h1m6 0h1m6 0h1',Calendar:'M3 5h18v16H3z M7 3v4m10-4v4 M3 10h18 M8 15h2m4 0h2'};
function icon(n){return '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[n]+'"/></svg>'}
function button(label,action,cls=''){
 const b=document.createElement('button');b.type='button';b.textContent=label;b.className=cls;b.onclick=action;return b;
}
function prefs(){
 const box=document.createElement('section');box.id='mmLooks';box.className='card';
 box.innerHTML='<b>Appearance</b><p class="muted">Choose a layout for this device. Your workshop stays the same.</p><div class="actions"></div>';
 for(const [id,label] of [['classic','Classic · V44'],['dark','Modern dark'],['light','Modern light']]){
 const b=button(label,()=>{mode=id;try{localStorage.setItem(key,id)}catch{alert('This choice will last until you reload.')}render()},mode===id?'primary':'');
 b.setAttribute('aria-pressed',String(id===mode));box.lastChild.append(b)}
 main.prepend(box)
}
function jump(status){window.jobStatusFilter=status;query='';go('Jobs');window.scrollTo(0,0)}
function dashboard(){
 const finance=document.getElementById('financeInterval')?.closest('.card');
 if(!finance)return;
 finance.classList.add('mmFinance');
 const title=document.createElement('div');title.className='mmHeading';
 title.innerHTML='<div><small></small><h1>Workshop overview</h1></div>';
 title.querySelector('small').textContent=db.settings.companyName||'Mechanic Mate';
 title.append(button('Appearance',()=>{go('Settings');window.scrollTo(0,0)},'mmLooksLink'));
 main.prepend(title);
 const actions=main.querySelector(':scope > .actions');
 if(actions){actions.classList.add('mmQuick');actions.append(button('Calendar',()=>jump('Booked')));title.after(actions)}
 const counts=main.querySelector(':scope > .grid');
 if(counts){
 counts.classList.add('mmCounts');
 const entries=[['Jobs',()=>jump('All')],['Customers',()=>go('Customers')],['Invoices',()=>jump('Ready to Invoice')],['Calendar',()=>jump('Booked')]];
 [...counts.children].forEach((item,i)=>{if(!entries[i])return;const [name,fn]=entries[i],b=button('',fn,'card stat');b.innerHTML=icon(name)+'<span>'+item.innerHTML+'</span>';item.replaceWith(b)})
 }
 const open=db.invoices.filter(x=>!x.paid);
 const today=db.jobs.filter(j=>j.status==='Booked'&&j.bookedFor===MMDate.today());
 const strip=document.createElement('div');strip.className='mmStrip';
 const metric=(label,value,fn)=>{const b=button('',fn);b.innerHTML='<span></span><strong></strong>';b.firstChild.textContent=label;b.lastChild.textContent=value;strip.append(b)};
 metric('Booked today',today.length+' ›',()=>jump('Booked'));
 metric('Unpaid · all dates',money(open.reduce((a,i)=>a+(Number(i.total)||0),0))+' ›',()=>go('Invoices'));
 finance.after(strip);
 if(today.length){
 const agenda=document.createElement('section');agenda.className='card mmToday';agenda.innerHTML='<h2>Today’s bookings</h2>';
 for(const j of today)agenda.append(button([j.reg,j.title,j.customer].filter(Boolean).join(' · ')||'Open job',()=>jobForm(j.id)));
 strip.after(agenda)}
}
function searchJobs(){
 const bar=main.querySelector('.job-filter-bar');if(!bar)return;
 const input=document.createElement('input');input.type='search';input.placeholder='Search job, registration or customer';input.setAttribute('aria-label',input.placeholder);input.value=query;input.id='mmFind';
 const result=document.createElement('div');result.className='muted';result.setAttribute('role','status');bar.before(input);bar.after(result);
 const norm=v=>v.toLowerCase().replace(/\s/g,'');
 const cards=[...main.querySelectorAll('.job-status-card')];
 function filter(){query=input.value;let n=0;
 for(const c of cards){const t=[c.querySelector('.row b'),c.querySelector('.muted')].map(x=>x?.textContent||'').join(' ');
 c.hidden=!norm(t).includes(norm(query));if(!c.hidden)n++}
 result.textContent=query?n+' matching '+(n===1?'job':'jobs')+' in this filter':''}
 input.oninput=filter;filter()
}

function vehicleDirectory(){
 const input=main.querySelector('#vehicleReg');
 if(!input)return;
 const form=input.form,selected=registrationKey(input.value),cars=new Map();
 const jobsById=new Map(db.jobs.map(j=>[j.id,j]));
 function record(v,name,type,item){
  const id=registrationKey(v?.reg);
  if(!id)return;
  if(!cars.has(id))cars.set(id,{reg:String(v.reg).trim().toUpperCase(),names:new Set(),model:'',jobs:0,invoices:0,extra:[]});
  const car=cars.get(id);
  if(name)car.names.add(String(name).trim());
  if(!car.model)car.model=[v.make,v.model].filter(Boolean).join(' ')||(typeof v.vehicle==='string'?v.vehicle:'');
  if(type==='jobs'||type==='invoices')car[type]++;
  if(item)car.extra.push({type,item});
 }
 for(const c of db.customers)record(c,c.name);
 for(const j of db.jobs)record(j,j.customer,'jobs');
 for(const i of db.invoices)record(i.vehicle?.reg?i.vehicle:i.deletedJobSnapshot?.reg?i.deletedJobSnapshot:jobsById.get(i.jobId),i.customer,'invoices');
 for(const q of db.quotes)record(q,q.customer,'Quote',q);
 for(const x of db.inspections||[])record(x,db.customers.find(c=>c.id===x.customerId)?.name,'Inspection',x);
 const list=[...cars.values()].sort((a,b)=>registrationKey(a.reg).localeCompare(registrationKey(b.reg),'en-GB',{numeric:true}));
 const title=main.querySelector('h2'),directory=document.createElement('section');
 const all=()=>{showVehicleHistory('');window.scrollTo(0,0)};
 const open=car=>{showVehicleHistory(car.reg);window.scrollTo(0,0)};
 const detail=selected&&cars.get(selected);
 const extra=document.createElement('section');
 const history=[...main.children].filter(n=>n!==form&&n!==title);
 if(selected){
  const back=button('‹ All vehicles',all,'mmBackCars');
  form.before(back);history.push(back);
  if(detail){
   const summary=document.createElement('p');summary.className='muted';
   summary.textContent=[detail.model,...detail.names].filter(Boolean).join(' · ');
   form.after(summary);history.push(summary);
   const empty=main.querySelector('.empty');
   if(empty){empty.textContent='No jobs or invoices recorded yet.';summary.before(Object.assign(document.createElement('h2'),{textContent:detail.reg}));history.push(summary.previousElementSibling)}
   for(const {type,item} of detail.extra){
    const row=document.createElement('div');row.className='card row wrap';
    const label=document.createElement('b');label.textContent=[type,item.number,item.title,MMDate.format(item.date||'')].filter(Boolean).join(' · ');row.append(label);
    if(type==='Quote'){const b=button('Open quote',()=>viewQuote(item.id,b));row.append(b)}
    else row.append(button('View inspections',()=>go('Inspections')));
    extra.append(row)
   }
   main.append(extra);history.push(extra)
  }
 }else for(const n of history)n.remove();
 form.querySelector('datalist')?.remove();input.removeAttribute('list');input.type='search';input.required=false;
 input.placeholder='Registration, make, model or customer';
 form.querySelector('label').textContent='Search vehicles';
 form.querySelector('button').remove();
 form.after(directory);directory.className='mmCars';
 const plural=(n,word)=>n+' '+word+(n===1?'':'s');
 const rows=list.map(car=>{
  const row=button('',()=>open(car),'mmCar');
  const plate=document.createElement('b');plate.textContent=car.reg;
  const info=document.createElement('span'),name=document.createElement('strong'),meta=document.createElement('small');
  name.textContent=car.model||[...car.names][0]||'Vehicle';
  meta.textContent=[...(car.model?car.names:[]),plural(car.jobs,'job'),plural(car.invoices,'invoice')].join(' · ');
  info.append(name,meta);row.append(plate,info,document.createTextNode('›'));
  return {car,row,match:registrationKey([car.reg,car.model,...car.names].join(' '))}
 });
 let found=[];
 function filter(){
  title.textContent='Vehicles';
  for(const n of history)n.style.display='none';
  const term=registrationKey(input.value);
  found=rows.filter(x=>x.match.includes(term));
  const count=document.createElement('p');count.className='muted';count.setAttribute('role','status');
  count.textContent=found.length?plural(found.length,'vehicle'):(term?'No matching vehicles.':'No saved vehicles yet.');
  directory.replaceChildren(count,...found.map(x=>x.row));
  if(term)directory.append(button('Show all vehicles',()=>{input.value='';filter()}))
 }
 input.oninput=filter;
 form.onsubmit=e=>{e.preventDefault();const term=registrationKey(input.value);if(!term)return filter();const exact=cars.get(term);if(exact)open(exact);else if(found.length===1)open(found[0].car);else filter()};
 if(!selected)filter();
}

function enhance(){
 if(lastPage!==page){query='';more=false}lastPage=page;
 const classic=mode==='classic';root.classList.toggle('mm45',!classic);root.classList.toggle('mmLight',mode==='light');
 menu.querySelector('#mmMore')?.remove();
 if(page==='Settings'&&!main.querySelector('#mmLooks'))prefs();
 if(classic){menu.classList.remove('mmExpanded');return;}
 for(const b of menu.querySelectorAll('button')){const sym=b.querySelector('.nav-symbol');if(sym&&paths[b.dataset.label])sym.innerHTML=icon(b.dataset.label)}
 const extra=button('',()=>{more=!more;update()},'');extra.id='mmMore';
 function update(){menu.classList.toggle('mmExpanded',more);extra.setAttribute('aria-expanded',String(more));extra.innerHTML=icon('More')+'<span>'+(more?'Less':'More')+'</span>'}
 update();menu.append(extra);
 if(page==='Dashboard')dashboard();
 if(page==='Jobs')searchJobs();
 const carsButton=menu.querySelector('[data-label="Vehicles"]');
 if(carsButton)carsButton.onclick=()=>showVehicleHistory('');
 if(page==='Vehicles')vehicleDirectory();
}
const renderBase=window.render;
window.render=function(...args){renderBase.apply(this,args);enhance()};
menu.addEventListener('click',e=>{if(mode!=='classic'&&e.target.closest('button[data-label]')){more=false;menu.classList.remove('mmExpanded');const b=menu.querySelector('#mmMore');if(b){b.setAttribute('aria-expanded','false');b.lastChild.textContent='More'}window.scrollTo(0,0)}},true);
enhance();


 // Give the current job form access to the workshop's existing booking calendar.
 const showModal=window.openModal;
 const months=Array.from({length:12},(_,m)=>new Date(2024,m,1).toLocaleDateString('en-GB',{month:'long'}));
 function attachBookingCalendar(){
  const field=document.getElementById('jbooked');
  if(!field||field.closest('.booking-date-wrap'))return;
  const wrap=document.createElement('div'),hint=document.createElement('div');
  wrap.className='booking-date-wrap mmBook';
  field.before(wrap);wrap.append(field);wrap.after(hint);
  const label=wrap.parentElement.querySelector('label');if(label)label.htmlFor=field.id;
  hint.id='mmBookingHint';hint.className='muted';hint.setAttribute('aria-live','polite');
  field.setAttribute('aria-describedby',hint.id);
  function describe(){
   const date=MMDate.iso(field.value);
   hint.textContent=date?new Date(date+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',weekday:'long',day:'numeric',month:'long',year:'numeric'}):'';
  }
  describe();field.addEventListener('input',describe);field.addEventListener('change',describe);
  const trigger=button('',()=>window.openBookingDatePickerV36(),'primary');
  trigger.id='mmBookButton';trigger.innerHTML=icon('Calendar');trigger.title='Choose booking date';
  trigger.setAttribute('aria-label',trigger.title);trigger.setAttribute('aria-haspopup','dialog');
  wrap.append(trigger);
 }
 window.openModal=function(...args){const result=showModal.apply(this,args);attachBookingCalendar();return result};
 function refineCalendar(){
  const overlay=document.getElementById('bookingPickerOverlay');
  if(!overlay)return;
  const bar=overlay.querySelector('.schedule-toolbar'),heading=bar.querySelector('.month-title');
  const [name,year]=heading.textContent.trim().split(/\s+/),current=months.indexOf(name);
  if(current<0)return;
  const close=overlay.querySelector('.row button');close.textContent='Close';
  const select=document.createElement('select');select.setAttribute('aria-label','Booking month');
  months.forEach((month,i)=>select.add(new Option(month,String(i),false,i===current)));
  select.onchange=()=>window.shiftBookingDatePickerV36(Number(select.value)-current);
  const arrows=bar.querySelectorAll('button');
  arrows[0].textContent='‹';arrows[1].textContent='›';
  arrows[0].setAttribute('aria-label','Previous month');arrows[1].setAttribute('aria-label','Next month');
  const years=document.createElement('select');years.setAttribute('aria-label','Booking year');
  for(let y=Number(year)-5;y<=Number(year)+10;y++)years.add(new Option(String(y),String(y),false,y===Number(year)));
  years.onchange=()=>window.shiftBookingDatePickerV36(12*(Number(years.value)-Number(year)));
  heading.replaceWith(select,years);
  for(const cell of overlay.querySelectorAll('.booking-picker-day')){
   const raw=cell.getAttribute('onclick').match(/\d{4}-\d{2}-\d{2}/)?.[0];
   if(!raw)continue;
   const desc=new Date(raw+'T12:00:00Z').toLocaleDateString('en-GB',{timeZone:'UTC',dateStyle:'full'});
   cell.setAttribute('aria-label',[desc,...Array.from(cell.querySelectorAll('.booking-picker-job'),j=>j.textContent)].join(', '));
   cell.setAttribute('aria-pressed',String(cell.classList.contains('selected')));
  }
  overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Choose booking date');
  overlay.onkeydown=e=>{
   if(e.key==='Escape'){e.preventDefault();window.closeBookingDatePickerV36()}
   if(e.key==='Tab'){
    const items=overlay.querySelectorAll('button,select'),first=items[0],last=items[items.length-1];
    if(e.shiftKey&&e.target===first){e.preventDefault();last.focus()}
    if(!e.shiftKey&&e.target===last){e.preventDefault();first.focus()}
   }
  };
  select.focus({preventScroll:true});
 }
 for(const fn of ['openBookingDatePickerV36','shiftBookingDatePickerV36','bookingPickerTodayV36']){
  const base=window[fn];window[fn]=function(...args){base.apply(this,args);refineCalendar()};
 }
 const hideCalendar=window.closeBookingDatePickerV36;
 window.closeBookingDatePickerV36=function(){
  hideCalendar();
  document.getElementById('jbooked')?.dispatchEvent(new Event('change',{bubbles:true}));
  document.getElementById('mmBookButton')?.focus({preventScroll:true});
 };

})();


;(()=>{
 const kinds=new Map([['Repair / Service','repair'],['Diagnostics','diagnostic'],['Pre-purchase inspection','inspection'],['Health check','health'],['Other','other']]);
 window.mmCalendarTag=j=>{
  const name=j.jobType||'Repair / Service',text=esc(name+' · '+(j.title||'Job'));
  return 'data-kind="'+(kinds.get(name)||'other')+'" title="'+text+'" aria-label="'+text+'"';
 };
 window.mmCalendarKey=()=>'<div class="mmKey" aria-label="Job colours">'+Array.from(kinds,([label,key])=>'<span data-kind="'+key+'">'+label+'</span>').join('')+'</div>';
})();