import {validate,totals,isComplete} from './core.js';
import {validateAbsence} from './calendar.js';

const trim=v=>String(v??'').trim();
export const MAP_FIELDS=[
 ['date','Date'],['arrival','Arrivée'],['breakStart','Début pause'],['breakEnd','Fin pause'],['departure','Départ'],['dayType','Type journée'],
 ['absenceKind','Absence (CP/RTT/Autre)'],['absencePart','Portion (Matin/AP/Entière)'],['absenceStatus','Statut (prévu/réalisé)'],['excelBalance','Écart journalier Excel (minutes ou HH:MM)'],['excelCumulative','Solde annuel cumulé Excel (minutes ou HH:MM)']
];
export function suggestedIndex(key,headers){
 const rules={date:/date|jour/i,arrival:/arriv|entr[eé]e|d[eé]but travail/i,breakStart:/d[eé]but.*pause|(?:sortie|d[eé]part).*midi|pause.*d[eé]but/i,breakEnd:/fin.*pause|reprise|retour.*midi/i,dayType:/type.*journ|demi.journ/i,absenceKind:/absence|cong[eé]|rtt|motif/i,absencePart:/portion|demi.journ|matin|apr[eè]s.midi/i,absenceStatus:/statut|r[eé]alis[eé]|pr[eé]vu/i,excelBalance:/[ée]cart.*jour|solde.*jour/i,excelCumulative:/solde.*annuel|cumul.*annuel|solde.*cumul/i};
 if(key==='departure'){
  const evening=headers.findIndex(h=>/(?:d[eé]part|sortie).*soir|fin.*travail/i.test(String(h||'')));
  if(evening>=0)return evening;
  return headers.findIndex(h=>{const text=String(h||'');return /d[eé]part|sortie/i.test(text)&&!/midi|pause|matin/i.test(text);});
 }
 return rules[key]?headers.findIndex(h=>rules[key].test(String(h||''))):-1;
}
export function validateTimeMapping(map){
 const selected=['arrival','breakStart','breakEnd','departure'].map(k=>map[k]).filter(i=>Number.isInteger(i)&&i>=0);
 if(new Set(selected).size!==selected.length)throw Error('Une colonne horaire est utilisée plusieurs fois : vérifiez Arrivée, Début pause, Fin pause et Départ.');
}
export function dateFromCell(value){
 if(typeof value==='number'&&value>10000&&value<100000){const date=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000);return date.toISOString().slice(0,10);}
 const t=trim(value);
 let m=/^(\d{4})-(\d{2})-(\d{2})/.exec(t);if(m)return `${m[1]}-${m[2]}-${m[3]}`;
 m=/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(t);if(m)return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
 throw Error(`Date non reconnue : ${t||'vide'}`);
}
export function timeFromCell(value){
 if(value==null||trim(value)==='')return '';
 if(typeof value==='number'){
  if(value>=0&&value<1){const minutes=Math.round(value*1440)%1440;return `${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`;}
  if(Number.isInteger(value)&&value>=0&&value<1440){return `${String(Math.floor(value/60)).padStart(2,'0')}:${String(value%60).padStart(2,'0')}`;}
 }
 let t=trim(value).replace('h',':');if(/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)){const a=t.split(':');return `${a[0].padStart(2,'0')}:${a[1]}`;}
 throw Error(`Heure non reconnue : ${t}`);
}
export function excelMinutes(value){if(value==null||trim(value)==='')return null;
 if(typeof value==='number')return Number.isInteger(value)?value:Math.round(value*1440);
 const s=trim(value).replace('−','-');const m=/^([+-])?(\d+):([0-5]\d)$/.exec(s);if(m)return (m[1]==='-'?-1:1)*(Number(m[2])*60+Number(m[3]));
 const n=Number(s.replace(',','.'));if(Number.isFinite(n))return Math.round(n);return null;
}
function absenceKind(v){const t=trim(v).toLowerCase();if(!t||/^(travail|journ[eé]e? de travail|repos|f[eé]ri[eé]|week.end|t[eé]l[eé]travail|non travaill[eé]|sans objet)$/.test(t))return null;if(/^(cp|cong[eé]s? pay[ée]s?)/.test(t))return 'CP';if(/rtt/.test(t))return 'RTT';return 'AUTRE';}
function part(v){const t=trim(v).toLowerCase();return /^(am|matin)/.test(t)?'AM':/^(pm|ap|apr[eè]s.midi)/.test(t)?'PM':'FULL';}
function status(v){const t=trim(v).toLowerCase();return /^(r[eé]alis[eé]|confirm[eé]|pris)/.test(t)?'confirmed':'planned';}
// Décodage conservateur des libellés de l'Excel CAB : « Travail matin »
// doit être distingué d'une journée entière incomplète.
export function classifyWorkday(value){
 const t=trim(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[’']/g,' ');
 const morning=/(^|\W)(matin|am)(\W|$)/.test(t),afternoon=/(apres[ -]?midi|(^|\W)pm(\W|$))/.test(t);
 const full=/(entiere?|complete?|normale?|temps plein|journee de travail|^travail$)/.test(t);
 const half=/(demi[ -]?journee|1\s*\/\s*2|0[,.]5\s*j|mi[ -]?journee|matin seul|matin unique|matin uniquement|travail matin|travail apres[ -]?midi|apres[ -]?midi seul|apres[ -]?midi uniquement|^matin$|^apres[ -]?midi$)/.test(t);
 return {mode:half?'half':full?'full':null,workPart:morning&&!afternoon?'AM':afternoon&&!morning?'PM':null,explicit:half||full,raw:t};
}
export function mapRows(rows,map,origin='Historique Excel'){
 validateTimeMapping(map);
 const result=[],warnings=[],dates=new Set();
 rows.forEach((row,i)=>{const get=k=>map[k]>=0?row[map[k]]:undefined;if(!trim(get('date')))return;
  try{
   const date=dateFromCell(get('date'));validate(date,[]);if(dates.has(date))throw Error('Date en double dans le fichier');dates.add(date);
   const values=['arrival','breakStart','breakEnd','departure'].map(get);
   const selected=values.map(timeFromCell);let times=[];const errs=[];
   const classification=classifyWorkday(get('dayType'));
   let mode=classification.mode||'full',workPart=classification.workPart;
   const [arrival,breakStart,breakEnd,departure]=selected;
   const used=selected.filter(Boolean).length;
   if(arrival&&departure&&!breakStart&&!breakEnd)mode='half'; // 2 pointages explicites
   if(mode==='half'){
    if(used===2 && arrival&&departure){times=[arrival,departure];}
    else if(used===2 && arrival&&breakStart && !breakEnd&&!departure){
     if(classification.workPart==='PM')errs.push('Demi-journée déclarée après-midi, horaires présents le matin : contrôle requis');
     else{times=[arrival,breakStart];workPart='AM';}
    }else if(used===2 && !arrival&&!breakStart&&breakEnd&&departure){
     if(classification.workPart==='AM')errs.push('Demi-journée déclarée matin, horaires présents l’après-midi : contrôle requis');
     else{times=[breakEnd,departure];workPart='PM';}
    }else if(used===0){times=[];}
    else if(used===1){
     // Garder un horaire uniquement s'il est identifiable comme arrivée.
     if(arrival)times=[arrival];else if(breakEnd&&workPart==='PM')times=[breakEnd];
     errs.push('Demi-journée incomplète : conserver les heures source et régulariser');
    }else{errs.push('Demi-journée ambiguë : quatre colonnes source à vérifier avant tout pointage interprété');}
    if(used===2 && times.length!==2)errs.push('Demi-journée non interprétable : heures source conservées pour revue');
    if(!workPart && times.length===2)errs.push('Période travaillée non précisée (Matin/Après-midi) : à vérifier');
   }else{
    const firstEmpty=selected.findIndex(v=>!v);
    if(firstEmpty>=0&&selected.slice(firstEmpty).some(Boolean))errs.push('Pointages lacunaires : horaires connus conservés séparément pour revue');
    times=firstEmpty<0?selected:selected.slice(0,firstEmpty);
    if(used===2&&arrival&&breakStart&&!breakEnd&&!departure&&Number(breakStart.slice(0,2))<=13)
     errs.push('Deux horaires matinaux : vérifier si la source décrit une demi-journée « matin »');
   }
   if(times.length> (mode==='half'?2:4))throw Error('Trop de pointages');validate(date,times);
   const kind=absenceKind(get('absenceKind'));let absence=null;
   if(kind){
    const partText=trim(get('absencePart')),statusText=trim(get('absenceStatus'));
    if(!partText || !/^(am|matin|pm|ap|apr[eè]s.midi|full|enti[eè]re?|journ[eé]e enti[eè]re?)$/i.test(partText))
     throw Error('Absence : portion absente ou ambiguë (Matin / Après-midi / Entière requis)');
    if(!statusText || !/^(r[eé]alis[eé]e?|confirm[eé]e?|pris|prise|pr[eé]vu[e]?)$/i.test(statusText))
     throw Error('Absence : statut absent ou ambigu (Prévu / Réalisé requis)');
    absence={kind,label:kind==='AUTRE'?trim(get('absenceKind')):'',start:date,end:date,startPart:part(partText),endPart:'FULL',status:status(statusText)};
    validateAbsence(absence);
   }
   if(!kind && !selected.some(Boolean))return; // Jours vides du calendrier Excel : pas de pointage inventé.
   const excelBalance=excelMinutes(get('excelBalance')),excelCumulative=excelMinutes(get('excelCumulative'));
   result.push({date,times,mode,workPart,absence,excelBalance,excelCumulative,knownHours:selected,issues:errs,row:i+2,origin});
   if(errs.length)warnings.push(`${date} : ${errs.join(', ')}`);
  }catch(e){warnings.push(`Ligne ${i+2} : ${e.message}`);}
 });return {entries:result,warnings};
}
export function compareImport(entries,days,absences){
 const comparisons=[];
 for(const e of entries){const old=days.find(d=>d.date===e.date);
  const existingAbs=absences.filter(a=>a.start<=e.date&&a.end>=e.date&&a.status!=='cancelled');
  const sameDay=old&&JSON.stringify(old.times||[])===JSON.stringify(e.times)&&((old.dayType||old.punchMode||'full')===e.mode)&&(old.workPart||null)===(e.workPart||null);
  const sameAbs=(!e.absence&&!existingAbs.length)||(e.absence&&existingAbs.some(a=>a.kind===e.absence.kind&&a.start===e.date&&a.end===e.date&&a.startPart===e.absence.startPart&&a.status===e.absence.status));
  // Une journée ne portant qu'un lieu de travail (sans horaire ni historique) reste une journée nouvelle pour l'import.
  const placeOnly=old&&!old.times?.length&&!old.historyKnownHours?.some(Boolean)&&!old.historyIssues?.length&&(old.dayType||old.punchMode||'full')===e.mode&&(old.workPart||null)===(e.workPart||null);
  const state=(!old||placeOnly)&&!existingAbs.length?'new':sameDay&&sameAbs?'identical':'conflict';
  const pwa=!e.issues?.length&&isComplete(e.times.length,e.mode)?totals(e.times,e.mode).delta:null;
  comparisons.push({...e,state,old,existingAbs,pwaBalance:pwa,difference:e.excelBalance!==null&&pwa!==null?pwa-e.excelBalance:null});
 }
 return comparisons;
}
