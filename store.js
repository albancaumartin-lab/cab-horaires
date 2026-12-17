import {validate,maxPunches} from './core.js';
import {validateAbsence,absenceDays,hasOverlap,dayContext} from './calendar.js';
import {validateGrant,validateExceptional} from './rights.js';
import {validatePlace} from './places.js';
const STORES=['days','audit','absences','meta','grants','exceptional','imports'];
export async function openStore(name='cab-horaires-v1') {
  return new Promise((resolve,reject)=>{
    const r=indexedDB.open(name,3);
    r.onupgradeneeded=()=>{
      const db=r.result;
      if(!db.objectStoreNames.contains('days'))db.createObjectStore('days',{keyPath:'date'});
      if(!db.objectStoreNames.contains('audit'))db.createObjectStore('audit',{keyPath:'id',autoIncrement:true});
      if(!db.objectStoreNames.contains('absences'))db.createObjectStore('absences',{keyPath:'id'});
      if(!db.objectStoreNames.contains('meta'))db.createObjectStore('meta',{keyPath:'key'});
      if(!db.objectStoreNames.contains('grants'))db.createObjectStore('grants',{keyPath:'id'});
      if(!db.objectStoreNames.contains('exceptional'))db.createObjectStore('exceptional',{keyPath:'id'});
      if(!db.objectStoreNames.contains('imports'))db.createObjectStore('imports',{keyPath:'id'});
    };
    r.onsuccess=()=>resolve(r.result);
    r.onerror=()=>reject(r.error);
    r.onblocked=()=>reject(Error('La mise à jour de la base est bloquée : fermez les autres onglets CAB, puis rechargez.'));
  });
}
export function all(db,store){return new Promise((resolve,reject)=>{const r=db.transaction(store).objectStore(store).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
export function readAll(db){return new Promise((resolve,reject)=>{
 const tx=db.transaction(STORES,'readonly');const result={};
 for(const name of STORES){const r=tx.objectStore(name).getAll();r.onsuccess=()=>result[name]=r.result;}
 tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Lecture interrompue.'));
});}
export function save(db,date,times,reason,expectedVersion=0) {
  validate(date,times);
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['days','audit','absences'],'readwrite');
    const days=tx.objectStore('days'),r=days.get(date);let cause='Enregistrement annulé.';
    r.onsuccess=()=>{
      const old=r.result;
      if((old?.version||0)!==expectedVersion){cause='Cette journée a changé dans une autre fenêtre. Rechargez puis recommencez.';tx.abort();return;}
      const before=old?.times||[];
      const append=times.length===before.length+1 && before.every((v,i)=>v===times[i]);
      if((!reason&&!append)||(reason&&reason.trim().length<3)){cause='Une correction nécessite un motif de trois caractères minimum.';tx.abort();return;}
      const ra=tx.objectStore('absences').getAll();
      ra.onsuccess=()=>{
        const ctx=dayContext(date,old,ra.result);
        if(ctx.incompatible&&!reason){cause='Vérifiez les anciens pointages par une correction auditée avant de poursuivre.';tx.abort();return;}
        if(!ctx.isWorking && !old?.times?.length){cause=`Pointage non disponible : ${ctx.off||'absence confirmée'}.`;tx.abort();return;}
        if(times.length>maxPunches(ctx.mode)){cause=ctx.half?'Demi-journée : six pointages maximum.':'Huit pointages maximum.';tx.abort();return;}
        const stamp=new Date().toISOString();
        days.put({...old,date,times,punchMode:ctx.mode,...(reason?{historyIssues:[]}:{}),version:expectedVersion+1,updatedAt:stamp});
        tx.objectStore('audit').add({date,at:stamp,type:reason?'correction':'pointage',reason:reason||null,before,after:times,beforeMode:old?.punchMode||old?.dayType||'full',afterMode:ctx.mode});
      };
    };
    tx.oncomplete=()=>resolve();tx.onabort=()=>reject(Error(cause));tx.onerror=()=>reject(tx.error);
  });
}
// Lieu de travail (Bureau, Télétravail…) par demi-journée : sans effet sur les pointages ni les calculs.
export function setPlace(db,date,place,expectedVersion=0){
 validate(date,[]);
 try{validatePlace(place);}catch(error){return Promise.reject(error);}
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(['days','audit','absences'],'readwrite'),days=tx.objectStore('days');let cause='Type de journée non enregistré.';
  days.get(date).onsuccess=e=>{
   const old=e.target.result;
   if((old?.version||0)!==expectedVersion){cause='Cette journée a changé dans une autre fenêtre. Rechargez puis recommencez.';tx.abort();return;}
   const stamp=new Date().toISOString(),next={...old,date,times:old?.times||[],place:place||null,version:expectedVersion+1,updatedAt:stamp};
   tx.objectStore('absences').getAll().onsuccess=a=>{
    // L'ASA change l'objectif : refuser une combinaison incompatible avec les pointages déjà saisis.
    const n=next.times.length;
    // Demi-journée ASA après une arrivée et un départ : ces deux pointages deviennent ceux de la demi-journée travaillée.
    if(n===2&&dayContext(date,{...next,punchMode:'half'},a.target.result).half&&!dayContext(date,old,a.target.result).half)next.punchMode='half';
    const after=dayContext(date,next,a.target.result);
    if(n&&(after.absent||after.incompatible||n>maxPunches(after.mode))){
     cause=after.absent?'ASA sur la journée entière impossible : des pointages existent. Retirez-les par une correction, ou mettez l’ASA sur une demi-journée.':'ASA incompatible avec les pointages déjà saisis : corrigez d’abord la journée (conversion en demi-journée).';tx.abort();return;}
    days.put(next);
    tx.objectStore('audit').add({date,at:stamp,type:'lieu',reason:null,beforePlace:old?.place||null,afterPlace:next.place,before:old?.times||[],after:next.times});
   };
  };
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(Error(cause));tx.onerror=()=>reject(tx.error);
 });
}
// Conversion explicite, atomique et auditée d'une journée existante.
// Aucun ancien horaire ne disparaît de la trace : before conserve les pointages source.
export function changeDayType(db,date,dayType,expectedVersion=0,conversion=null){
 validate(date,[]);
 if(!['full','half'].includes(dayType))return Promise.reject(Error('Type de journée inconnu.'));
 if(conversion){
  if(!['AM','PM'].includes(conversion.workPart)&&dayType==='half')return Promise.reject(Error('Choisissez matin ou après-midi.'));
  if(typeof conversion.reason!=='string'||conversion.reason.trim().length<3)return Promise.reject(Error('Motif de conversion requis (3 caractères minimum).'));
  validate(date,conversion.times);
  if(conversion.times.length !== (dayType==='half'?2:4))return Promise.reject(Error('La conversion d’une journée pointée requiert tous les horaires du nouveau mode.'));
 }
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(['days','audit','absences'],'readwrite'),days=tx.objectStore('days');let cause='Modification annulée.';
  days.get(date).onsuccess=e=>{
   const old=e.target.result;
   if((old?.version||0)!==expectedVersion){cause='Journée modifiée entre-temps : rechargez.';tx.abort();return;}
   if(old?.times?.length&&!conversion){cause='Utilisez la conversion contrôlée pour conserver les pointages et leur historique.';tx.abort();return;}
   tx.objectStore('absences').getAll().onsuccess=a=>{
    const context=dayContext(date,old,a.target.result);
    if(context.off||context.confirmed.length||context.calendarHalf){cause='Type imposé par le calendrier ou une absence active.';tx.abort();return;}
    const stamp=new Date().toISOString(),before=old?.times||[],times=conversion?conversion.times:[];
    const next={...old,date,times,dayType,punchMode:dayType,workPart:dayType==='half'?(conversion?.workPart||old?.workPart||null):null,
      ...(conversion?{historyIssues:[]}:{}),version:expectedVersion+1,updatedAt:stamp};
    days.put(next);
    tx.objectStore('audit').add({date,at:stamp,type:'type-jour',reason:conversion?.reason||null,
      beforeType:old?.dayType||old?.punchMode||'full',afterType:dayType,beforeWorkPart:old?.workPart||null,afterWorkPart:next.workPart,
      before,after:times,source:old?.historyOrigin||'Local'});
   };
  };
  tx.oncomplete=()=>resolve();tx.onabort=()=>reject(Error(cause));tx.onerror=()=>reject(tx.error);
 });
}
export function putAbsence(db,absence,expectedVersion=0){
  validateAbsence(absence);
  if(typeof absence.id!=='string'|| !/^[a-zA-Z0-9-]{8,80}$/.test(absence.id))return Promise.reject(Error('Identifiant d’absence invalide.'));
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['absences','days','audit'],'readwrite');let cause='Enregistrement de l’absence annulé.';
    const abs=tx.objectStore('absences');
    abs.getAll().onsuccess=e=>{
      const existing=e.target.result,old=existing.find(x=>x.id===absence.id);
      if((old?.version||0)!==expectedVersion){cause='Cette absence a été modifiée dans une autre fenêtre.';tx.abort();return;}
      if(old?.status==='confirmed' && absence.status==='planned'){cause='Pour revenir sur une absence réalisée, annulez-la puis créez une nouvelle prévision.';tx.abort();return;}
      if(old?.status==='confirmed' && absence.status!=='cancelled' && JSON.stringify([old.start,old.end,old.startPart,old.endPart,old.kind,old.label])!==JSON.stringify([absence.start,absence.end,absence.startPart,absence.endPart,absence.kind,absence.label])){
        cause='Une absence confirmée ne peut être modifiée : annulez-la et créez une nouvelle déclaration.';tx.abort();return;
      }
      if(old?.status==='cancelled'){cause='Une absence annulée ne peut pas être réactivée. Créez une nouvelle déclaration.';tx.abort();return;}
      if(absence.status!=='cancelled' && hasOverlap(absence,existing)){cause='Cette période chevauche une autre absence prévue ou confirmée.';tx.abort();return;}
      tx.objectStore('days').getAll().onsuccess=d=>{
        const records=d.target.result;
        const next=existing.filter(x=>x.id!==absence.id).concat(absence);
        const affected=new Set([...absenceDays(absence),...(old?absenceDays(old):[])].map(x=>x.date));
        for(const day of records.filter(x=>affected.has(x.date)&&x.times?.length)){
          const before=dayContext(day.date,day,existing),after=dayContext(day.date,day,next);
          if(before.mode!==after.mode || before.isWorking!==after.isWorking || before.workPart!==after.workPart || after.incompatible || (after.absent && absence.status==='confirmed')){
            cause=`Le ${day.date} comporte des pointages incompatibles avec ce changement : retirez-les par une correction auditée, modifiez l’absence, puis ressaisissez les horaires réels.`;tx.abort();return;
          }
        }
        const stamp=new Date().toISOString(),record={...absence,version:expectedVersion+1,createdAt:old?.createdAt||stamp,updatedAt:stamp};
        abs.put(record);
        tx.objectStore('audit').add({date:absence.start,at:stamp,type:'absence',absenceId:absence.id,before:old||null,after:record});
      };
    };
    tx.oncomplete=()=>resolve();tx.onabort=()=>reject(Error(cause));tx.onerror=()=>reject(tx.error);
  });
}
export function validateBackup(raw,space){
 if(!raw||typeof raw!=='object'|| ![1,2,3].includes(raw.schema))throw Error('Fichier de sauvegarde incompatible (schéma 1, 2 ou 3 attendu).');
 if(raw.space!==space)throw Error(`Ce fichier appartient à l’espace « ${raw.space||'inconnu'} », et non à l’espace « ${space} ». Aucun remplacement effectué.`);
 for(const k of ['days','audit'])if(!Array.isArray(raw[k]))throw Error(`Section ${k} absente ou incorrecte.`);
 if(raw.schema===2 && (!Array.isArray(raw.absences)||!Array.isArray(raw.meta)))throw Error('Sauvegarde V2 incomplète.');
 const absences=raw.absences||[],meta=raw.meta||[],grants=raw.grants||[],exceptional=raw.exceptional||[],imports=raw.imports||[],dates=new Set(),ids=new Set(),aids=new Set();
 if(raw.schema===3 && !STORES.every(k=>Array.isArray(raw[k])))throw Error('Sauvegarde V3 incomplète : les sept collections sont requises.');
 for(const d of raw.days){
  if(!d||typeof d!=='object'||typeof d.date!=='string'||!Array.isArray(d.times))throw Error('Journée sauvegardée invalide.');
  validate(d.date,d.times);
  if(d.dayType!==undefined && !['full','half'].includes(d.dayType))throw Error('Type de journée sauvegardée incorrect.');
  if(d.punchMode!==undefined && !['full','half'].includes(d.punchMode))throw Error('Mode des pointages sauvegardés incorrect.');
  if(d.workPart!=null && (!['AM','PM'].includes(d.workPart)||d.dayType!=='half'))throw Error('Période de demi-journée sauvegardée incorrecte.');
  if(d.dayType==='half'&&d.times.length>maxPunches('half'))throw Error('Trop de pointages pour une demi-journée.');
  if(d.place!==undefined)validatePlace(d.place);
  if(!Number.isInteger(d.version)||d.version<1||dates.has(d.date))throw Error('Doublon de date ou version de journée invalide.');
  dates.add(d.date);
 }
 for(const a of absences){
  validateAbsence(a);
  if(typeof a.id!=='string'||!/^[a-zA-Z0-9-]{8,80}$/.test(a.id)||ids.has(a.id)||!Number.isInteger(a.version)||a.version<1)throw Error('Absence dupliquée ou invalide.');
  ids.add(a.id);
 }
 for(let i=0;i<absences.length;i++)if(absences[i].status!=='cancelled'&&hasOverlap(absences[i],absences))throw Error('Absences chevauchantes dans la sauvegarde.');
 for(const a of raw.audit){if(!a||!Number.isInteger(a.id)||a.id<1||aids.has(a.id)||typeof a.date!=='string'||typeof a.at!=='string')throw Error('Journal invalide ou identifiants répétés.');validate(a.date,[]);aids.add(a.id);}
 for(const m of meta)if(!m||typeof m.key!=='string'||m.key.length>100)throw Error('Métadonnées invalides.');
 const grantKeys=new Set();for(const g of grants){validateGrant(g);const key=`${g.kind}/${g.vintage}`;if(grantKeys.has(key))throw Error('Deux attributions pour un même millésime dans la sauvegarde.');grantKeys.add(key);if(typeof g.id!=='string'||ids.has(g.id))throw Error('Attribution dupliquée ou invalide.');ids.add(g.id);}
 for(const x of exceptional){validateExceptional(x);if(typeof x.id!=='string'||ids.has(x.id))throw Error('Heure exceptionnelle dupliquée ou invalide.');ids.add(x.id);}
 for(const r of imports){if(!r||typeof r.id!=='string'||ids.has(r.id)||!Array.isArray(r.decisions)||!Array.isArray(r.warnings)||typeof r.importedAt!=='string')throw Error('Rapport import invalide.');ids.add(r.id);}
 for(const d of raw.days){const ctx=dayContext(d.date,d,absences);if(d.times.length && ctx.confirmed.length && (ctx.absent||d.times.length>maxPunches(ctx.mode)))throw Error(`Journée ${d.date} incompatible avec les absences confirmées.`);}
 return {schema:3,space,days:raw.days,audit:raw.audit,absences,meta,grants,exceptional,imports};
}
export async function buildBackup(db,space){return {schema:3,space,exportedAt:new Date().toISOString(),...await readAll(db)};}
export function restoreBackup(db,payload,space){
 const data=validateBackup(payload,space);
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(STORES,'readwrite');
  for(const key of STORES)tx.objectStore(key).clear();
  for(const key of STORES)for(const value of data[key])tx.objectStore(key).put(value);
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||Error('Échec de la restauration.'));tx.onabort=()=>reject(tx.error||Error('Restauration annulée.'));
 });
}

