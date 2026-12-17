import {totals} from './core.js';
import {dayContext,absenceDays,fraction} from './calendar.js';

export function summaryHours(days,absences,start,end){
 let total=0,delta=0,completed=0,incomplete=0,provisional=0;const unresolved=new Set();
 for(const a of absences.filter(a=>a.status==='confirmed'&&a.kind==='AUTRE'))for(const x of absenceDays(a))if(x.date>=start&&x.date<=end)unresolved.add(x.date);
 for(const d of days.filter(d=>d.date>=start&&d.date<=end)){
  const c=dayContext(d.date,d,absences);if(c.uncertain){unresolved.add(d.date);continue;}if(!c.isWorking)continue;
  const t=totals(d.times,c.mode);
  if(c.incompatible||t.work===null||d.historyIssues?.length){if(d.times.length||d.historyKnownHours?.some(Boolean)||d.historyIssues?.length)incomplete++;continue;}
  total+=t.work;delta+=t.delta;completed++;if(c.plannedHalf)provisional++;
 }
 return {total,delta,completed,incomplete,provisional,uncertain:unresolved.size};
}
export function summaryLeave(absences,start,end){
 const v={CP:{confirmed:0,planned:0},RTT:{confirmed:0,planned:0},MALADIE:{confirmed:0,planned:0},RECUP:{confirmed:0,planned:0},AUTRE:{confirmed:0,planned:0}};
 for(const a of absences.filter(a=>a.status!=='cancelled'))for(const entry of absenceDays(a))if(entry.date>=start&&entry.date<=end)v[a.kind][a.status]+=fraction(entry.part);
 return v;
}
