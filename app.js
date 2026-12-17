import {START,LABELS,HALF_LABELS,validate,totals,duration,maxPunches,isComplete,punchLabel,requiredPunches} from './core.js';
import {KINDS,PARTS,STATUSES,dayContext,monthMatrix,periodMonths,holidayName,nonWorkingReason,absenceDays,countAbsence,validateAbsence,fraction,dateStep} from './calendar.js';
import {PLACES,applyPlace,placeSummary,countPlaces} from './places.js';
import {openStore,readAll,save,setPlace,changeDayType,putAbsence,buildBackup,validateBackup,restoreBackup} from './store.js';
import {summaryHours,summaryLeave} from './reports.js';
import {rightsLedger,rightsIssues,exceptionalTotals,useByVintage,recupLedger,sickDays,rttSickReduction,fractionDays,SICK_QUOTIENT} from './rights.js';
import {installV05} from './v05-ui.js';
import {auditDescription} from './audit-view.js';
import {estimatedDeparture,projectedWork,formatClock,reviewedTotals} from './home-forecast.js';
const $=id=>document.getElementById(id);
const localDate=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const localTime=()=>new Date().toTimeString().slice(0,5);
const months=['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
const pretty=date=>new Date(`${date}T12:00:00Z`).toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
const space=()=>$('sandbox').checked?'fictif':'personnel';
const newId=()=>crypto.randomUUID();
const option=(value,label)=>{const el=document.createElement('option');el.value=value;el.textContent=label;return el;};
function message(error){$('message').textContent=error?.message||error||'';}
function row(name,value){const el=document.createElement('div');el.className='data-row';const left=document.createElement('span'),right=document.createElement('strong');left.textContent=name;right.textContent=value;el.append(left,right);return el;}
let quickPunch=false;
let db,records={days:[],audit:[],absences:[],meta:[],grants:[],exceptional:[],imports:[]},day,context,epoch=0,tab='home',pickedDate='';
let calY,calM,bilanY,bilanM,bilanMode='month',pendingRestore=null,editingAbsence=null;
const startToday=localDate()<START?START:localDate();
$('date').value=startToday;pickedDate=startToday;
[calY,calM]=startToday.split('-').map(Number);[bilanY,bilanM]=[calY,calM];
function lookup(date){return records.days.find(d=>d.date===date)||{date,times:[],version:0,dayType:'full'};}
function periodMove(year,month,offset){let y=year,m=month+offset;while(m<1){m+=12;y--;}while(m>12){m-=12;y++;}if(y<2026||(y===2026&&m<9))return null;return [y,m];}
function showTab(name){tab=name;for(const [id,key] of [['homePanel','home'],['calendarPanel','calendar'],['bilansPanel','bilans'],['settingsPanel','settings']])$(id).hidden=key!==name;
 for(const button of document.querySelectorAll('.nav-btn')){const active=button.dataset.tab===name;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');}
 window.scrollTo({top:0,behavior:'auto'});
}
async function confirmation(title,text){$('confirmTitle').textContent=title;$('confirmText').textContent=text;$('confirm').returnValue='cancel';$('confirm').showModal();return new Promise(resolve=>$('confirm').addEventListener('close',()=>resolve($('confirm').returnValue==='ok'),{once:true}));}
function addLines(container,items){container.replaceChildren(...items.map(([name,value])=>row(name,value)));}
function renderForecastHome(result,needsReview){
 const selected=$('date').value, now=localDate(), contextToday=selected===now;
 const complete=!needsReview&&context.isWorking&&isComplete(day.times.length,context.mode)&&result.work!==null;
 const forecastAllowed=!needsReview&&!context.uncertain&&context.isWorking&&day.times.length>0&&(complete||contextToday);
 const currentMin=Number(localTime().slice(0,2))*60+Number(localTime().slice(3,5));
 const estimated=forecastAllowed?estimatedDeparture(day.times,context.mode,context.target):null;
 const projected=forecastAllowed?(complete?result.work:projectedWork(day.times,context.mode,currentMin)):null;
 const simulatedDelta=projected===null?null:projected-context.target;
 const baseYear=summaryHours(records.days,records.absences,`${selected.slice(0,4)}-01-01`,selected).delta;
 const weekday=(new Date(selected+'T12:00:00Z').getUTCDay()+6)%7,monday=dateStep(selected,-weekday);
 const baseWeek=summaryHours(records.days,records.absences,monday<START?START:monday,selected).delta;
 const projectedExtra=!complete&&simulatedDelta!==null?simulatedDelta:0;
 $('departTitle').textContent=complete?'Départ enregistré':'Heure de départ estimée';
 $('estimatedDeparture').textContent=formatClock(estimated);
 const forecastNotice=needsReview?'Pointages à régulariser avant tout calcul.':!context.isWorking?'Aucun pointage attendu sur cette journée.':!day.times.length?'Disponible après le premier pointage.':complete?'Journée terminée · '+duration(result.work)+' travaillées.':!contextToday?'Projection disponible uniquement pour la journée actuelle.':context.mode==='half'?'Estimation pour une demi-journée de 3 h 48.':day.times.length<3?'Prévision avec 45 minutes de pause, ajustée après la reprise.':'Estimation recalculée avec la pause réelle.';
 let extra='';
 if(!complete&&contextToday&&day.times.length>=3&&estimated!==null&&currentMin>=estimated)extra=` Objectif atteint depuis ${duration(currentMin-estimated)}.`;
 $('estimateNotice').textContent=forecastNotice+extra;
 $('forecastDelta').textContent=duration(simulatedDelta,true);
 // Soldes affichés en permanence ; la journée en cours y est intégrée « si départ maintenant ».
 $('forecastWeek').textContent=duration(baseWeek+projectedExtra,true);
 $('forecastAnnual').textContent=duration(baseYear+projectedExtra,true);
 for(const kind of ['CP','RTT']){
  const grants=rightsLedger(records.grants,records.absences,now,'9999-12-31').filter(g=>g.kind===kind&&g.status==='confirmed'&&g.active);
  const field=$(kind==='CP'?'remainingCP':'remainingRTT');
  field.textContent=!grants.length?'—':grants.length>1?'Voir droits':`${grants[0].available.toLocaleString('fr-FR')} j`;
 }
 const recup=recupLedger(records.exceptional,records.absences,now),showRecup=Boolean(recup.earned||recup.taken||recup.reserved);
 $('remainingRecupLabel').hidden=$('remainingRecup').hidden=!showRecup;$('remainingRecup').textContent=`${recup.available.toLocaleString('fr-FR')} j`;
 $('punchStatus').textContent=$('state').textContent;
 const base=context.half?['Arrivée','Départ']:['Arrivée matin','Départ midi','Reprise après-midi','Départ soir'],n=day.times.length;
 // Après le départ, une case « Retour » permet de rouvrir une période (réunion du soir, rendez-vous…).
 const slots=Math.min(maxPunches(context.mode),Math.max(base.length,n%2?n+1:n+(n>=base.length?1:0)));
 const titles=Array.from({length:slots},(_,i)=>i<base.length?base[i]:punchLabel(i,context.mode));
 const grid=$('punchGrid');
 grid.replaceChildren(...titles.map((title,i)=>{
  const btn=document.createElement('button');btn.type='button';btn.className='punch-slot';
  const done=Boolean(day.times[i]);btn.classList.toggle('recorded',done);
  const active=!done&&i===day.times.length&&context.isWorking&&!context.incompatible&&!needsReview;
  btn.classList.toggle('next',active&&!isComplete(n,context.mode));btn.classList.toggle('optional',active&&isComplete(n,context.mode));btn.disabled=!active;
  const label=document.createElement('span');label.textContent=title;
  const value=document.createElement('strong');value.textContent=done?day.times[i]:active?(isComplete(n,context.mode)?'Si tu reviens':'Pointer'):'En attente';
  btn.append(label,value);
  btn.addEventListener('click',()=>{
   if(selected!==localDate()){
    message('Pour renseigner une journée passée ou future, utilise la saisie manuelle dans « Options et fiche détaillée ».');
    $('homeAdvanced').open=true;$('time').focus();return;
   }
   $('time').value=localTime(); // Capture à la minute au clic.
   quickPunch=true;$('punch').requestSubmit();
  });return btn;
 }));
}
function renderHome(){
 day=lookup($('date').value);context=dayContext(day.date,day,records.absences);
 const labels=context.half?HALF_LABELS:LABELS;
 const canPunch=context.isWorking && !context.incompatible && day.times.length<maxPunches(context.mode);
 $('dayType').value=context.half?'half':'full';$('dayType').disabled=Boolean(context.off||context.confirmed.length||context.calendarHalf);
 const needsReview=context.incompatible||Boolean(day.historyIssues?.length);
 const result=reviewedTotals(day,context);
 const status=needsReview?'À VÉRIFIER':context.off?context.off:context.absent?(context.asa.length===2?'ASA':'Absence'):isComplete(day.times.length,context.mode)?'TERMINÉE':day.times.length?'EN COURS':'À COMMENCER';
 $('state').textContent=status;renderForecastHome(result,needsReview);$('work').textContent=duration(result.work);$('delta').textContent=context.uncertain?'—':duration(result.delta,true);
 $('objective').textContent=`Objectif : ${duration(context.target)}`;
 let notice=[];if(context.half)notice.push('Demi-journée de travail'+(context.workPart?' · '+PARTS[context.workPart]:''));
 if(day.historyIssues?.length)notice.push('Historique Excel : '+day.historyIssues.join(' ; '));
 if(context.incompatible)notice.push('Anciens pointages à vérifier par une correction auditée ; aucun horaire supprimé');
 if(context.absent&&!context.uncertain)notice.push((context.asa.length===2?'ASA':'Absence')+' : objectif neutralisé');
 if(!context.absent&&context.asa.length)notice.push(`ASA ${context.asa[0]==='AM'?'le matin':'l’après-midi'} : objectif réduit à la demi-journée`);
 if(context.uncertain)notice.push('Autre absence : règle RH de neutralisation à déterminer ; écart non calculé');
 if(context.off)notice.push('Jour non ouvré : pointage exceptionnel non disponible dans le module 2');
 if(context.planned.length)notice.push('Absence prévue à confirmer (aucun débit définitif)');
 if(context.all.length)notice.push(context.all.map(x=>`${x.label} (${PARTS[x.part]} · ${x.status==='planned'?'prévue':'réalisée'})`).join(' ; '));
 $('dayNotice').textContent=notice.join(' · ')||'Les résultats deviennent définitifs lorsque tous les pointages sont présents.';
 renderPending();renderPlace();
 $('timeline').replaceChildren(...(context.incompatible&&day.times.length>2?LABELS:Array.from({length:Math.max(labels.length,day.times.length)},(_,i)=>punchLabel(i,context.mode))).map((label,i)=>{const li=document.createElement('li');if(day.times[i])li.className='done';const title=document.createElement('span');title.textContent=`0${i+1} · ${label}`;const time=document.createElement('strong');time.textContent=day.times[i]||'—';li.append(title,time);return li;}));
 $('punchButton').disabled=!canPunch;$('punchButton').textContent=context.incompatible?'Corriger les anciens pointages':!context.isWorking?'Pointage non disponible':!canPunch?'Journée complète':`Confirmer : ${punchLabel(day.times.length,context.mode).toLowerCase()}`;
 $('edit').disabled=!day.times.length;
 $('pauseDisplay').textContent=context.half?'Demi-journée : arrivée et départ, sans pause déduite':`Pause réelle : ${duration(result.pause)}`;
 $('alert').hidden=result.pause===null||result.pause>=45;
 $('alert').textContent=result.pause===null?'':`Pause de ${result.pause} min : inférieure à 45 min. Seule la pause réelle est déduite.`;
 const audits=records.audit.filter(a=>a.date===day.date).sort((a,b)=>b.id-a.id);
 $('audit').replaceChildren(...audits.map(a=>{const p=document.createElement('p');
  const type=auditDescription(a);
  p.textContent=`${new Date(a.at).toLocaleString('fr-FR')} · ${a.type} · ${type}${a.reason?' · Motif : '+a.reason:''}`;return p;
 }));
}
let placePeriod='FULL',placeDate='';
function renderPlace(){
 const place=day.place||null,locked=Boolean(context.off||context.leaveAbsent);
 if(placeDate!==day.date){placeDate=day.date;placePeriod=context.half&&context.workPart?context.workPart:'FULL';}
 $('placeStatus').textContent=locked?(context.off?'Jour non ouvré':'Absence'):placeSummary(place)+(context.asa.length?' · objectif ajusté':'');
 for(const b of $('placePeriods').querySelectorAll('button')){const on=b.dataset.period===placePeriod;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));b.disabled=locked;}
 const current=placePeriod==='FULL'?(place?.AM&&place.AM===place.PM?place.AM:null):place?.[placePeriod]||null;
 $('placeChoices').replaceChildren(...[...Object.entries(PLACES),[null,'Effacer']].map(([code,label])=>{
  const b=document.createElement('button');b.type='button';b.textContent=label;b.className=code?'place-chip':'place-chip clear';
  const on=code!==null&&code===current;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));
  b.disabled=locked||(code===null&&!(placePeriod==='FULL'?place?.AM||place?.PM:place?.[placePeriod]));
  b.onclick=async()=>{const target=day;try{await setPlace(db,target.date,applyPlace(target.place,placePeriod,code),target.version||0);message('');await refresh();}catch(e){message(e);}};
  return b;}));
}
$('placePeriods').onclick=e=>{const b=e.target.closest('button[data-period]');if(!b||b.disabled)return;placePeriod=b.dataset.period;renderPlace();};
function renderPending(){
 const now=localDate(),tasks=[];
 for(const d of records.days){if(d.date>=now||(!d.times.length&&!d.historyKnownHours?.some(Boolean)&&!d.historyIssues?.length))continue;const c=dayContext(d.date,d,records.absences);if(c.isWorking&&(c.incompatible||!isComplete(d.times.length,c.mode)||d.historyIssues?.length))tasks.push({date:d.date,text:`${d.date} · Pointages incomplets`});}
 for(const a of records.absences){if(a.status==='planned'&&a.start<now)tasks.push({date:a.start,text:`${a.start} · Absence prévue à confirmer (${KINDS[a.kind]})`});
 if(a.status==='confirmed'&&a.kind==='AUTRE')tasks.push({date:a.start,text:`${a.start} · Règle RH à préciser (${a.label})`});}
 for(const m of recupLedger(records.exceptional,records.absences,now).open)tasks.push({date:m.date,text:`${m.date} · Récupération de ${m.remaining.toLocaleString('fr-FR')} j à prendre avant le ${m.overdue?m.limit+' (délai de 2 semaines dépassé, 4 max avec accord)':m.deadline}`});
 if(v05?.renderBackupReminder() && records.days.length)tasks.push({date:now,tab:'backup',text:'Sauvegarde à faire (rappel hebdomadaire) : Envoyer la sauvegarde'});
 for(const issue of rightsIssues(records.grants,records.absences).slice(0,4))tasks.push({date:now,text:'Droits CP/RTT : '+issue});
 tasks.sort((a,b)=>a.date.localeCompare(b.date));$('pendingCard').hidden=!tasks.length;
 $('pendingCount').textContent=tasks.length+' élément(s)';
 $('pendingList').replaceChildren(...tasks.map(task=>{const button=document.createElement('button');button.className='secondary wide';button.textContent=task.text+' →';button.onclick=task.tab==='backup'?()=>{showTab('settings');$('settingSection').value='backup';switchSettings('backup');}:()=>{[calY,calM]=task.date.split('-').map(Number);pickedDate=task.date;renderCalendar();showTab('calendar');};return button;}));
}
function dayStatus(date){const d=lookup(date),c=dayContext(date,d,records.absences);if(c.off)return {name:c.off,kind:'off'};
 if(c.absent)return {name:c.asa.length===2?'ASA':c.asa.length?'Absence et ASA':'Absence confirmée',kind:'confirmed'};
 if(c.incompatible)return {name:'Anciens pointages à vérifier',kind:'incomplete'};
 if(d.times.length||d.historyKnownHours?.some(Boolean)||d.historyIssues?.length){const complete=isComplete(d.times.length,c.mode)&&!d.historyIssues?.length;return {name:(complete?'Journée terminée':'Pointages incomplets')+(c.planned.length?' · Absence prévue à confirmer':''),kind:complete?(c.planned.length?'planned':'complete'):'incomplete'};}
 if(c.confirmed.length)return {name:'Demi-journée d’absence confirmée',kind:'confirmed'};
 if(c.planned.length)return {name:'Absence prévue',kind:'planned'};
 return {name:'Aucun pointage',kind:''};
}
function renderCalendar(){
 $('calLabel').textContent=`${months[calM-1][0].toUpperCase()}${months[calM-1].slice(1)} ${calY}`;
 $('calPrev').disabled=calY===2026&&calM===9;
 const firstDays=['L','M','M','J','V','S','D'].map(t=>{const e=document.createElement('div');e.className='weekday';e.textContent=t;return e;});
 const {offset,dates}=monthMatrix(calY,calM);
 const blank=Array.from({length:offset},()=>{const e=document.createElement('div');e.className='day-cell empty';return e;});
 const buttons=dates.map(date=>{const state=dayStatus(date),btn=document.createElement('button');btn.type='button';btn.className=`day-cell ${state.kind==='off'?'off':''} ${date===pickedDate?'selected':''} ${date>localDate()?'future':''}`;
 const n=document.createElement('strong');n.textContent=String(Number(date.slice(8)));const dot=document.createElement('span');dot.className=`dot ${state.kind}`;
 const small=document.createElement('small');small.textContent=state.kind==='complete'?'Terminé':state.kind==='incomplete'?'À revoir':state.kind==='planned'?'Prévu':state.kind==='confirmed'?'Absence':'';
 btn.append(n,dot,small);btn.title=`${pretty(date)} · ${state.name}`;btn.setAttribute('aria-label',btn.title);
 btn.onclick=()=>{pickedDate=date;renderCalendar();};return btn;});
 $('calendarGrid').replaceChildren(...firstDays,...blank,...buttons);
 const picked=lookup(pickedDate),c=dayContext(pickedDate,picked,records.absences),state=dayStatus(pickedDate),t=reviewedTotals(picked,c);
 $('pickedDate').textContent=pretty(pickedDate);$('pickedStatus').textContent=state.name;
 $('pickedKind').textContent=[c.half?'Demi-journée de travail'+(c.workPart?' · '+PARTS[c.workPart]:''):c.absent?(c.asa.length===2?'Journée ASA':'Journée d’absence'):c.off?'Jour non ouvré':'Journée entière',...c.all.map(x=>`${x.label} (${x.status==='planned'?'prévue':'réalisée'} · ${PARTS[x.part]})`)].join(' · ');
 addLines($('pickedNumbers'),[['Lieu',placeSummary(picked.place)],['Pointages',picked.times.join(' / ')||'Aucun'],['Objectif',duration(c.target)],['Temps travaillé',duration(t.work)],['Écart',c.uncertain?'À déterminer (règle RH)':duration(t.delta,true)]]);
 const start=`${calY}-${String(calM).padStart(2,'0')}-01`,end=`${calY}-${String(calM).padStart(2,'0')}-31`;
 const selected=records.absences.filter(a=>a.status!=='cancelled'&&a.start<=end&&a.end>=start);
 $('absencesList').replaceChildren(...(selected.length?selected.map(a=>absenceElement(a)): [Object.assign(document.createElement('p'),{textContent:'Aucune absence prévue ou confirmée sur ce mois.',className:'muted'})]));
}
function absenceElement(a){
 const el=document.createElement('div');el.className='absence-item';const name=document.createElement('strong');name.textContent=`${KINDS[a.kind]}${a.kind==='AUTRE'?' · '+a.label:''} · ${STATUSES[a.status]}`;
 const p=document.createElement('p');p.className='muted';p.textContent=`Du ${a.start} au ${a.end} · ${countAbsence(a).toLocaleString('fr-FR')} jour(s) ouvré(s) · ${a.startPart===a.endPart?PARTS[a.startPart]:`Début ${PARTS[a.startPart]}, fin ${PARTS[a.endPart]}`}`;
 el.append(name,p);
 const actions=document.createElement('div');actions.className='absence-actions';
 if(['CP','RTT'].includes(a.kind) && a.status!=='cancelled'){
  const choice=document.createElement('select');choice.className='vintage-choice';choice.dataset.absence=a.id;
  choice.append(option('','Millésime non affecté'),...records.grants.filter(g=>g.kind===a.kind&&g.status==='confirmed').map(g=>option(String(g.vintage),`${a.kind} ${g.vintage} · RH confirmé`)));
  choice.value=a.vintage?String(a.vintage):'';choice.onchange=async()=>{try{
   const vintage=choice.value?Number(choice.value):undefined;
   if(!await confirmation('Affecter le millésime',`Affecter ${a.kind} du ${a.start} au millésime ${vintage||'non renseigné'} ? Aucune attribution implicite.`)){choice.value=a.vintage?String(a.vintage):'';return;}
   await putAbsence(db,{...a,vintage},a.version);await refresh();message('Millésime affecté.');
  }catch(err){message(err);await refresh().catch(()=>{});}};actions.append(choice);
 }
 if(a.status==='planned'){
  const editBtn=document.createElement('button');editBtn.className='secondary';editBtn.textContent='Modifier';editBtn.onclick=()=>openAbsence(a);actions.append(editBtn);
  const confirmBtn=document.createElement('button');confirmBtn.textContent='Confirmer comme réalisée';confirmBtn.onclick=()=>setAbsenceStatus(a,'confirmed');actions.append(confirmBtn);
 }
 const cancel=document.createElement('button');cancel.className='secondary';cancel.textContent='Annuler';cancel.onclick=()=>setAbsenceStatus(a,'cancelled');actions.append(cancel);
 el.append(actions);return el;
}
async function setAbsenceStatus(a,status){try{
 const name=status==='confirmed'?'confirmer comme réalisée':'annuler';
 if(!await confirmation(`Confirmer l’action`, `Souhaites-tu ${name} cette absence (${a.start} au ${a.end}) ? Le passage en « réalisée » est une décision explicite, jamais automatique.`))return;
 const picked=$('absencesList').querySelector(`select[data-absence="${a.id}"]`)?.value;
 const vintage=picked?Number(picked):a.vintage;
 if(status==='confirmed'&&['CP','RTT'].includes(a.kind)&&!vintage){
  if(!await confirmation('Millésime non affecté',`Ce congé sera confirmé mais ne pourra pas être imputé à un millésime RH avant affectation. Continuer ?`))return;
 }
 await putAbsence(db,{...a,status,vintage},a.version);message(`Absence ${status==='confirmed'?'confirmée':'annulée'}.`);await refresh();
 }catch(e){message(e);await refresh().catch(()=>{});}}
