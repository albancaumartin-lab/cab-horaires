import {absenceDays,fraction} from './calendar.js';
import {validate,minute} from './core.js';

export const RIGHTS_KINDS=['CP','RTT'];
export function validateGrant(g){
 if(!g||typeof g!=='object'||!RIGHTS_KINDS.includes(g.kind))throw Error('Nature de droit invalide.');
 if(!Number.isInteger(g.vintage)||g.vintage<2026||g.vintage>2100)throw Error('Millésime de droit invalide.');
 if(typeof g.amount!=='number'||!Number.isFinite(g.amount)||g.amount<=0||g.amount>365||Math.round(g.amount*2)!==g.amount*2)throw Error('Attribution : nombre positif de jours entiers ou demi-journées.');
 if(!['confirmed','provisional'].includes(g.status))throw Error('Attribution confirmée ou provisoire attendue.');
 if(typeof g.source!=='string'||g.source.trim().length<2||g.source.length>200)throw Error('Indique la provenance RH ou la mention « hypothèse ».');
 validate(g.validFrom,[]);validate(g.validUntil,[]);
 if(g.validUntil<g.validFrom)throw Error('Date d’expiration antérieure à la date d’ouverture.');
 return g;
}
export function useByVintage(absences,kind,vintage,asOf='9999-12-31',reserveThrough='9999-12-31'){
 let used=0, reserved=0,unassignedUsed=0,unassignedReserved=0;
 for(const a of absences){if(a.kind!==kind||a.status==='cancelled')continue;
  for(const p of absenceDays(a)){
   if((a.status==='confirmed'&&p.date>asOf)||(a.status==='planned'&&p.date>reserveThrough))continue;
   const n=fraction(p.part);
   if(a.vintage===vintage){if(a.status==='confirmed')used+=n;else reserved+=n;}
   if(a.vintage===undefined||a.vintage===null||a.vintage===''){if(a.status==='confirmed')unassignedUsed+=n;else unassignedReserved+=n;}
  }
 }
 return {used,reserved,unassignedUsed,unassignedReserved};
}
export function rightsLedger(grants,absences,asOf='9999-12-31',consumedThrough=asOf){
 const rows=[];
 for(const g of grants){validateGrant(g);const usage=useByVintage(absences,g.kind,g.vintage,consumedThrough,g.validUntil);
 const active=g.status==='confirmed' && g.validFrom<=asOf && g.validUntil>=asOf;
 rows.push({...g,...usage,available:g.status==='confirmed'?g.amount-usage.used-usage.reserved:null,active,expired:g.validUntil<asOf});
 }
 return rows;
}
export function rightsIssues(grants,absences){
 const issues=[];
 for(const a of absences.filter(a=>['CP','RTT'].includes(a.kind)&&a.status!=='cancelled')){
  let days;try{days=absenceDays(a);}catch{issues.push(`Absence ${a.id} invalide`);continue;}
  if(!Number.isInteger(a.vintage))issues.push(`${a.start} : ${a.kind} ${a.status==='planned'?'prévu':'réalisé'} sans millésime affecté`);
  else {
   const options=grants.filter(g=>g.kind===a.kind&&g.vintage===a.vintage&&g.status==='confirmed');
   if(!options.length)issues.push(`${a.start} : attribution RH ${a.kind} ${a.vintage} non confirmée`);
   else if(days.some(p=>!options.some(g=>p.date>=g.validFrom&&p.date<=g.validUntil)))issues.push(`${a.start} : dates hors période de validité ${a.kind} ${a.vintage}`);
  }
 }
 for(const g of rightsLedger(grants,absences))if(g.available!==null&&g.available<0)issues.push(`${g.kind} ${g.vintage} : dépassement de ${Math.abs(g.available).toLocaleString('fr-FR')} j`);
 return issues;
}
export function validateExceptional(x){
 if(!x||typeof x!=='object')throw Error('Heures exceptionnelles invalides.');
 validate(x.date,[]);
 if(!Number.isInteger(x.minutes)||x.minutes<=0||x.minutes>1440)throw Error('Durée exceptionnelle incorrecte (1 à 1 440 minutes).');
 if(!['pending','validated'].includes(x.status))throw Error('Statut exceptionnel incorrect.');
 if(typeof x.note!=='string'||x.note.trim().length<3||x.note.length>500)throw Error('Indique une description de trois caractères minimum.');
 return x;
}
export function exceptionalTotals(entries,start,end){
 return entries.filter(e=>e.date>=start&&e.date<=end).reduce((o,e)=>{o[e.status]+=e.minutes;return o;},{pending:0,validated:0});
}
