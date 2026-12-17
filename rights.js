import {absenceDays,fraction,nonWorkingReason,dateStep} from './calendar.js';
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
// Réduction des RTT pour arrêt maladie (règlement CAB §4.2, « à due proportion ») :
// estimation selon le quotient 228 jours ouvrés / 18 RTT ; 1 RTT perdu par tranche complète.
export const SICK_QUOTIENT=228/18;
function confirmedDays(absences,kind,test){let n=0;for(const a of absences){if(a.kind!==kind||a.status!=='confirmed')continue;for(const p of absenceDays(a))if(test(p.date,a))n+=fraction(p.part);}return n;}
export function sickDays(absences,year){return confirmedDays(absences,'MALADIE',d=>d.startsWith(year+'-'));}
export function rttSickReduction(absences,year){return Math.floor(sickDays(absences,year)/SICK_QUOTIENT+1e-9);}
// Jours de fractionnement (décret 85-1250) : CP de l'année pris du 1er janvier au 30 avril et du 1er novembre au 31 décembre.
export function fractionDays(absences,year){
 const n=confirmedDays(absences,'CP',(d,a)=>d.startsWith(year+'-')&&(a.vintage===year||a.vintage==null||a.vintage==='')&&(d.slice(5)<='04-30'||d.slice(5)>='11-01'));
 return {taken:n,bonus:n>=8?2:n>=5?1:0};
}
// Récupérations cadre A : mission validée un week-end ou un jour férié → ½ journée (jusqu'à 3 h 48) ou 1 journée,
// à prendre dans les 2 semaines (4 au plus avec accord). Consommation par les absences « Récupération », dans l'ordre.
export function recupLedger(exceptional,absences,today='9999-12-31'){
 const missions=exceptional.filter(x=>nonWorkingReason(x.date)).sort((a,b)=>a.date.localeCompare(b.date))
  .map(x=>({date:x.date,status:x.status,credit:x.minutes>228?1:0.5,deadline:dateStep(x.date,14),limit:dateStep(x.date,28)}));
 const valid=missions.filter(m=>m.status==='validated');
 let taken=confirmedDays(absences,'RECUP',()=>true),reserved=0;
 for(const a of absences)if(a.kind==='RECUP'&&a.status==='planned')for(const p of absenceDays(a))reserved+=fraction(p.part);
 const earned=valid.reduce((n,m)=>n+m.credit,0),pending=missions.filter(m=>m.status!=='validated').reduce((n,m)=>n+m.credit,0);
 let left=taken+reserved;const open=[];
 for(const m of valid){const use=Math.min(left,m.credit);left-=use;const remaining=m.credit-use;if(remaining>0)open.push({...m,remaining,overdue:today>m.deadline});}
 return {earned,pending,taken,reserved,available:earned-taken-reserved,open,missions};
}
export function rightsLedger(grants,absences,asOf='9999-12-31',consumedThrough=asOf){
 const rows=[];
 for(const g of grants){validateGrant(g);const usage=useByVintage(absences,g.kind,g.vintage,consumedThrough,g.validUntil);
 const active=g.status==='confirmed' && g.validFrom<=asOf && g.validUntil>=asOf;
 const bonus=g.kind==='CP'?fractionDays(absences,g.vintage).bonus:0,reduction=g.kind==='RTT'?rttSickReduction(absences,g.vintage):0;
 rows.push({...g,...usage,bonus,reduction,available:g.status==='confirmed'?g.amount+bonus-reduction-usage.used-usage.reserved:null,active,expired:g.validUntil<asOf});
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