function periodDates(y,m,mode){return [mode==='year'?`${y}-01-01`:`${y}-${String(m).padStart(2,'0')}-01`,mode==='year'?`${y}-12-31`:`${y}-${String(m).padStart(2,'0')}-31`];}
function renderBilans(){
 bilanMode=$('bilanMode').value;const [start,end]=periodDates(bilanY,bilanM,bilanMode);
 $('bilanLabel').textContent=bilanMode==='year'?`Année ${bilanY}`:`${months[bilanM-1][0].toUpperCase()+months[bilanM-1].slice(1)} ${bilanY}`;
 $('bilanPrev').disabled=bilanY===2026&&(bilanMode==='year'||bilanM===9);
 const rows=[];
 if($('bilanTab').value==='hours'){
  const current=summaryHours(records.days,records.absences,start,end);const annualStart=`${bilanY}-01-01`,ann=summaryHours(records.days,records.absences,annualStart,end);
  rows.push(['Temps travaillé (terminé)',duration(current.total)],['Écart de la période',duration(current.delta,true)],['Solde annuel cumulé',duration(ann.delta,true)],['Journées de travail terminées',String(current.completed)],['Dont objectif provisoire (absence prévue)',String(current.provisional)],['Journées avec pointages incomplets',String(current.incomplete)],['Journées à règle RH indéterminée',String(current.uncertain)]);
  if(ann.provisional)rows.push(['Objectifs provisoires dans le cumul annuel',String(ann.provisional)]);
  if(current.incomplete||current.uncertain||current.provisional||ann.incomplete||ann.uncertain||ann.provisional)rows.push(['Fiabilité du bilan','PROVISOIRE — absences à confirmer / journées à régulariser / règles RH']);
 }else if($('bilanTab').value==='leave'){
  const leave=summaryLeave(records.absences,start,end);
  for(const [key,label] of [['CP','Congés payés'],['RTT','RTT'],['MALADIE','Arrêts maladie'],['RECUP','Récupérations'],['AUTRE','Autres absences']]){
   rows.push([`${label} · réalisés`,`${leave[key].confirmed.toLocaleString('fr-FR')} j`],[`${label} · prévus`,`${leave[key].planned.toLocaleString('fr-FR')} j`]);
  }
  const year=Number(end.slice(0,4)),sick=sickDays(records.absences,year),frac=fractionDays(records.absences,year);
  if(sick)rows.push([`Maladie ${year} · réduction RTT estimée`,`${rttSickReduction(records.absences,year)} j (${sick.toLocaleString('fr-FR')} j d’arrêt ; 1 RTT par ${SICK_QUOTIENT.toLocaleString('fr-FR',{maximumFractionDigits:2})} j)`]);
  rows.push([`Fractionnement ${year}`,`${frac.bonus} j acquis (${frac.taken.toLocaleString('fr-FR')} j de CP hors mai-octobre ; 5 j → 1, 8 j → 2)`]);
  const ledger=rightsLedger(records.grants,records.absences,end);
  if(!ledger.length)rows.push(['Droits disponibles','Non calculés — attributions RH à renseigner']);
  else for(const g of ledger){rows.push([`${g.kind} ${g.vintage} · attribution (${g.status==='confirmed'?'RH confirmée':'provisoire'})`,`${g.amount.toLocaleString('fr-FR')} j`],[`${g.kind} ${g.vintage} · réalisés / réservés`,`${g.used.toLocaleString('fr-FR')} / ${g.reserved.toLocaleString('fr-FR')} j`],[`${g.kind} ${g.vintage} · disponible`,g.available===null?'Non calculé — attribution provisoire':`${g.available.toLocaleString('fr-FR')} j${g.expired?' · EXPIRÉ':''}`]);}
  const issues=rightsIssues(records.grants,records.absences);if(issues.length)rows.push(['Droits à vérifier',`${issues.length} anomalie(s) · détails dans Paramètres`]);
 }else if($('bilanTab').value==='places'){
  const places=countPlaces(records.days,records.absences,start,end),fr=n=>n.toLocaleString('fr-FR'),plural=(n,w)=>`${n} ${w}${n>1?'s':''}`;
  let declared=0;
  for(const [code,label] of Object.entries(PLACES)){const p=places[code];if(!p.total)continue;declared+=p.total;rows.push([label,`${plural(p.full,'journée')} · ${plural(p.half,'demi-journée')} · ${fr(p.total)} j`]);}
  rows.push(declared?['Total renseigné',`${fr(declared)} j`]:['Type de journée','Aucun lieu renseigné sur la période']);
 }else {const ex=exceptionalTotals(records.exceptional,start,end);const rc=recupLedger(records.exceptional,records.absences,localDate());rows.push(['Récupérations acquises (week-end / férié validés)',`${rc.earned.toLocaleString('fr-FR')} j`],['Récupérations en attente de validation',`${rc.pending.toLocaleString('fr-FR')} j`],['Récupérations prises / prévues',`${rc.taken.toLocaleString('fr-FR')} / ${rc.reserved.toLocaleString('fr-FR')} j`],['Récupérations restantes',`${rc.available.toLocaleString('fr-FR')} j`]);rows.push(['À faire valider',duration(ex.pending)],['Validées',duration(ex.validated)],['Total déclaré',duration(ex.pending+ex.validated)],['Intégration au solde horaire','Aucune · traitement administratif distinct']);}
 addLines($('bilanResult'),rows);
 $('exceptionalCard').hidden=$('bilanTab').value!=='exceptional';
 const details=[];
 if($('bilanTab').value==='hours') {
  for(const d of records.days.filter(d=>d.date>=start&&d.date<=end&&(d.times.length||d.historyKnownHours?.some(Boolean)||d.historyIssues?.length)).sort((a,b)=>a.date.localeCompare(b.date))){const c=dayContext(d.date,d,records.absences),t=c.incompatible||d.historyIssues?.length?null:totals(d.times,c.mode);details.push([d.date,c.incompatible||d.historyIssues?.length?'À revoir':t.work===null?'Incomplète':`${duration(t.work)} · ${duration(t.delta,true)}`]);}
  if(!details.length)details.push(['Journées','Aucun pointage sur la période']);
 } else if($('bilanTab').value==='leave'){for(const a of records.absences.filter(a=>a.status!=='cancelled'&&a.start<=end&&a.end>=start))details.push([`${a.start} · ${KINDS[a.kind]}`,`${countAbsence(a)} j · ${a.status==='confirmed'?'réalisé':'prévu'} · millésime ${a.vintage||'non affecté'}`]);if(!details.length)details.push(['Absences','Aucune']);}
 else if($('bilanTab').value==='places'){for(const d of records.days.filter(d=>d.place&&d.date>=start&&d.date<=end).sort((a,b)=>a.date.localeCompare(b.date)))details.push([d.date,placeSummary(d.place)]);if(!details.length)details.push(['Journées','Aucun lieu renseigné']);}
 else for(const x of records.exceptional.filter(x=>x.date>=start&&x.date<=end))details.push([x.date,`${duration(x.minutes)} · ${x.status==='validated'?'validées':'à faire valider'}`]);
 if($('bilanTab').value==='exceptional'&&!details.length)details.push(['Déclarations','Aucune']);
 addLines($('bilanDetails'),details);

}
async function storage(){const durable=await navigator.storage?.persisted?.();$('storage').textContent=durable?'Conservation durable accordée par le navigateur.':'IndexedDB actif · conservation durable non garantie par le navigateur.';}
async function refresh(){if(!db)return;const active=db,token=epoch;const next=await readAll(active);if(active!==db||token!==epoch)return;records=next;renderHome();renderCalendar();renderBilans();v05.render();}
async function connect(){
 const token=++epoch;$('backupVerified').disabled=true;$('punchButton').disabled=true;$('edit').disabled=true;$('restoreButton').disabled=true;
 const next=await openStore($('sandbox').checked?'cab-horaires-fictif-v1':'cab-horaires-v1');
 if(token!==epoch){next.close();return;}
 db?.close();db=next;db.onversionchange=()=>{db.close();message('Base de données modifiée dans un autre onglet : rechargez la page pour continuer.');};
 $('mode').textContent=space()==='fictif'?'ESPACE FICTIF · Essais isolés':'ESPACE PERSONNEL · Données locales';$('time').value=localTime();$('restoreFile').value='';pendingRestore=null;$('restorePreview').textContent='Aucun fichier sélectionné.';
 await refresh();try{if(!(await navigator.storage?.persisted?.()))await navigator.storage?.persist?.();}catch{}await storage();
}
for(const button of document.querySelectorAll('.nav-btn'))button.onclick=()=>{message('');showTab(button.dataset.tab);};
function switchSettings(group){
 for(const section of document.querySelectorAll('[data-setting-group]'))section.hidden=section.dataset.settingGroup!==group;
}
$('settingSection').onchange=()=>switchSettings($('settingSection').value);
$('configStorage').onclick=async()=>{await storage();message($('storage').textContent);};
switchSettings($('settingSection').value);
$('sandbox').onchange=()=>connect().catch(message);
$('date').onchange=()=>{message('');$('time').value=localTime();try{validate($('date').value,[]);renderHome();}catch(e){message(e);}};
$('punch').onsubmit=async e=>{e.preventDefault();try{
 const snapshot=structuredClone(day),database=db,time=$('time').value,ctx=dayContext(snapshot.date,snapshot,records.absences);
 if(!ctx.isWorking)throw Error('Cette journée n’est pas ouverte au pointage.');
 if(snapshot.times.length>=maxPunches(ctx.mode))throw Error('Nombre maximal de pointages atteint : utilise la correction.');
 validate(snapshot.date,[...snapshot.times,time]);
 const label=punchLabel(snapshot.times.length,ctx.mode);
 const quick=quickPunch;quickPunch=false;
 if(!quick&&!await confirmation(label,`${snapshot.date} à ${time}. Enregistrer ce pointage ?`))return;
 await save(database,snapshot.date,[...snapshot.times,time],null,snapshot.version);
 message('');await refresh();
 showUndo(`${label} · ${time} enregistré`,async()=>{await save(database,snapshot.date,snapshot.times,'Annulation immédiate du pointage',snapshot.version+1);await refresh();message('Pointage annulé (inscrit au journal).');});
 }catch(err){quickPunch=false;message(err);await refresh().catch(()=>{});}};
