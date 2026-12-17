import {minute,totals} from './core.js';

// Fonctions pures de présentation. Aucun changement des règles de stockage ou des données.
export function estimatedDeparture(times,mode='full',target=mode==='half'?228:456){
 if(!times?.length)return null;
 const m=times.map(minute);
 if(mode==='half')return m.length>=2?m[1]:m[0]+target;
 if(m.length>=4)return m[3];
 if(m.length>=3)return m[2]+Math.max(0,target-(m[1]-m[0]));
 if(m.length===2)return Math.max(m[1]+45,m[0]+target+45);
 return m[0]+target+45;
}
export function projectedWork(times,mode,now){
 const m=times.map(minute);if(!m.length)return null;
 const expected=mode==='half'?2:4;
 if(m.length>=expected)return totals(times,mode).work;
 if(now<m.at(-1))return null;
 if(mode==='half')return now-m[0];
 if(m.length===1)return now-m[0];
 if(m.length===2)return m[1]-m[0]; // Pendant la pause, seul le matin est effectué.
 return m[1]-m[0]+now-m[2];
}
export function formatClock(minutes){
 if(!Number.isFinite(minutes)||minutes<0||minutes>=1440)return '—';
 return `${String(Math.floor(minutes/60)).padStart(2,'0')}h${String(minutes%60).padStart(2,'0')}`;
}

// Même règle de fiabilité pour l'Accueil et la fiche Calendrier.
export function reviewedTotals(day,context){
 return context.incompatible||day.historyIssues?.length
  ?{work:null,delta:null,pause:null}:totals(day.times,context.mode);
}
