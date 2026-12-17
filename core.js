export const START = '2026-09-01';
export const TARGET = 456;
export const HALF_TARGET = 228;
export const LABELS = ['Arrivée', 'Début de pause', 'Fin de pause', 'Départ'];
export const HALF_LABELS = ['Arrivée', 'Départ'];
// Pauses multiples : après le départ, un « Retour » rouvre une période de travail (ex. réunion en soirée).
export const MAX_PUNCHES = 8;
export function requiredPunches(mode){return mode==='half'?2:4;}
export function maxPunches(mode){return mode==='half'?6:8;}
export function isComplete(count,mode){return count>=requiredPunches(mode)&&count%2===0;}
export function punchLabel(i,mode){const base=mode==='half'?HALF_LABELS:LABELS;if(i<base.length)return base[i];return (i-base.length)%2===0?'Retour':'Nouveau départ';}
export function minute(value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error('Heure attendue au format HH:MM.');
  return Number(value.slice(0,2))*60+Number(value.slice(3));
}
export function validate(date, times) {
  if (typeof date!=='string'||!/^(\d{4})-(\d{2})-(\d{2})$/.test(date) || date<START)throw Error('Choisissez une date à partir du 1er septembre 2026.');
  const check=new Date(date+'T12:00:00Z');
  if(Number.isNaN(check.valueOf())||check.toISOString().slice(0,10)!==date)throw Error('Date invalide.');
  if (!Array.isArray(times) || times.length>MAX_PUNCHES) throw Error('Huit pointages maximum.');
  const mins=times.map(minute);
  if (mins.some((v,i)=>i>0 && v<=mins[i-1])) throw Error('Chaque pointage doit suivre le précédent, à une minute ultérieure. Les journées traversant minuit ne sont pas prises en charge.');
  return mins;
}
export function totals(times,mode='full') {
  if(mode!=='full'&&mode!=='half')throw Error('Type de journée incorrect.');
  const m=times.map(minute);
  // Travail = somme des périodes (arrivée→départ) ; pause = somme des interruptions entre périodes.
  let pause=null;for(let i=2;i<m.length;i+=2)pause=(pause||0)+m[i]-m[i-1];
  if(mode==='half'&&m.length<3)pause=null;
  let work=null;if(isComplete(m.length,mode)){work=0;for(let i=1;i<m.length;i+=2)work+=m[i]-m[i-1];}
  return {pause,work,delta:work===null?null:work-(mode==='half'?HALF_TARGET:TARGET)};
}
export function duration(n, signed=false) {
  if(n===null||n===undefined) return '—';
  return (n<0?'−':signed&&n>0?'+':'')+Math.floor(Math.abs(n)/60)+' h '+String(Math.abs(n)%60).padStart(2,'0');
}