let undoTimer=null,undoAction=null;
function showUndo(text,action){clearTimeout(undoTimer);undoAction=action;$('undoText').textContent=text;$('undoToast').hidden=false;undoTimer=setTimeout(()=>{$('undoToast').hidden=true;undoAction=null;},10000);}
$('undoButton').onclick=async()=>{const action=undoAction;undoAction=null;clearTimeout(undoTimer);$('undoToast').hidden=true;if(action)try{await action();}catch(err){message(err);await refresh().catch(()=>{});}};
let typeConversion=null;
$('dayType').onchange=async()=>{
 const desired=$('dayType').value,old=structuredClone(day);
 try{
  const modeBefore=dayContext(old.date,old,records.absences).mode;
  if(desired===modeBefore){renderHome();return;}
  if(!old.times.length){
   if(!await confirmation('Changer le type de journée',`Passer le ${old.date} en ${desired==='half'?'demi-journée de 3 h 48':'journée entière de 7 h 36'} ?`)){renderHome();return;}
   await changeDayType(db,old.date,desired,old.version);message('Type de journée mis à jour.');await refresh();return;
  }
  // Ne jamais effacer les horaires déjà saisis : le formulaire demande la réinterprétation exacte.
  typeConversion={old,desired,db};
  const when=old.workPart||(old.times.length>1&&old.times.at(-1)<='13:30'?'AM':'PM');
  $('typeWorkPart').value=when;
  $('typePartLabel').hidden=desired!=='half';
  const original=old.times.join(' / ');
  $('typePreview').textContent=`${old.date} · ${desired==='half'?'Demi-journée : objectif 3 h 48':'Journée entière : objectif 7 h 36'}\nHoraires actuels (${old.dayType||old.punchMode||'full'}) : ${original}. Vérifiez les horaires réels avant de confirmer.`;
  const labels=desired==='half'?HALF_LABELS:LABELS;
  const times=desired==='half'?[old.times[0]||'',old.times.at(-1)||'']:[old.times[0]||'',old.times.length===4?old.times[1]:'',old.times.length===4?old.times[2]:'',old.times.at(-1)||''];
  $('typeConvertTimes').replaceChildren(...labels.map((label,i)=>{
   const element=document.createElement('label');element.textContent=label;
   const input=document.createElement('input');input.type='time';input.required=true;input.step=60;input.value=times[i];element.append(input);return element;
  }));
  $('typeReason').value='Correction du type de journée importée';
  $('typeError').hidden=true;$('typeDialog').showModal();
 }catch(e){message(e);renderHome();}
};
$('typeCancel').onclick=()=>{$('typeDialog').close();typeConversion=null;renderHome();};
$('typeDialog').addEventListener('close',()=>{if(typeConversion){typeConversion=null;renderHome();}});
$('typeForm').onsubmit=async e=>{e.preventDefault();try{
 if(!typeConversion)throw Error('Aucune conversion à enregistrer.');
 const {old,desired,db:database}=typeConversion;
 const times=[...$('typeConvertTimes').querySelectorAll('input')].map(input=>input.value);
 if(times.some(v=>!v))throw Error('Tous les horaires du nouveau mode doivent être renseignés.');
 validate(old.date,times);
 const workPart=desired==='half'?$('typeWorkPart').value:null;
 const reason=$('typeReason').value.trim();if(reason.length<3)throw Error('Motif de trois caractères minimum requis.');
 await changeDayType(database,old.date,desired,old.version,{times,workPart,reason});
 typeConversion=null;$('typeDialog').close();message('Journée convertie sans perte des anciens pointages : voir le journal des corrections.');await refresh();
 }catch(error){$('typeError').textContent=error.message;$('typeError').hidden=false;}
};
function showEditor(){
 const contextNow=dayContext(day.date,day,records.absences),labels=contextNow.incompatible&&day.times.length>2?[...HALF_LABELS,'Ancien pointage 3 à retirer','Ancien pointage 4 à retirer']:Array.from({length:Math.min(maxPunches(contextNow.mode),Math.max(requiredPunches(contextNow.mode),day.times.length+(isComplete(day.times.length,contextNow.mode)?2:day.times.length%2)))},(_,i)=>punchLabel(i,contextNow.mode));
 $('editor').querySelector('p').textContent=contextNow.incompatible?'Vérifiez l’arrivée et le départ réels dans les deux premières cases ; videz les éventuels anciens pointages suivants. Le journal conservera tous les anciens horaires et le motif.':'Horaires dans l’ordre, sans case vide entre deux heures. Tu peux retirer les derniers pointages.';
 $('editTimes').replaceChildren(...labels.map((label,i)=>{const l=document.createElement('label');l.textContent=label;const input=document.createElement('input');input.type='time';input.step=60;input.value=day.times[i]||'';l.append(input);return l;}));
 $('reason').value='';$('editError').textContent='';$('editor').showModal();
}
$('edit').onclick=showEditor;
$('cancelEdit').onclick=()=>$('editor').close();
$('correction').onsubmit=async e=>{e.preventDefault();try{
 const raw=[...$('editTimes').querySelectorAll('input')].map(i=>i.value);let gap=false;
 for(const v of raw){if(!v)gap=true;else if(gap)throw Error('Les heures doivent être consécutives, sans case vide.');}
 const times=raw.filter(Boolean),reason=$('reason').value.trim();if(reason.length<3)throw Error('Indique un motif de trois caractères minimum.');
 validate(day.date,times);if(JSON.stringify(times)===JSON.stringify(day.times)&&!dayContext(day.date,day,records.absences).incompatible)throw Error('Aucune modification à enregistrer.');
 const snapshot=structuredClone(day),database=db;
 if(!await confirmation('Confirmer la correction',`${snapshot.date} : ${snapshot.times.join(' / ')||'vide'} → ${times.join(' / ')||'vide'}. Motif : ${reason}`))return;
 await save(database,snapshot.date,times,reason,snapshot.version);$('editor').close();message('Correction enregistrée dans le journal.');await refresh();
 }catch(e){$('editError').textContent=e.message;}};
