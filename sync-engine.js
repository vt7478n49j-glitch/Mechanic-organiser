/* Three-way merging and conditional writes. No device-clock ordering is used to choose data. */
(function(root){
 'use strict';
 const FULL_CHECK_INTERVAL_MS=5*60*1000;
 const copy=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
 function stable(x){if(x===undefined)return 'undefined';if(x===null||typeof x!=='object')return JSON.stringify(x);if(Array.isArray(x))return '['+x.map(stable).join(',')+']';return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';}
 const equal=(a,b)=>stable(a)===stable(b);
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 const keyed=x=>Array.isArray(x)&&x.every(v=>object(v)&&typeof v.id==='string'&&v.id)&&new Set(x.map(v=>v.id)).size===x.length;
 function merge(base,local,remote,resolutions={}){
   const conflicts=[];
   function visit(b,l,r,path){
     if(equal(l,r))return copy(l);
     if(equal(l,b))return copy(r);
     if(equal(r,b))return copy(l);
     if(object(l)&&object(r)&&(object(b)||b===undefined)){
       const out={};for(const key of new Set([...Object.keys(b||{}),...Object.keys(r),...Object.keys(l)])){const value=visit(b?.[key],l[key],r[key],path.concat(key));if(value!==undefined)out[key]=value;}return out;
     }
     if(keyed(l)&&keyed(r)&&(keyed(b)||b===undefined)){
       const bm=new Map((b||[]).map(x=>[x.id,x])),lm=new Map(l.map(x=>[x.id,x])),rm=new Map(r.map(x=>[x.id,x]));
       const ids=new Set([...r.map(x=>x.id),...l.map(x=>x.id),...(b||[]).map(x=>x.id)]);const out=[];
       for(const id of ids){const value=visit(bm.get(id),lm.get(id),rm.get(id),path.concat(id));if(value!==undefined)out.push(value);}return out;
     }
     const key=JSON.stringify(path),choice=resolutions[key];if(choice==='device')return copy(l);if(choice==='cloud')return copy(r);
     conflicts.push({key,path,base:copy(b),device:copy(l),cloud:copy(r),deviceDeleted:l===undefined,cloudDeleted:r===undefined});return copy(l);
   }
   return {data:visit(base,local,remote,[]),conflicts};
 }
 function useful(d){return ['jobs','customers','parts','invoices','quotes','inspections','suppliers'].some(k=>d[k]?.length)||!!(d.settings&&(d.settings.companyName||d.settings.companyLogo||d.settings.companyPhone||d.settings.companyEmail));}
 class Engine{
   constructor(adapter){this.a=adapter;this.running=null;this.timer=null;this.retry=0;this.account='';this.base=null;this.conflicts=[];this.resolutionContext=null;this.lastVerified='';this.wantsRun=false;this.status='Saved on device';this.blocked=false;this.reviewing=false;this.lastDiagnostic=null;this.contention=0;this.lastFullVerifiedAt=null;this.forceFull=false;}
   state(status,detail=''){this.status=status;this.a.status(status,detail);}
   schedule(delay=700){clearTimeout(this.timer);this.timer=setTimeout(()=>{this.timer=null;this.run();},delay);}
   changed(){this.retry=0;if(!this.blocked)this.state(this.a.saving?.()?'Saving on device…':this.a.online()?'Saved on device':'Offline — saved on device');this.schedule();}
   async accountReady(){const uid=await this.a.account();if(uid!==this.account){const loaded=uid?await this.a.loadBase(uid):null;this.account=uid||'';this.base=loaded;this.conflicts=[];this.resolutionContext=null;this.lastVerified='';this.lastFullVerifiedAt=null;}return this.account;}
   failure(e){
     if(e.name==='QuotaExceededError'||e.name==='SecurityError'||/quota|storage.{0,30}(full|unavailable|space)/i.test(e.message||'')){
       this.blocked=true;clearTimeout(this.timer);this.lastDiagnostic={...(this.lastDiagnostic||{}),code:'device-storage',errorName:e.name};this.state('Device storage full — sync paused',e.message);return false;
     }
     if(e.name==='SyncStalledError'){this.blocked=true;clearTimeout(this.timer);this.state('Sync paused — needs attention',e.message);return false;}
     this.state('Sync failed — retrying',e.message||String(e));this.retry=Math.min(this.retry+1,6);this.schedule(Math.min(60000,1000*2**this.retry));return false;
   }
   run(){if(this.blocked)return Promise.resolve(false);if(this.running){this.wantsRun=true;return this.running;}this.running=this.cycle().catch(e=>this.failure(e)).finally(()=>{this.running=null;if(this.wantsRun){this.wantsRun=false;if(!this.blocked)this.schedule(400);}});return this.running;}
   retryNow(){this.forceFull=true;this.blocked=false;this.contention=0;this.lastDiagnostic=null;return Promise.resolve(this.a.retry?.()).then(()=>this.run()).catch(e=>this.failure(e));}
   async cycle(){
     if(this.a.ready)await this.a.ready();
     if(!this.a.online()){this.state('Offline — saved on device');return false;}
     if(!await this.accountReady()){this.state('Saved on device — not signed in');return false;}
     if(this.reviewing&&this.conflicts.length){this.state('Review changes','Your choices are open. Both copies are kept until you apply them.');return false;}
     const uid=this.account;
     const forceFull=this.forceFull;
     this.forceFull=false;
     const elapsed=this.lastFullVerifiedAt===null?Infinity:Date.now()-this.lastFullVerifiedAt;
     const baseAtCheck=this.base;
     // Only an unchanged device with a recent, fully verified ancestor can skip the payload.
     // Periodic full reads also catch changes from older writers that reused a revision.
     if(!forceFull&&elapsed>=0&&elapsed<FULL_CHECK_INTERVAL_MS&&baseAtCheck?.revision&&
       !this.conflicts.length&&!this.resolutionContext&&!this.a.saving?.()&&
       this.a.readRevision&&equal(this.a.get(),baseAtCheck.data)){
       this.state('Syncing…');
       let revision=null;
       try{revision=await this.a.readRevision();}catch(e){/* Fall through to the normal read and retry path. */}
       if(!await this.stillAccount(uid))return false;
       if(revision===baseAtCheck.revision&&this.base===baseAtCheck&&!this.forceFull&&
         !this.a.saving?.()&&!this.conflicts.length&&!this.resolutionContext&&equal(this.a.get(),baseAtCheck.data)){
         this.verified();return true;
       }
     }
     for(let attempt=0;attempt<5;attempt++){
       this.state('Syncing…');const row=await this.a.read();if(!await this.stillAccount(uid))return false;
       const local=copy(this.a.get()),remote=row?.data;
       let base=this.base?.data;
       // A device without an ancestor must not guess that missing records were deleted.
       if(!base){
         base=!useful(local)&&remote?copy(local):undefined;
         if(!base&&remote){
           const defaults={hourlyRate:45,companyName:'',companyLogo:'',companyPhone:'',companyEmail:'',paymentTermsDays:14};
           const settings={};for(const key of new Set([...Object.keys(local.settings||{}),...Object.keys(remote.settings||{})])){
             const l=local.settings?.[key],r=remote.settings?.[key];if(l===undefined||l===''||equal(l,defaults[key]))settings[key]=l;else if(r===undefined||r===''||equal(r,defaults[key]))settings[key]=r;
           }
           base={settings};
         }
       }
       const joined=remote?merge(base,local,remote):{data:local,conflicts:[]};
       if(joined.conflicts.length){this.conflicts=joined.conflicts;this.resolutionContext={base:copy(base),local,remote:copy(remote),revision:row.updated_at};this.state('Review changes',joined.conflicts.length+' overlapping change(s). Both copies are kept.');this.a.conflicts?.(this.conflicts);return false;}
       this.conflicts=[];this.resolutionContext=null;
       if(this.a.editing()&&!equal(local,joined.data)){this.state('Saved on device — finish editing to sync');this.schedule(3000);return false;}
       if(remote&&equal(joined.data,remote)){
         // No write needed. Only install this exact merge if the local copy has not changed meanwhile.
         if(!equal(local,this.a.get()))continue;
         if(!equal(local,joined.data))await this.a.install(joined.data);
         await this.remember(uid,joined.data,row.updated_at);this.verified(true);return true;
       }
       const answer=await this.a.write(joined.data,row?.updated_at||null,{exists:!!row});if(!await this.stillAccount(uid))return false;
       if(!answer.ok){
         const after=await this.a.read();if(!await this.stillAccount(uid))return false;
         this.lastDiagnostic={code:'conditional-write-rejected',httpStatus:answer.httpStatus,returnedRows:answer.returnedRows,expectedRevision:row?.updated_at||null,observedRevision:after?.updated_at||null};
         if((after?.updated_at||null)===(row?.updated_at||null)&&!equal(after?.data,joined.data)){
           const e=new Error('The cloud did not accept a checked save, but its revision did not change. No copy has been overwritten. Open Sync details for the response information.');e.name='SyncStalledError';throw e;
         }
         continue;
       }
       const verified=await this.a.read();if(!await this.stillAccount(uid))return false;
       if(!verified)throw Error('Cloud copy could not be read back.');
       // Account for edits made locally while the network write was in flight.
       const latest=copy(this.a.get());
       if(!equal(local,latest)){
         const after=merge(local,latest,joined.data);
         if(after.conflicts.length){await this.remember(uid,local,answer.revision);this.schedule(0);return false;}
         if(!equal(latest,after.data)){
           if(this.a.editing()){await this.remember(uid,local,answer.revision);this.state('Saved on device — finish editing to sync');this.schedule(3000);return false;}
           await this.a.install(after.data);
         }
         await this.remember(uid,joined.data,answer.revision);continue;
       }
       if(!equal(local,joined.data))await this.a.install(joined.data);
       await this.remember(uid,joined.data,answer.revision);
       if(!equal(verified.data,joined.data))continue; // Preserve a later write; never force our snapshot back over it.
       this.verified(true);return true;
     }
     this.contention++;
     if(this.contention>=3){this.lastDiagnostic={...(this.lastDiagnostic||{}),code:'repeated-cloud-changes'};const e=new Error('The cloud copy kept changing during verification. Both copies are kept. Close the app on the other device, then tap Retry sync once.');e.name='SyncStalledError';throw e;}
     this.state('Waiting to sync','The cloud changed while saving. Retrying with a longer interval.');this.schedule(Math.min(60000,10000*2**(this.contention-1)));return false;
   }
   async stillAccount(uid){return await this.a.account()===uid;}
   async remember(uid,data,revision){const value={data:copy(data),revision};await this.a.saveBase(uid,value);this.base=value;}
   verified(full=false){if(full)this.lastFullVerifiedAt=Date.now();this.retry=0;this.contention=0;this.lastDiagnostic=null;this.lastVerified=new Date().toISOString();this.state('Synced',this.lastVerified);}
   async resolve(choices,options={}){
     if(!this.resolutionContext)return this.run();
     const c=this.resolutionContext,latest=copy(this.a.get());
     if(!equal(latest,c.local)){this.state('Review changes','The device changed during review. Refreshing the comparison.');return this.run();}
     if(this.a.retry){try{await this.a.retry();}catch(e){this.failure(e);throw e;}}
     const fresh=await this.a.read();
     if(!equal(fresh?.data,c.remote)||!equal(this.a.get(),latest))throw new Error('One copy changed while these choices were open. Close this review, tap Sync now, and reopen it to compare the current values. No choices have been applied.');
     const joined=merge(c.base,latest,c.remote,choices);if(joined.conflicts.length)throw Error('Choose a version for every conflicting field.');
     // Save the selected result as a local edit against the reviewed cloud ancestor.
     try{await this.a.install(joined.data);await this.remember(this.account,c.remote,c.revision);}catch(e){this.failure(e);throw e;}
     this.conflicts=[];this.resolutionContext=null;this.blocked=false;this.reviewing=false;this.changed();return options.sync===false?true:this.run();
   }
   stop(){clearTimeout(this.timer);}
 }
 root.MMSyncCore={merge,equal,stable,Engine};
})(typeof window==='undefined'?globalThis:window);
