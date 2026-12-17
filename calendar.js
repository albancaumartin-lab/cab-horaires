import {START,TARGET,validate} from './core.js';
export const KINDS = {CP:'Congés payés (CP)',RTT:'RTT',MALADIE:'Arrêt maladie',RECUP:'Récupération',AUTRE:'Autre absence'};
export const STATUSES = {planned:'Prévue',confirmed:'Confirmée',cancelled:'Annulée'};
export const PARTS = {FULL:'Journée entière',AM:'Matin',PM:'Après-midi'};
const asUTC=date=>new Date(date+'T12:00:00Z');
export function dateStep(date,n){const d=asUTC(date);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export function holidayName(date){
 validate(date,[]);
 const year=Number(date.slice(0,4));
 const fixed={'01-01':'Jour de l’an','05-01':'Fête du Travail','05-08':'Victoire 1945','07-14':'Fête nationale','08-15':'Assomption','11-01':'Toussaint','11-11':'Armistice','12-25':'Noël'};
 const suffix=date.slice(5);
 if(fixed[suffix])return fixed[suffix];
 // Algorithme grégorien de Meeus/Jones/Butcher (dimanche de Pâques).
 const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3);
 const h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k+7)%7,m=Math.floor((a+11*h+22*l)/451);
 const month=Math.floor((h+l-7*m+114)/31),day=(h+l-7*m+114)%31+1;
 const easter=`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
 // Lundi de Pentecôte : jour ouvré à la CAB (RTT fixe imposé, à poser comme RTT).
 for(const [diff,label] of [[1,'Lundi de Pâques'],[39,'Ascension']])if(dateStep(easter,diff)===date)return label;
 return null;
}
export function nonWorkingReason(date){
 const d=asUTC(date).getUTCDay();
 return holidayName(date)||(d===0?'Dimanche':d===6?'Samedi':null);
}
export function enumerate(start,end,max=400){
 validate(start,[]);validate(end,[]);
 if(end<start)throw Error('La date de fin doit suivre la date de début.');
 const result=[];let date=start;
 while(date<=end){if(result.length>=max)throw Error(`Période limitée à ${max} jours.`);result.push(date);date=dateStep(date,1);}return result;
}
export function validateAbsence(input){
 if(!input || typeof input!=='object')throw Error('Absence incorrecte.');
 const {kind,start,end,startPart,endPart,status,label}=input;
 if(!Object.hasOwn(KINDS,kind))throw Error('Type d’absence inconnu.');
 if(!Object.hasOwn(STATUSES,status))throw Error('Statut d’absence inconnu.');
 if(kind==='AUTRE' && (!label || typeof label!=='string' || label.trim().length<2 || label.length>120))throw Error('Précisez le motif administratif de l’autre absence.');
 const dates=enumerate(start,end);
 if(start===end){if(!['FULL','AM','PM'].includes(startPart)||endPart!=='FULL')throw Error('Portion de journée incorrecte.');}
 else if(!['FULL','PM'].includes(startPart)||!['FULL','AM'].includes(endPart))throw Error('Première/dernière demi-journée incorrecte.');
 const active=dates.filter(x=>!nonWorkingReason(x));
 if(!active.length)throw Error('La période ne contient aucun jour ouvré.');
 return active;
}
export function absenceDays(absence){
 const dates=validateAbsence(absence);
 return dates.map(date=>({date,part:absence.start===absence.end?absence.startPart:date===absence.start?absence.startPart:date===absence.end?absence.endPart:'FULL'}));
}
export function fraction(part){return part==='FULL'?1:0.5;}
export function countAbsence(absence){return absenceDays(absence).reduce((n,x)=>n+fraction(x.part),0);}
export function hasOverlap(candidate,records){
 const occupied=new Set();
 for(const r of records){if(r.id===candidate.id||r.status==='cancelled')continue;
  for(const {date,part} of absenceDays(r))for(const segment of part==='FULL'?['AM','PM']:[part])occupied.add(`${date}/${segment}`);
 }
 return absenceDays(candidate).some(({date,part})=>(part==='FULL'?['AM','PM']:[part]).some(seg=>occupied.has(`${date}/${seg}`)));
}
export function dayContext(date,day,absences=[]){
 const off=nonWorkingReason(date);
 const current=absences.filter(r=>r.status!=='cancelled').flatMap(r=>absenceDays(r).filter(p=>p.date===date).map(p=>({...p,kind:r.kind,status:r.status,id:r.id,label:r.label||KINDS[r.kind]})));
 const confirmed=current.filter(r=>r.status==='confirmed');
 const uncertain=confirmed.some(r=>r.kind==='AUTRE');
 const leave=confirmed.flatMap(r=>r.part==='FULL'?['AM','PM']:[r.part]);
 // ASA (autorisation spéciale d'absence) renseignée comme type de journée : neutralise l'objectif de la demi-journée concernée.
 const asa=['AM','PM'].filter(p=>day?.place?.[p]==='ASA');
 const booked=[...new Set([...leave,...asa])];
 const absent=booked.includes('AM')&&booked.includes('PM');
 const leaveAbsent=leave.includes('AM')&&leave.includes('PM');
 // Les CP/RTT prévus déterminent l'organisation d'une journée mixte,
 // sans jamais changer leur statut ni les compter comme réalisés.
 const paidParts=new Set(current.filter(r=>['CP','RTT','RECUP'].includes(r.kind)).flatMap(r=>r.part==='FULL'?['AM','PM']:[r.part]));
 const plannedHalf=!booked.length && paidParts.size===1;
 const calendarHalf=booked.length===1 || plannedHalf;
 const half=!absent && (calendarHalf || (!booked.length && day?.dayType==='half'));
 const absencePart=calendarHalf?(booked[0]||[...paidParts][0]):null;
 // D'anciens pointages V0.4 peuvent avoir été saisis avec les quatre libellés.
 // Les conserver visibles et exiger une correction auditée avant interprétation.
 const incompatible=half && (day?.times?.length>2 || (day?.times?.length>=2 && day?.dayType!=='half' && day?.punchMode!=='half'));
 return {off,absent,leaveAbsent,asa,half,uncertain,calendarHalf,plannedHalf,incompatible,workPart:absencePart==='AM'?'PM':absencePart==='PM'?'AM':half?(day?.workPart||null):null,
  mode:half?'half':'full',target:uncertain?null:off||absent?0:half?TARGET/2:TARGET,
  confirmed,planned:current.filter(r=>r.status==='planned'),all:current,
  isWorking:!off&&!absent};
}
export function periodMonths(year){return year===2026?Array.from({length:4},(_,i)=>i+9):Array.from({length:12},(_,i)=>i+1);}
export function monthMatrix(year,month){
 const first=`${year}-${String(month).padStart(2,'0')}-01`;
 validate(first,[]);
 const d=asUTC(first),weekday=(d.getUTCDay()+6)%7;
 const last=new Date(Date.UTC(year,month,0)).getUTCDate();
 return {offset:weekday,dates:Array.from({length:last},(_,i)=>`${year}-${String(month).padStart(2,'0')}-${String(i+1).padStart(2,'0')}`)};
}