$('calPrev').onclick=()=>{const p=periodMove(calY,calM,-1);if(p){[calY,calM]=p;pickedDate=`${calY}-${String(calM).padStart(2,'0')}-01`;renderCalendar();}};
$('calNext').onclick=()=>{[calY,calM]=periodMove(calY,calM,1);pickedDate=`${calY}-${String(calM).padStart(2,'0')}-01`;renderCalendar();};
$('goDay').onclick=()=>{if(!pickedDate)return; $('date').value=pickedDate;$('time').value=localTime();renderHome();showTab('home');$('date').focus({preventScroll:true});};
$('bilanPrev').onclick=()=>{if(bilanMode==='year'){if(bilanY>2026)bilanY--;}else{const p=periodMove(bilanY,bilanM,-1);if(p)[bilanY,bilanM]=p;}renderBilans();};
$('bilanNext').onclick=()=>{if(bilanMode==='year')bilanY++;else[bilanY,bilanM]=periodMove(bilanY,bilanM,1);renderBilans();};
$('bilanMode').onchange=renderBilans;$('bilanTab').onchange=renderBilans;
function syncAbsenceForm(){
 const oldVintage=$('absVintage').value;const eligible=records.grants.filter(g=>g.kind===$('absKind').value&&g.status==='confirmed');
 $('absVintageLabel').hidden=!['CP','RTT'].includes($('absKind').value);
 $('absVintage').replaceChildren(option('','À affecter plus tard'),...eligible.map(g=>option(String(g.vintage),`${g.vintage} (RH confirmé)`)));
 if([...$('absVintage').options].some(o=>o.value===oldVintage))$('absVintage').value=oldVintage;
 $('otherLabel').hidden=$('absKind').value!=='AUTRE';$('absOther').required=$('absKind').value==='AUTRE';
 const single=$('absStart').value===$('absEnd').value;
 const s=$('absStartPart'),e=$('absEndPart'),prev=s.value,prevEnd=e.value;
 s.replaceChildren(option('FULL','Journée entière'),...(single?[option('AM','Matin'),option('PM','Après-midi')]:[option('PM','Après-midi')]));
 e.replaceChildren(option('FULL','Journée entière'),...(single?[]:[option('AM','Matin')]));
 if([...s.options].some(x=>x.value===prev))s.value=prev;
 if([...e.options].some(x=>x.value===prevEnd))e.value=prevEnd;
 $('lastDayLabel').hidden=single;
 try{const a=absenceValues();const count=countAbsence(a);$('absenceCount').textContent=`${count.toLocaleString('fr-FR')} jour(s) ouvré(s) concerné(s). Les droits restants ne sont pas vérifiés à ce stade.`;$('absenceError').textContent='';}
 catch(error){$('absenceCount').textContent='';$('absenceError').textContent=error.message;}
}
function absenceValues(){return {id:editingAbsence?.id||newId(),vintage:$('absVintage').value?Number($('absVintage').value):undefined,kind:$('absKind').value,label:$('absKind').value==='AUTRE'?$('absOther').value.trim():'',start:$('absStart').value,end:$('absEnd').value,startPart:$('absStartPart').value,endPart:$('absStart').value===$('absEnd').value?'FULL':$('absEndPart').value,status:'planned'};}
function openAbsence(a=null){
 editingAbsence=a;
 const selected=pickedDate>START?pickedDate:START;
 $('absenceDialog').querySelector('h2').textContent=a?'Modifier l’absence prévue':'Programmer une absence';
 $('absStart').value=a?.start||selected;$('absEnd').value=a?.end||selected;$('absKind').value=a?.kind||'CP';$('absOther').value=a?.label||'';$('absenceError').textContent='';syncAbsenceForm();
 $('absVintage').value=a?.vintage?String(a.vintage):'';$('absStartPart').value=a?.startPart||'FULL';$('absEndPart').value=a?.endPart||'FULL';syncAbsenceForm();$('absenceDialog').showModal();
}
$('newAbsence').onclick=()=>openAbsence();
for(const id of ['absStart','absEnd','absKind','absOther'])$(id).addEventListener('change',syncAbsenceForm);
for(const id of ['absStartPart','absEndPart'])$(id).addEventListener('change',()=>{try{$('absenceCount').textContent=`${countAbsence(absenceValues()).toLocaleString('fr-FR')} jour(s) ouvré(s) concerné(s).`; $('absenceError').textContent='';}catch(e){$('absenceError').textContent=e.message;}});
$('cancelAbsence').onclick=()=>$('absenceDialog').close();
$('absenceForm').onsubmit=async e=>{e.preventDefault();try{
 const a=absenceValues();validateAbsence(a);const count=countAbsence(a);
 if(!await confirmation('Programmer une absence',`${KINDS[a.kind]} du ${a.start} au ${a.end}, soit ${count.toLocaleString('fr-FR')} jour(s) ouvré(s). Statut : prévue (non confirmée). Enregistrer ?`))return;
 await putAbsence(db,a,editingAbsence?.version||0);$('absenceDialog').close();editingAbsence=null;message('Absence prévue enregistrée. Elle devra être confirmée lorsqu’elle sera réellement prise.');await refresh();
 }catch(e){$('absenceError').textContent=e.message;}};