export function setMeta(db,key,value){return new Promise((resolve,reject)=>{
 const tx=db.transaction('meta','readwrite');tx.objectStore('meta').put({key,value,updatedAt:new Date().toISOString()});
 tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
});}
export function putGrant(db,grant,expectedVersion=0){validateGrant(grant);
 return new Promise((resolve,reject)=>{const tx=db.transaction(['grants','audit'],'readwrite'),os=tx.objectStore('grants');let why='Attribution non enregistrée.';
 os.get(grant.id).onsuccess=e=>{const old=e.target.result;if((old?.version||0)!==expectedVersion){why='Attribution modifiée dans un autre onglet.';tx.abort();return;}
 os.getAll().onsuccess=list=>{if(list.target.result.some(g=>g.id!==grant.id&&g.kind===grant.kind&&g.vintage===grant.vintage)){why='Une attribution existe déjà pour cette catégorie et ce millésime. Modifie-la plutôt que de créer un doublon.';tx.abort();return;}
 const stamp=new Date().toISOString(),record={...grant,version:expectedVersion+1,updatedAt:stamp};os.put(record);
 tx.objectStore('audit').add({date:grant.validFrom,at:stamp,type:'attribution',before:old||null,after:record});};};
 tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(Error(why));});
}
export function putExceptional(db,entry,expectedVersion=0){validateExceptional(entry);
 return new Promise((resolve,reject)=>{const tx=db.transaction(['exceptional','audit'],'readwrite'),os=tx.objectStore('exceptional');let why='Heures exceptionnelles non enregistrées.';
 os.get(entry.id).onsuccess=e=>{const old=e.target.result;if((old?.version||0)!==expectedVersion){why='Déclaration modifiée dans un autre onglet.';tx.abort();return;}
 const stamp=new Date().toISOString(),record={...entry,version:expectedVersion+1,updatedAt:stamp};os.put(record);
 tx.objectStore('audit').add({date:entry.date,at:stamp,type:'exceptionnel',before:old||null,after:record});};
 tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(Error(why));});
}
export function commitImport(db,proposals,report){
 // Toutes les propositions sélectionnées sont validées avant d'ouvrir la transaction.
 if(!proposals.length)throw Error('Aucune ligne validée à importer.');
 for(const p of proposals){validate(p.date,p.times);if(p.absence)validateAbsence(p.absence);if(!['new','replace'].includes(p.action))throw Error('Action import inconnue.');}
 return new Promise((resolve,reject)=>{
 const tx=db.transaction(['days','absences','audit','imports','meta'],'readwrite');let why='Import interrompu.';
 const days=tx.objectStore('days'),abs=tx.objectStore('absences'),audit=tx.objectStore('audit');
 days.getAll().onsuccess=daysEvent=>{const existingDays=daysEvent.target.result;
 abs.getAll().onsuccess=absEvent=>{
 const existingAbs=absEvent.target.result;
 // Détecter les modifications concurrentes et rejeter les recouvrements d'absences multi-jours.
 for(const p of proposals){const old=existingDays.find(d=>d.date===p.date);
  if((old?.version||0)!==(p.expectedVersion||0)){why='Les données ont changé depuis la prévisualisation. Recommence l’import.';tx.abort();return;}
  const currentAbs=existingAbs.filter(a=>a.status!=='cancelled'&&a.start<=p.date&&a.end>=p.date);
  const oldAbs=p.existingAbs||[];
  const fingerprint=list=>JSON.stringify(list.map(a=>[a.id,a.version,a.status]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
  if(fingerprint(currentAbs)!==fingerprint(oldAbs)){why='Une absence a changé depuis la prévisualisation. Relis les conflits avant de recommencer.';tx.abort();return;}
  if(currentAbs.some(a=>a.start!==p.date||a.end!==p.date)){why='Absence multi-jours existante : résolution manuelle nécessaire.';tx.abort();return;}
 }
 const now=new Date().toISOString();
 for(const p of proposals){
  const remaining=existingAbs.filter(a=>a.status!=='cancelled'&&!(a.start===p.date&&a.end===p.date));
  const planned=[...remaining,...(p.absence?[p.absence]:[])];
  const preview=dayContext(p.date,{date:p.date,times:p.times,dayType:p.mode,punchMode:p.mode,place:existingDays.find(d=>d.date===p.date)?.place},planned);
  if((preview.absent&&p.times.length)||preview.incompatible||p.times.length>maxPunches(preview.mode)){
   why=`Pointages et absences incompatibles le ${p.date} : corrige d’abord l’historique source.`;tx.abort();return;
  }
 }
 for(const p of proposals){const old=existingDays.find(d=>d.date===p.date);
  const next={...old,date:p.date,times:p.times,dayType:p.mode,punchMode:p.mode,workPart:p.workPart||null,historyOrigin:report.filename,historyKnownHours:p.knownHours||[],historyIssues:p.issues||[],version:(old?.version||0)+1,updatedAt:now};
  days.put(next);audit.add({date:p.date,at:now,type:'import-excel',source:report.filename,before:old||null,after:next});
  for(const oldA of existingAbs.filter(a=>a.start===p.date&&a.end===p.date&&a.status!=='cancelled'))if(p.action==='replace'){const cancelled={...oldA,status:'cancelled',version:oldA.version+1,updatedAt:now};abs.put(cancelled);audit.add({date:p.date,at:now,type:'import-annulation-absence',before:oldA,after:cancelled});}
  if(p.absence){const entry={...p.absence,id:p.absence.id||`excel-${report.id}-${p.date}`,version:1,createdAt:now,updatedAt:now};abs.put(entry);audit.add({date:p.date,at:now,type:'import-absence',source:report.filename,before:null,after:entry});}
 }
 tx.objectStore('imports').put(report);
 tx.objectStore('meta').put({key:'lastExcelImport',value:now,updatedAt:now});
 };};
 tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(Error(why));
 });
}
