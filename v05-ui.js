import {RIGHTS_KINDS,validateGrant,rightsLedger,rightsIssues,validateExceptional,exceptionalTotals,useByVintage} from './rights.js';
import {readExcel} from './excel-file.js';
import {MAP_FIELDS,mapRows,compareImport,suggestedIndex} from './import-core.js';
import {putGrant,putExceptional,commitImport,setMeta,buildBackup} from './store.js';
import {duration} from './core.js';
import {countAbsence} from './calendar.js';
import {summaryHours} from './reports.js';

export function installV05({$,getDB,getRecords,refresh,confirmation,message,space,localDate,newId}){
 let grantEditing=null,exEditing=null,book=null,compare=[],excelFile=null,backupRequested=false;
 const grantList=$('grantList');
 const row=(name,value)=>{const el=document.createElement('div');el.className='data-row';const l=document.createElement('span'),r=document.createElement('strong');l.textContent=name;r.textContent=value;el.append(l,r);return el;};
 function newButton(text,action,css='secondary'){const b=document.createElement('button');b.textContent=text;b.className=css;b.onclick=action;return b;}
 function saveBlob(content,name,type='text/csv;charset=utf-8'){
  const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
 }
 const fmt=n=>Number(n).toLocaleString('fr-FR',{maximumFractionDigits:1});
 function renderGrants(){
  // Afficher les droits déjà déclarés « réalisés », y compris les essais datés dans le futur.
  // asOf garde son rôle pour l'état de validité, pas pour masquer une consommation enregistrée.
  const data=getRecords(),now=localDate(),ledger=rightsLedger(data.grants,data.absences,now,'9999-12-31');
  grantList.replaceChildren();
  if(!ledger.length)grantList.append(Object.assign(document.createElement('p'),{textContent:'Aucune attribution enregistrée. Les soldes disponibles ne peuvent pas être calculés.',className:'muted'}));
  for(const g of ledger.sort((a,b)=>a.kind.localeCompare(b.kind)||a.vintage-b.vintage)){
   const section=document.createElement('div');section.className='absence-item';
   const title=document.createElement('strong');title.textContent=`${g.kind} · ${g.vintage} · ${fmt(g.amount)} j · ${g.status==='confirmed'?'Attribution RH confirmée':'Prévision non acquise'}`;
   const details=document.createElement('p');details.className='muted';details.textContent=`Du ${g.validFrom} au ${g.validUntil} · Réalisés affectés : ${fmt(g.used)} j · Réservés : ${fmt(g.reserved)} j · ${g.bonus?`Fractionnement : +${fmt(g.bonus)} j · `:''}${g.reduction?`Réduction maladie (estimée) : −${fmt(g.reduction)} j · `:''}${g.status==='confirmed'?`Disponible théorique (déclarations enregistrées) : ${fmt(g.available)} j`:'Disponible non calculé'} · Source : ${g.source}`;
   section.append(title,details,newButton('Modifier',()=>openGrant(g)));grantList.append(section);
  }
  const issues=rightsIssues(data.grants,data.absences);
  $('rightsIssues').replaceChildren(...(issues.length?issues.map(t=>{const p=document.createElement('p');p.textContent='• '+t;return p;}):[Object.assign(document.createElement('p'),{textContent:'Aucune anomalie identifiée pour les millésimes affectés.',className:'muted'})]));
 }
 function openGrant(g=null){grantEditing=g;$('grantKind').value=g?.kind||'CP';$('grantVintage').value=g?.vintage||new Date().getFullYear();$('grantAmount').value=g?.amount||'';
 $('grantStatus').value=g?.status||'provisional';$('grantFrom').value=g?.validFrom||($('grantVintage').value==='2026'?'2026-09-01':`${$('grantVintage').value}-01-01`);$('grantUntil').value=g?.validUntil||`${$('grantVintage').value}-12-31`;
 $('grantSource').value=g?.source||'';$('grantDialog').showModal();}
 $('addGrant').onclick=()=>openGrant();$('grantCancel').onclick=()=>$('grantDialog').close();
 $('grantVintage').onchange=()=>{if(!grantEditing){$('grantFrom').value=$('grantVintage').value==='2026'?'2026-09-01':`${$('grantVintage').value}-01-01`;$('grantUntil').value=`${$('grantVintage').value}-12-31`;}};
 $('grantForm').onsubmit=async e=>{e.preventDefault();try{
  const g={id:grantEditing?.id||newId(),kind:$('grantKind').value,vintage:Number($('grantVintage').value),amount:Number($('grantAmount').value),status:$('grantStatus').value,validFrom:$('grantFrom').value,validUntil:$('grantUntil').value,source:$('grantSource').value.trim()};validateGrant(g);
  if(!await confirmation('Attribution RH',`${g.kind} ${g.vintage} : ${fmt(g.amount)} jour(s), ${g.status==='confirmed'?'CONFIRMÉS':'PROVISOIRES'}, valables du ${g.validFrom} au ${g.validUntil}. Source : ${g.source}. Enregistrer ?`))return;
  await putGrant(getDB(),g,grantEditing?.version||0);$('grantDialog').close();grantEditing=null;await refresh();message('Attribution enregistrée.');
 }catch(err){message(err);}};
 function openExceptional(x=null){exEditing=x;$('exDate').value=x?.date||localDate();$('exMinutes').value=x?.minutes||'';$('exStatus').value=x?.status||'pending';$('exNote').value=x?.note||'';$('exceptionDialog').showModal();}
 $('addExceptional').onclick=()=>openExceptional();$('exCancel').onclick=()=>$('exceptionDialog').close();
 $('exceptionForm').onsubmit=async e=>{e.preventDefault();try{
  const x={id:exEditing?.id||newId(),date:$('exDate').value,minutes:Number($('exMinutes').value),status:$('exStatus').value,note:$('exNote').value.trim()};validateExceptional(x);
  if(!await confirmation('Enregistrer des heures exceptionnelles',`${x.date} : ${duration(x.minutes)} · ${x.status==='pending'?'À faire valider':'Validées'}. Aucune récupération automatique.`))return;
  await putExceptional(getDB(),x,exEditing?.version||0);$('exceptionDialog').close();exEditing=null;await refresh();message('Déclaration exceptionnelle enregistrée.');
 }catch(err){message(err);}};
 function renderExceptional(){
  const container=$('exceptionalList');container.replaceChildren();const entries=getRecords().exceptional.slice().sort((a,b)=>b.date.localeCompare(a.date));
  if(!entries.length){container.append(Object.assign(document.createElement('p'),{textContent:'Aucune déclaration exceptionnelle.',className:'muted'}));return;}
  for(const x of entries){const el=document.createElement('div');el.className='absence-item';const title=document.createElement('strong');title.textContent=`${x.date} · ${duration(x.minutes)} · ${x.status==='pending'?'À faire valider':'Validées'}`;
  const p=document.createElement('p');p.textContent=x.note;p.className='muted';el.append(title,p,newButton('Modifier / valider',()=>openExceptional(x)));container.append(el);}
 }
 async function markBackup(){try{
  if(!backupRequested)throw Error('Lance d’abord un export JSON et vérifie le fichier téléchargé.');
  if(!await confirmation('Sauvegarde vérifiée','Confirme-tu que le fichier JSON de cet espace est bien présent et lisible sur ton ordinateur ?'))return;
  await setMeta(getDB(),'lastBackupVerified',new Date().toISOString());backupRequested=false;$('backupVerified').disabled=true;await refresh();message('Date de sauvegarde vérifiée enregistrée.');
 }catch(err){message(err);}}
 $('backupVerified').onclick=markBackup;
 function markBackupPending(){backupRequested=true;$('backupVerified').disabled=false;}
 function renderBackupReminder(){const d=getRecords(),raw=d.meta.find(m=>m.key==='lastBackupVerified')?.value;
  $('backupLast').textContent=raw?`Dernière sauvegarde vérifiée : ${new Date(raw).toLocaleString('fr-FR')}`:'Aucune sauvegarde encore vérifiée dans cet espace.';
  const elapsed=raw?(Date.now()-Date.parse(raw))/86400000:Infinity;
  const imported=d.meta.find(m=>m.key==='lastExcelImport')?.value;return elapsed>=7 || (!raw&&d.days.length>0) || Boolean(imported&&(!raw||Date.parse(imported)>Date.parse(raw)));
 }
 async function onExcelFile(){
  try{
   const f=$('excelFile').files?.[0];excelFile=f;book=null;compare=[];$('excelPreview').hidden=true;$('excelMapper').hidden=true;if(!f)return;
   $('excelMessage').textContent='Lecture du fichier en cours…';book=await readExcel(f);
   $('excelSheet').replaceChildren(...book.sheets.map((s,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=`${s.name} (${s.rows.length} lignes)`;return o;}));
   selectSheet();$('excelMapper').hidden=false;$('excelMessage').textContent=`${f.name} : ${book.sheets.length} feuille(s) lisible(s). Aucune donnée importée.`;
  }catch(e){$('excelMessage').textContent=e.message;}
 }
 $('excelFile').onchange=onExcelFile;
 function selectSheet(){if(!book)return;
  const sheet=book.sheets[Number($('excelSheet').value)||0];$('excelHeader').replaceChildren(...sheet.rows.slice(0,Math.min(20,sheet.rows.length)).map((r,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=`Ligne ${i+1} : ${r.slice(0,5).join(' / ').slice(0,110)}`;return o;}));drawColumns();}
 $('excelSheet').onchange=selectSheet;$('excelHeader').onchange=drawColumns;
 function drawColumns(){if(!book)return;const sheet=book.sheets[Number($('excelSheet').value)||0],headers=sheet.rows[Number($('excelHeader').value)||0]||[];
  $('excelColumns').replaceChildren(...MAP_FIELDS.map(([key,label])=>{const wrap=document.createElement('label');wrap.textContent=label;const select=document.createElement('select');select.dataset.map=key;
   const empty=document.createElement('option');empty.value='-1';empty.textContent='— Ne pas importer —';select.append(empty);
   headers.forEach((h,i)=>{const o=document.createElement('option');o.value=String(i);o.textContent=`${i+1}. ${String(h||'(sans en-tête)')}`;select.append(o);});select.value=String(suggestedIndex(key,headers));wrap.append(select);return wrap;}));
 }
 function displayPair(e){const old=e.old?.times?.join(' / ')||'Aucun';const excel=e.times.join(' / ')||'Aucun';const a=e.absence?` · ${e.absence.kind} ${e.absence.startPart} (${e.absence.status})`:'';const kind=e.mode==='half'?` · travail ${e.workPart==='AM'?'matin':e.workPart==='PM'?'après-midi':'demi-journée à qualifier'}`:'';
  return `Excel : ${excel||'Aucun'}${kind}${a} · Local : ${old}`;
 }
 function prepComparison(){compare=[];$('excelPreview').hidden=true;try{
  if(!book)throw Error('Sélectionne un fichier.');const sheet=book.sheets[Number($('excelSheet').value)],head=Number($('excelHeader').value),map={};
  for(const select of $('excelColumns').querySelectorAll('select'))map[select.dataset.map]=Number(select.value);
  if(map.date<0)throw Error('Sélectionne obligatoirement la colonne de date.');
  if(!['arrival','departure','absenceKind'].some(k=>map[k]>=0))throw Error('Sélectionne des pointages ou une colonne d’absences.');
  const parsed=mapRows(sheet.rows.slice(head+1),map,excelFile.name);
  compare=compareImport(parsed.entries,getRecords().days,getRecords().absences);
  $('excelPreview').hidden=false;$('excelSummary').textContent=`${compare.length} date(s) lue(s) : ${compare.filter(e=>e.state==='new').length} nouvelles, ${compare.filter(e=>e.state==='identical').length} identiques, ${compare.filter(e=>e.state==='conflict').length} conflits. ${parsed.warnings.length} avertissement(s).`;
  $('excelWarnings').hidden=!parsed.warnings.length;$('excelWarnings').textContent=parsed.warnings.slice(0,30).join(' ; ')+(parsed.warnings.length>30?'…':'');
  const body=$('excelRows');body.replaceChildren();
  for(const e of compare){const tr=document.createElement('tr'),tdDate=document.createElement('td'),tdInfo=document.createElement('td'),tdChoice=document.createElement('td'),tdDiff=document.createElement('td');
   tdDate.textContent=e.date+'\n'+e.state+(e.issues.length?' · incomplet':'');tdInfo.textContent=displayPair(e);tdInfo.className='small';
   const select=document.createElement('select');select.dataset.date=e.date;
   const opt=[['skip','Conserver local / ignorer'],['new','Ajouter depuis Excel'],['replace','Remplacer par Excel']];
   for(const [v,l] of opt){if(v==='new'&&e.state!=='new'||v==='replace'&&e.state!=='conflict')continue;const o=document.createElement('option');o.value=v;o.textContent=l;select.append(o);}
   const complex=e.existingAbs.some(a=>a.start!==e.date||a.end!==e.date);
   if(complex){select.value='skip';select.disabled=true;tdInfo.textContent+=' · ABSENCE MULTI-JOURS : corriger manuellement';}
   else select.value=e.state==='new'?'new':'skip';
   tdChoice.append(select);
   tdDiff.textContent=[e.excelBalance!==null?`Écart jour Excel : ${duration(e.excelBalance,true)} · PWA jour : ${e.pwaBalance===null?'incomplet':duration(e.pwaBalance,true)} · Différence : ${e.difference===null?'non calculable':duration(e.difference,true)}`:'',e.excelCumulative!==null?`Solde annuel Excel : ${duration(e.excelCumulative,true)} · comparaison après arbitrage`:''].filter(Boolean).join(' ; ')||'Non renseigné';
   tr.append(tdDate,tdInfo,tdChoice,tdDiff);body.append(tr);
  }
  $('excelPreview').scrollIntoView({behavior:'smooth',block:'start'});
 }catch(err){message(err);}}
 $('excelAnalyze').onclick=prepComparison;
 $('excelCommit').onclick=async()=>{try{
  if(!compare.length)throw Error('Aucune donnée à importer.');
  const decisions=compare.map(e=>({date:e.date,state:e.state,action:$('excelRows').querySelector(`select[data-date="${e.date}"]`)?.value||'skip',excelBalance:e.excelBalance,pwaBalance:e.pwaBalance,difference:e.difference,issues:e.issues}));
  const proposals=compare.filter(e=>decisions.find(x=>x.date===e.date)?.action!=='skip').map(e=>({...e,action:decisions.find(x=>x.date===e.date).action,expectedVersion:e.old?.version||0,existingAbs:e.existingAbs}));
  if(!proposals.length)throw Error('Aucune ligne sélectionnée pour import.');
  if(proposals.some(p=>p.issues.length)&&!await confirmation('Pointages incomplets',`Certaines journées ont des horaires lacunaires. Les heures connues seront conservées en traçabilité ; aucune heure manquante ne sera inventée, les journées restent exclues des bilans définitifs. Continuer ?`))return;
  const localData=getRecords();
  const altered=new Set(proposals.map(p=>p.date));
  const projectedDays=[...localData.days.filter(d=>!altered.has(d.date)),...proposals.map(p=>({date:p.date,times:p.times,dayType:p.mode,punchMode:p.mode,workPart:p.workPart||null,historyIssues:p.issues||[],historyKnownHours:p.knownHours||[]}))];
  const projectedAbsences=[...localData.absences.filter(a=>!altered.has(a.start)||a.start!==a.end),...proposals.filter(p=>p.absence).map(p=>({...p.absence,id:`preview-${p.date}`}))];
  const reconciliation=compare.filter(e=>e.excelCumulative!==null).map(e=>{
   const from=`${e.date.slice(0,4)}-01-01`,s=summaryHours(projectedDays,projectedAbsences,from,e.date);
   return {date:e.date,excel:e.excelCumulative,pwa:s.delta,difference:s.delta-e.excelCumulative,provisional:Boolean(s.incomplete||s.uncertain||s.provisional),unresolvedDays:s.incomplete+s.uncertain};
  });
  const report={id:newId(),importedAt:new Date().toISOString(),filename:excelFile.name,sheet:book.sheets[Number($('excelSheet').value)].name,decisions,warnings:$('excelWarnings').textContent?[$('excelWarnings').textContent]:[],reconciliation,added:proposals.filter(p=>p.action==='new').length,replaced:proposals.filter(p=>p.action==='replace').length,differences:decisions.filter(x=>x.difference!==null&&x.difference!==0).map(x=>({date:x.date,excel:x.excelBalance,recalculated:x.pwaBalance,difference:x.difference}))};
  if(!await confirmation('Importer l’historique',`${report.added} nouvelles journées, ${report.replaced} remplacement(s) décidés explicitement. Les ${decisions.length-proposals.length} autres lignes sont ignorées. Toutes les modifications seront journalisées. Confirmer ?`))return;
  await commitImport(getDB(),proposals,report);$('excelPreview').hidden=true;compare=[];await refresh();message('Historique importé. Rapport conservé dans Paramètres. Vérifie les anomalies et le rapprochement.');
 }catch(err){message(err);}};
 function renderImports(){const container=$('importHistory');container.replaceChildren();
  const imported=getRecords().imports.slice().sort((a,b)=>b.importedAt.localeCompare(a.importedAt));
  if(!imported.length){container.append(Object.assign(document.createElement('p'),{textContent:'Aucune importation effectuée.',className:'muted'}));return;}
  for(const r of imported){const box=document.createElement('details');const summary=document.createElement('summary');summary.textContent=`${new Date(r.importedAt).toLocaleString('fr-FR')} · ${r.filename} · ${r.added} ajout(s), ${r.replaced} remplacement(s)`;
   const text=document.createElement('p');text.className='muted';text.textContent=`Feuille : ${r.sheet}. Arbitrages : ${r.decisions.length}. Anomalies : ${r.warnings.length}. Écarts journaliers : ${r.differences?.length||0}. Rapprochements annuels : ${r.reconciliation?.length||0}.`;
   const balances=document.createElement('p');balances.className='muted small';balances.textContent=(r.reconciliation||[]).slice(0,15).map(x=>`${x.date} : Excel ${duration(x.excel,true)} / PWA ${duration(x.pwa,true)} / différence ${duration(x.difference,true)}${x.provisional?' (PROVISOIRE)':''}`).join(' · ')||'Aucun solde annuel Excel fourni pour rapprochement.';
   const b=newButton('Exporter le rapport CSV',()=>{
    const lines=[['date','état','action','écart_excel_min','écart_pwa_min','différence_min','anomalies','solde_cumulé_excel_min','solde_cumulé_pwa_min','différence_cumulée_min','bilan_provisoire'].join(';'),...r.decisions.map(d=>[d.date,d.state,d.action,d.excelBalance??'',d.pwaBalance??'',d.difference??'',(d.issues||[]).join('|'),r.reconciliation?.find(x=>x.date===d.date)?.excel??'',r.reconciliation?.find(x=>x.date===d.date)?.pwa??'',r.reconciliation?.find(x=>x.date===d.date)?.difference??'',r.reconciliation?.find(x=>x.date===d.date)?.provisional??''].join(';'))];saveBlob('\uFEFF'+lines.join('\r\n'),`CAB_rapprochement_${r.importedAt.slice(0,10)}.csv`);
   });box.append(summary,text,balances,b);container.append(box);
  }
 }
 function csvCell(s){const v=String(s??'');return '"'+v.replaceAll('"','""')+'"';}
 $('exportCSV').onclick=()=>{
  const data=getRecords();
  const headers=['Type','Date','Arrivée','Début pause','Fin pause','Départ','Mode','Période travaillée','Nature','Portion','Statut','Millésime','Quantité','Origine / commentaire'];
  const rows=[headers];
  for(const d of data.days.slice().sort((a,b)=>a.date.localeCompare(b.date))){
   const t=d.times||[];
   rows.push(['Pointage',d.date,t[0]||'',d.punchMode==='half'?'':t[1]||'',d.punchMode==='half'?'':t[2]||'',d.punchMode==='half'?t[1]||'':t[3]||'',d.dayType||d.punchMode||'full',d.workPart==='AM'?'Matin':d.workPart==='PM'?'Après-midi':(d.dayType==='half'||d.punchMode==='half')?'Demi-journée à qualifier':'Journée entière','','','','','',d.historyOrigin||'Local']);
  }
  for(const a of data.absences){if(a.status==='cancelled')continue;
   rows.push(['Absence',a.start,'','','','','','',a.kind,a.startPart,a.status,a.vintage||'',countAbsence(a),a.label||'']);
  }
  for(const g of data.grants)rows.push(['Droit',g.validFrom,'','','','',g.validUntil,'',g.kind,'',g.status,g.vintage,g.amount,g.source]);
  for(const x of data.exceptional)rows.push(['Exceptionnelle',x.date,'','','','','','','Heures exceptionnelles','',x.status,'',x.minutes,x.note]);
  saveBlob('\uFEFF'+rows.map(r=>r.map(csvCell).join(';')).join('\r\n'),`CAB_Export_${localDate()}_${space()}.csv`);
  message('Export CSV demandé (journées, absences, droits et heures exceptionnelles). Le JSON reste nécessaire pour une restauration.');
 };
 function render(){renderGrants();renderImports();renderExceptional();renderBackupReminder();}
 async function recordBackup(){await setMeta(getDB(),'lastBackupVerified',new Date().toISOString());backupRequested=false;$('backupVerified').disabled=true;await refresh();}
 return {render,markBackupPending,renderBackupReminder,recordBackup};
}