$('persist').onclick=async()=>{try{const ok=await navigator.storage?.persist?.();await storage();message(ok?'Conservation durable accordée.':'Conservation durable non accordée : utiliser régulièrement les sauvegardes JSON.');}catch(e){message(e);}};
function downloadJSON(data){const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=`Suivi_Horaire_CAB_${localDate()}_${localTime().replace(':','')}_${space()}.json`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);}
$('shareBackup').onclick=async()=>{try{
 const data=await buildBackup(db,space()),name=`Suivi_Horaire_CAB_${localDate()}_${localTime().replace(':','')}_${space()}.json`;
 const file=new File([JSON.stringify(data,null,2)],name,{type:'application/json'});
 if(!navigator.canShare?.({files:[file]})){downloadJSON(data);v05.markBackupPending();message('Partage indisponible sur ce navigateur : fichier téléchargé. Vérifie sa présence puis confirme.');return;}
 await navigator.share({files:[file],title:'Sauvegarde CAB Suivi horaire'});
 await v05.recordBackup();message('Sauvegarde envoyée.');
}catch(e){if(e?.name==='AbortError')message('Envoi annulé : aucune sauvegarde enregistrée.');else message(e);}};
$('backup').onclick=async()=>{try{const data=await buildBackup(db,space());downloadJSON(data);v05.markBackupPending();message('Téléchargement de sauvegarde demandé. Vérifie la présence du fichier JSON avant toute restauration ou suppression.');}catch(e){message(e);}};
$('restoreFile').onchange=async()=>{
 $('restoreButton').disabled=true;pendingRestore=null;const f=$('restoreFile').files?.[0];if(!f){$('restorePreview').textContent='Aucun fichier sélectionné.';return;}
 try{
  if(f.size>20*1024*1024)throw Error('Fichier trop volumineux (20 Mo maximum).');
  const parsed=JSON.parse(await f.text());const safe=validateBackup(parsed,space());pendingRestore=safe;
  $('restorePreview').textContent=`Fichier vérifié : ${safe.days.length} journée(s), ${safe.audit.length} entrée(s) de journal, ${safe.absences.length} absence(s). Remplacement intégral de l’espace « ${space()} » si confirmé.`;
  $('restoreButton').disabled=false;
 }catch(e){$('restorePreview').textContent=`Restauration impossible : ${e.message}`;}
};
$('restoreButton').onclick=async()=>{try{
 if(!pendingRestore)throw Error('Sélectionne une sauvegarde valide.');
 if(!await confirmation('Dernière confirmation — RESTAURATION',`Les données actuelles de l’espace ${space()} seront remplacées par ${pendingRestore.days.length} journées et ${pendingRestore.absences.length} absences. Exporte d’abord une sauvegarde des données actuelles. Continuer ?`))return;
 await restoreBackup(db,pendingRestore,space());pendingRestore=null;$('restoreButton').disabled=true;$('restoreFile').value='';$('restorePreview').textContent='Restauration effectuée avec succès.';
 message('Restauration atomique terminée.');await refresh();
 }catch(e){message(e);}};
