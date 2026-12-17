import {validate,totals,duration} from './core.js';
import {countAbsence,dayContext,holidayName,hasOverlap,monthMatrix} from './calendar.js';
import {openStore,all,save,changeDayType,putAbsence,buildBackup,restoreBackup,validateBackup,putGrant,putExceptional,commitImport,setMeta} from './store.js';
import {summaryHours,summaryLeave} from './reports.js';
import {rightsLedger,rightsIssues,exceptionalTotals} from './rights.js';
import {auditDescription} from './audit-view.js';
import {suggestedIndex,mapRows,compareImport} from './import-core.js';
const $=id=>document.getElementById(id);
const eq=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error(JSON.stringify(a)+' ≠ '+JSON.stringify(b));};
const rejects=async fn=>{let threw=false;try{await fn();}catch{threw=true;}if(!threw)throw Error('Rejet attendu');};
const absence=(id,start,end,kind='CP',part='FULL',status='planned')=>({id,kind,start,end,startPart:part,endPart:'FULL',status,label:''});
$('run').onclick=async()=>{
 $('run').disabled=true;$('results').replaceChildren();let passed=0,failed=0,db;
 const name='cab-tests-'+crypto.randomUUID(),migrateName='cab-test-migration-'+crypto.randomUUID();
 async function test(label,fn){const li=document.createElement('li');try{await fn();li.textContent='OK · '+label;passed++;}catch(e){li.textContent='ÉCHEC · '+label+' : '+e.message;li.className='test-fail';failed++;}$('results').append(li);}
 await test('Objectif 7 h 36 et pause de 45 min',()=>eq(totals(['08:00','12:00','12:45','16:21']),{pause:45,work:456,delta:0}));
 await test('Pause réelle de 30 min déduite',()=>eq(totals(['08:00','12:00','12:30','16:06']),{pause:30,work:456,delta:0}));
 await test('Écart négatif de 36 min',()=>eq(totals(['08:00','12:00','13:00','16:00']).delta,-36));
 await test('Écart positif de 39 min',()=>eq(totals(['08:00','12:00','12:45','17:00']).delta,39));
 await test('Journée incomplète sans total définitif',()=>eq(totals(['08:00','12:00']).work,null));
 await test('Demi-journée sans pause',()=>eq(totals(['08:30','12:18'],'half'),{pause:null,work:228,delta:0}));
 for(const [label,date,times] of [
  ['Date avant démarrage','2026-08-31',[]],['Date impossible','2026-09-31',[]],['Heure impossible','2026-09-01',['25:00']],['Ordre inverse','2026-09-01',['12:00','08:00']],['Même minute','2026-09-01',['08:00','08:00']],['Secondes refusées','2026-09-01',['08:00:01']],['Cinquième pointage','2026-09-01',Array(5).fill('08:00')]])await test(label+' refusé',()=>rejects(()=>validate(date,times)));
 await test('Affichage du solde',()=>eq(duration(-36,true),'−0 h 36'));
 await test('Jour férié non ouvré',()=>eq(holidayName('2026-11-11'),'Armistice'));
 await test('Calendrier septembre 2026',()=>eq(monthMatrix(2026,9).dates.length,30));
 await test('Ouverture IndexedDB isolée',async()=>{db=await openStore(name);});
 if(db){
  await test('Enregistrement et audit atomiques',async()=>{await save(db,'2026-09-01',['08:00'],null,0);eq((await all(db,'days'))[0].times,['08:00']);eq((await all(db,'audit')).length,1);});
  await test('Conflit entre fenêtres rejeté',async()=>{await rejects(()=>save(db,'2026-09-01',['09:00'],null,0));eq((await all(db,'audit')).length,1);});
  await test('Correction avec avant / après / motif',async()=>{await save(db,'2026-09-01',['08:01'],'Test fictif',1);const a=(await all(db,'audit'))[1];eq(a.before,['08:00']);eq(a.after,['08:01']);eq(a.reason,'Test fictif');});
  await test('Fermeture et réouverture de la base',async()=>{db.close();db=await openStore(name);eq((await all(db,'days'))[0].times,['08:01']);eq((await all(db,'audit')).length,2);});
  await test('Validation refusée sans nouvelle écriture',async()=>{await rejects(()=>save(db,'2026-09-01',['08:01','07:00'],null,2));eq((await all(db,'audit')).length,2);});
  await test('Type demi-journée audité',async()=>{await changeDayType(db,'2026-10-19','half',0);eq((await all(db,'days')).find(x=>x.date==='2026-10-19').dayType,'half');});
  await test('Deux pointages de demi-journée',async()=>{await save(db,'2026-10-19',['08:30'],null,1);await save(db,'2026-10-19',['08:30','12:18'],null,2);eq(totals((await all(db,'days')).find(x=>x.date==='2026-10-19').times,'half').delta,0);});
  await test('Troisième pointage demi-journée refusé',async()=>{await rejects(()=>save(db,'2026-10-19',['08:30','12:18','13:00'],null,3));});
  await test('Absence prévue 5 jours',async()=>{const a=absence('abs-000001','2026-10-26','2026-10-30');await putAbsence(db,a,0);eq(countAbsence(a),5);eq((await all(db,'absences')).length,1);});
  await test('Absence prévue sans neutraliser objectif',async()=>{const a=await all(db,'absences');eq(dayContext('2026-10-27',null,a).target,456);});
  await test('Chevauchement refusé sans nouvel enregistrement',async()=>{await rejects(()=>putAbsence(db,absence('abs-000002','2026-10-27','2026-10-28','RTT'),0));eq((await all(db,'absences')).length,1);});
  await test('Passage explicite au statut confirmée',async()=>{const a=(await all(db,'absences'))[0];await putAbsence(db,{...a,status:'confirmed'},a.version);const updated=(await all(db,'absences'))[0];eq(updated.status,'confirmed');eq(dayContext('2026-10-27',null,[updated]).target,0);});
  await test('Reconfirmation refusée si version ancienne',async()=>{const a=(await all(db,'absences'))[0];await rejects(()=>putAbsence(db,{...a,status:'confirmed'},1));});
  await test('Annulation d’absence auditée',async()=>{const a=(await all(db,'absences'))[0];await putAbsence(db,{...a,status:'cancelled'},a.version);eq((await all(db,'absences'))[0].status,'cancelled');});
  let snapshot;
  await test('Sauvegarde JSON v2 toutes sections',async()=>{snapshot=await buildBackup(db,'fictif');eq(snapshot.schema,3);eq(snapshot.days.length,2);eq(snapshot.absences.length,1);eq(snapshot.audit.length,8);});
  await test('Restauration incompatible avec autre espace refusée',async()=>{await rejects(()=>restoreBackup(db,snapshot,'personnel'));eq((await all(db,'days')).length,2);});
  await test('Restauration JSON invalide sans suppression',async()=>{await rejects(()=>restoreBackup(db,{schema:2,space:'fictif',days:'erreur',audit:[],absences:[],meta:[]},'fictif'));eq((await all(db,'days')).length,2);});
  await test('Restauration atomique conservant journaux et absences',async()=>{await restoreBackup(db,snapshot,'fictif');eq((await all(db,'days')).length,snapshot.days.length);eq((await all(db,'audit')).length,snapshot.audit.length);eq((await all(db,'absences')).length,snapshot.absences.length);});
  await test('Compatibilité sauvegarde v1',()=>{const old={schema:1,space:'fictif',days:[{date:'2026-10-20',times:['08:00'],version:1}],audit:[]};eq(validateBackup(old,'fictif').schema,3);});

  const date='2026-10-26',end='2026-10-31';let mixed;
  const getDay=async()=> (await all(db,'days')).find(d=>d.date===date);
  const getAbs=async()=> (await all(db,'absences')).find(a=>a.id==='mixed-000001');
  await test('26 octobre CP matin prévu : demi-journée dérivée, aucun jour manuel',async()=>{
   await putAbsence(db,absence('mixed-000001',date,date,'CP','AM'),0);mixed=await getAbs();
   const c=dayContext(date,await getDay(),await all(db,'absences'));eq(c.target,228);eq(c.mode,'half');eq(c.workPart,'PM');eq(mixed.status,'planned');
   eq(summaryLeave([mixed],date,end).CP,{confirmed:0,planned:0.5});
  });
  await test('Type manuel verrouillé par CP prévu',async()=>{await rejects(()=>changeDayType(db,date,'full',0));});
  await test('Arrivée et départ : 3h48, aucune pause, CP toujours prévu',async()=>{
   await save(db,date,['13:00'],null,0);await save(db,date,['13:00','16:48'],null,1);
   const d=await getDay();eq(d.punchMode,'half');eq(d.dayType,undefined);eq(totals(d.times,'half'),{pause:null,work:228,delta:0});eq((await getAbs()).status,'planned');
   eq(summaryHours([d],[await getAbs()],date,end).provisional,1);
  });
  await test('Troisième pointage mixte refusé sans écriture',async()=>{
   const before=await buildBackup(db,'fictif');await rejects(()=>save(db,date,['13:00','16:48','17:00'],null,2));eq((await buildBackup(db,'fictif')).audit,before.audit);
  });
  await test('Confirmation après deux pointages automatiques acceptée',async()=>{
   mixed=await getAbs();await putAbsence(db,{...mixed,status:'confirmed'},mixed.version);mixed=await getAbs();
   eq(mixed.status,'confirmed');eq(summaryLeave([mixed],date,end).CP,{confirmed:0.5,planned:0});eq(dayContext(date,await getDay(),[mixed]).target,228);
   eq(summaryHours([await getDay()],[mixed],date,end).provisional,0);
  });
  await test('Régression réalisée vers prévue refusée',async()=>{await rejects(()=>putAbsence(db,{...mixed,status:'planned'},mixed.version));});
  await test('Annulation avec horaires incompatible refusée et atomique',async()=>{
   const before=await buildBackup(db,'fictif');await rejects(()=>putAbsence(db,{...mixed,status:'cancelled'},mixed.version));
   const after=await buildBackup(db,'fictif');eq(after.absences,before.absences);eq(after.days,before.days);eq(after.audit,before.audit);
  });
  await test('Correction préalable puis annulation : droits et objectif rétablis',async()=>{
   await save(db,date,[],'Retrait avant annulation',2);await putAbsence(db,{...mixed,status:'cancelled'},mixed.version);mixed=await getAbs();
   eq(dayContext(date,await getDay(),[mixed]).target,456);eq(summaryLeave([mixed],date,end).CP,{confirmed:0,planned:0});
  });
  await test('RTT après-midi prévu : modification matin et annulation sans pointage',async()=>{
   let a=absence('mixed-000002','2026-10-27','2026-10-27','RTT','PM');await putAbsence(db,a,0);
   eq(dayContext(a.start,null,[a]).workPart,'AM');a=(await all(db,'absences')).find(x=>x.id===a.id);await putAbsence(db,{...a,startPart:'AM'},a.version);
   a=(await all(db,'absences')).find(x=>x.id===a.id);eq(dayContext(a.start,null,[a]).workPart,'PM');
   await putAbsence(db,{...a,status:'cancelled'},a.version);eq(dayContext(a.start,null,await all(db,'absences')).target,456);
  });
  await test('Déplacement d’une prévision sans pointage : cohérence anciennes et nouvelles dates',async()=>{
   let a=absence('mixed-000003','2026-10-28','2026-10-28','CP','AM');await putAbsence(db,a,0);a=(await all(db,'absences')).find(x=>x.id===a.id);
   await putAbsence(db,{...a,start:'2026-10-29',end:'2026-10-29'},a.version);const abs=await all(db,'absences');
   eq(dayContext('2026-10-28',null,abs).target,456);eq(dayContext('2026-10-29',null,abs).target,228);
  });
  await test('Création rétroactive mixte sur quatre horaires refusée sans perte',async()=>{
   await save(db,date,['08:00','12:00','12:45','16:21'],'Journée réelle entière',3);const before=await buildBackup(db,'fictif');
   await rejects(()=>putAbsence(db,absence('mixed-000004',date,date,'CP','AM'),0));const after=await buildBackup(db,'fictif');eq(after.days,before.days);eq(after.audit,before.audit);
  });
  await test('Données V0.4 déjà incohérentes : conservées, visibles, correction auditée possible',async()=>{
   const legacy=await buildBackup(db,'fictif');legacy.absences.push({...absence('mixed-000005',date,date,'CP','AM'),version:1});
   await restoreBackup(db,legacy,'fictif');let d=await getDay();eq(d.times.length,4);eq(dayContext(date,d,await all(db,'absences')).incompatible,true);
   await rejects(()=>save(db,date,[...d.times,'17:00'],null,d.version));
   await save(db,date,['13:00','16:48'],'Correction journée mixte V0.4',d.version);d=await getDay();eq(d.times,['13:00','16:48']);eq(d.punchMode,'half');
   const last=(await all(db,'audit')).at(-1);eq(last.before.length,4);eq(last.after.length,2);eq(last.reason,'Correction journée mixte V0.4');
  });
  await test('Modification avec deux horaires : changement de partie refusé, statut conservé',async()=>{
   const a=(await all(db,'absences')).find(x=>x.id==='mixed-000005');await rejects(()=>putAbsence(db,{...a,startPart:'PM'},a.version));eq((await all(db,'absences')).find(x=>x.id===a.id).startPart,'AM');
  });
  await test('JSON mixte : restauration, réouverture V2 et journal identiques',async()=>{
   const before=await buildBackup(db,'fictif');await restoreBackup(db,JSON.parse(JSON.stringify(before)),'fictif');db.close();db=await openStore(name);const after=await buildBackup(db,'fictif');
   eq(db.version,3);for(const k of ['days','audit','absences','meta'])eq(after[k],before[k]);eq(dayContext(date,await getDay(),after.absences).target,228);
  });
  await test('V0.5 · Attribution CP RH confirmée persistée',async()=>{
   const g={id:'grant-cp-2026',kind:'CP',vintage:2026,amount:8.5,status:'confirmed',source:'Essai fictif RH',validFrom:'2026-09-01',validUntil:'2026-12-31'};
   await putGrant(db,g,0);eq((await all(db,'grants'))[0].amount,8.5);
  });
  await test('V0.5 · Attribution du même millésime doublonnée refusée',async()=>{
   const g={id:'grant-cp-dup',kind:'CP',vintage:2026,amount:1,status:'confirmed',source:'Essai fictif RH',validFrom:'2026-09-01',validUntil:'2026-12-31'};
   await rejects(()=>putGrant(db,g,0));eq((await all(db,'grants')).length,1);
  });
  await test('V0.5 · Heures exceptionnelles séparées',async()=>{
   await putExceptional(db,{id:'exception-00001',date:'2026-10-25',minutes:75,status:'pending',note:'Test chantier fictif'},0);
   const x=await all(db,'exceptional');eq(exceptionalTotals(x,'2026-10-01','2026-10-31').pending,75);
  });
  await test('V0.5 · Import historique atomique et rapport daté',async()=>{
   const r={id:'import-00001',importedAt:new Date().toISOString(),filename:'fictif.csv',sheet:'CSV',added:1,replaced:0,decisions:[{date:'2026-11-16',state:'new',action:'new'}],warnings:[],differences:[],reconciliation:[]};
   await commitImport(db,[{date:'2026-11-16',times:['08:00','12:00','12:45','16:21'],mode:'full',action:'new',expectedVersion:0,existingAbs:[],knownHours:[],issues:[]}],r);
   eq((await all(db,'days')).find(d=>d.date==='2026-11-16').historyOrigin,'fictif.csv');eq((await all(db,'imports')).length,1);
  });
  await test('V0.5 · Conflit de version n’écrase pas le local',async()=>{
   const before=await all(db,'days');const r={id:'import-00002',importedAt:new Date().toISOString(),filename:'fictif.csv',sheet:'CSV',decisions:[],warnings:[]};
   await rejects(()=>commitImport(db,[{date:'2026-11-16',times:['09:00'],mode:'full',action:'replace',expectedVersion:0,existingAbs:[]}],r));eq(await all(db,'days'),before);
  });
  await test('V0.5 · Sauvegarde/restauration intégrale des nouvelles collections',async()=>{
   const before=await buildBackup(db,'fictif');eq(before.schema,3);
   await restoreBackup(db,JSON.parse(JSON.stringify(before)),'fictif');const after=await buildBackup(db,'fictif');
   for(const k of ['days','audit','absences','meta','grants','exceptional','imports'])eq(after[k],before[k]);
  });
  await test('V0.5 · Marquage de sauvegarde vérifiée',async()=>{
   await setMeta(db,'lastBackupVerified','2026-10-21T12:00:00.000Z');eq((await all(db,'meta')).find(x=>x.key==='lastBackupVerified').value,'2026-10-21T12:00:00.000Z');
  });
  await test('V0.5.1 · Import journée ancienne entière : correction sans effacer les deux pointages',async()=>{
   await save(db,'2026-10-07',['08:00'],null,0);
   await save(db,'2026-10-07',['08:00','11:45'],null,1);
   await rejects(()=>changeDayType(db,'2026-10-07','half',2));
   const before=(await all(db,'days')).find(d=>d.date==='2026-10-07');
   eq(before.times,['08:00','11:45']);eq(before.dayType||'full','full');
   await changeDayType(db,'2026-10-07','half',2,{times:['08:00','11:45'],workPart:'AM',reason:'Correction historique Excel'});
   const after=(await all(db,'days')).find(d=>d.date==='2026-10-07');
   eq(after.times,['08:00','11:45']);eq(after.dayType,'half');eq(after.workPart,'AM');eq(after.punchMode,'half');
   eq(totals(after.times,'half').delta,-3);eq(dayContext(after.date,after,[]).incompatible,false);
   const history=(await all(db,'audit')).filter(a=>a.date==='2026-10-07');
   eq(history.length,3);eq(history[2].before,['08:00','11:45']);eq(history[2].after,['08:00','11:45']);
   eq(history[2].beforeType,'full');eq(history[2].afterType,'half');
  });
  await test('V0.5.1 · Conversion conservée dans sauvegarde complète',async()=>{
   const exported=await buildBackup(db,'fictif');const safe=validateBackup(exported,'fictif');
   const d=safe.days.find(d=>d.date==='2026-10-07');eq(d.workPart,'AM');
   const h=safe.audit.filter(a=>a.date==='2026-10-07').at(-1);eq(h.before,['08:00','11:45']);
  });
  await test('V0.5.1 · Paramètres : 0,5 CP futur confirmé débité une seule fois',async()=>{
   const g=(await all(db,'grants'))[0];
   const current=(await all(db,'absences')).filter(a=>a.status==='confirmed');
   const real={id:'abs-cp-futur-001',kind:'CP',start:'2026-11-02',end:'2026-11-02',startPart:'AM',endPart:'FULL',status:'confirmed',vintage:2026,label:'',version:1};
   const book=rightsLedger([g],[...current,real],'2026-10-21','9999-12-31')[0];
   eq(book.used,.5);eq(book.available,g.amount-.5);
  });
  await test('V0.5.2 · Journal des objets métier lisible dans le DOM',async()=>{
   const before=await buildBackup(db,'fictif');const box=document.createElement('div');
   for(const entry of before.audit){const p=document.createElement('p');p.textContent=auditDescription(entry);box.append(p);}
   eq(box.children.length,before.audit.length);eq(await all(db,'audit'),before.audit);
  });
  await test('V0.5.2 · Mapping matin et conflit de partie',()=>{
   const h=['Date','Arrivée matin','Départ midi','Reprise après-midi','Départ soir','Type de journée'];
   const map={date:0,dayType:5,...Object.fromEntries(['arrival','breakStart','breakEnd','departure'].map(k=>[k,suggestedIndex(k,h)]))};
   const p=mapRows([['07/10/2026','08:00','11:45','','','Travail matin']],map);eq(p.warnings,[]);eq(p.entries[0].times,['08:00','11:45']);
   eq(compareImport([{...p.entries[0],workPart:'PM'}],[{date:'2026-10-07',times:['08:00','11:45'],dayType:'half',workPart:'AM'}],[])[0].state,'conflict');
  });
  await test('V0.5.2 · V3 incomplète refusée sans modifier les sept collections',async()=>{
   const before=await buildBackup(db,'fictif');
   for(const key of ['days','audit','absences','meta','grants','exceptional','imports']){
    const invalid=structuredClone(before);delete invalid[key];await rejects(()=>restoreBackup(db,invalid,'fictif'));
   }
   const after=await buildBackup(db,'fictif');for(const key of ['days','audit','absences','meta','grants','exceptional','imports'])eq(after[key],before[key]);
  });
  await test('V0.5.2 · Avertissement exclu puis correction auditée et réouverture',async()=>{
   const report={id:'import-v052-001',importedAt:new Date().toISOString(),filename:'controle-v052.csv',decisions:[],warnings:['Partie à vérifier']};
   await commitImport(db,[{date:'2026-11-17',times:['08:00','11:45'],mode:'half',workPart:null,action:'new',expectedVersion:0,existingAbs:[],issues:['Partie à vérifier'],knownHours:['08:00','','','11:45']}],report);
   let d=(await all(db,'days')).find(d=>d.date==='2026-11-17');
   eq(summaryHours([d],[],d.date,d.date).incomplete,1);eq(summaryHours([d],[],d.date,d.date).total,0);
   const imported=(await all(db,'audit')).find(a=>a.type==='import-excel'&&a.date===d.date);eq(auditDescription(imported).includes('11:45'),true);
   await save(db,d.date,d.times,'Horaires vérifiés sur la source',d.version);d=(await all(db,'days')).find(x=>x.date===d.date);
   eq(d.historyIssues,[]);eq(summaryHours([d],[],d.date,d.date).delta,-3);
   const before=await buildBackup(db,'fictif');await restoreBackup(db,JSON.parse(JSON.stringify(before)),'fictif');db.close();db=await openStore(name);
   const after=await buildBackup(db,'fictif');for(const key of ['days','audit','absences','meta','grants','exceptional','imports'])eq(after[key],before[key]);
  });
  db.close();indexedDB.deleteDatabase(name);
 }
 await test('Création base v1 de migration',async()=>{
  const base=await new Promise((resolve,reject)=>{const r=indexedDB.open(migrateName,1);r.onupgradeneeded=()=>{r.result.createObjectStore('days',{keyPath:'date'});r.result.createObjectStore('audit',{keyPath:'id',autoIncrement:true});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  await new Promise((resolve,reject)=>{const tx=base.transaction(['days','audit'],'readwrite');tx.objectStore('days').put({date:'2026-09-02',times:['08:00','12:00','12:45','16:21'],version:4,updatedAt:'2026-10-15T00:00:00Z'});tx.objectStore('audit').add({date:'2026-09-02',at:'2026-10-15T00:00:00Z',type:'pointage',before:[],after:['08:00']});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});base.close();
 });
 await test('Migration base v1 vers v2 non destructive',async()=>{const upgraded=await openStore(migrateName);eq(upgraded.version,3);eq((await all(upgraded,'days'))[0].times,['08:00','12:00','12:45','16:21']);eq((await all(upgraded,'audit')).length,1);eq((await all(upgraded,'absences')).length,0);upgraded.close();});
 indexedDB.deleteDatabase(migrateName);
 $('result').textContent=`${passed} tests réussis · ${failed} échec(s). Tests exécutés dans des bases fictives temporaires.`;$('run').disabled=false;
};