const v05=installV05({$,getDB:()=>db,getRecords:()=>records,refresh,confirmation,message,space,localDate,newId});
window.addEventListener('focus',()=>{if(db)refresh().catch(message);});
setInterval(()=>{if(db&&tab==='home'&&$('date').value===localDate())renderHome();},60000);
async function start(){
 try{
  if(sessionStorage.getItem('cab-module2-migration-ack')!=='yes' && typeof indexedDB.databases==='function'){
   let list=[];try{list=await indexedDB.databases();}catch{ /* Le navigateur peut refuser l’énumération ; l’ouverture reste possible. */ }
   if(list.some(d=>['cab-horaires-v1','cab-horaires-fictif-v1'].includes(d.name)&&d.version===1)){
    location.replace('./preparation.html');return;
   }
  }
  await connect();
 }catch(e){message('Stockage indisponible : '+e.message);$('storage').textContent='Échec IndexedDB. Aucun pointage possible.';}
}
start();
async function offlineStatus(){
 const status=$('offlineStatus');
 if(!('serviceWorker' in navigator)||!window.isSecureContext){status.textContent='Hors connexion non prêt : ouvrir depuis HTTPS (ou localhost sur PC).';return;}
 try{
  const registration=await navigator.serviceWorker.register('./sw.js');
  const update=()=>{
   status.textContent=registration.waiting?'Mise à jour prête : terminer les saisies puis fermer toutes les fenêtres CAB et rouvrir.':navigator.serviceWorker.controller?'Application disponible hors connexion après mise en cache. Tester le mode avion avant utilisation.':'Préparation hors connexion en cours : garder cette page ouverte puis la rouvrir.';
  };
  update();registration.addEventListener('updatefound',()=>registration.installing?.addEventListener('statechange',update));
  navigator.serviceWorker.addEventListener('controllerchange',update);
 }catch{status.textContent='Hors connexion non prêt : mise en cache impossible. Réessayer avec une connexion et HTTPS.';}
}
offlineStatus();

