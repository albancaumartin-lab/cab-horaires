export const START = '2026-09-01';
export const TARGET = 456;
export const HALF_TARGET = 228;
export const LABELS = ['Arrivée', 'Début de pause', 'Fin de pause', 'Départ'];
export const HALF_LABELS = ['Arrivée', 'Départ'];
export function minute(value) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw Error('Heure attendue au format HH:MM.');
  return Number(value.slice(0,2))*60+Number(value.slice(3));
}
export function validate(date, times) {
  if (typeof date!=='string'||!/^(\d{4})-(\d{2})-(\d{2})$/.test(date) || date<START)throw Error('Choisissez une date à partir du 1er septembre 2026.');
  const check=new Date(date+'T12:00:00Z');
  if(Number.isNaN(check.valueOf())||check.toISOString().slice(0,10)!==date)throw Error('Date invalide.');
  if (!Array.isArray(times) || times.length>4) throw Error('Quatre pointages maximum.');
  const mins=times.map(minute);
  if (mins.some((v,i)=>i>0 && v<=mins[i-1])) throw Error('Chaque pointage doit suivre le précédent, à une minute ultérieure. Les journées traversant minuit ne sont pas prises en charge.');
  return mins;
}
export function totals(times,mode='full') {
  if(mode!=='full'&&mode!=='half')throw Error('Type de journée incorrect.');
  const m=times.map(minute);
  const pause=mode==='full'&&m.length>=3?m[2]-m[1]:null;
  const work=mode==='half'?(m.length===2?m[1]-m[0]:null):(m.length===4?m[3]-m[0]-pause:null);
  return {pause,work,delta:work===null?null:work-(mode==='half'?HALF_TARGET:TARGET)};
}
export function duration(n, signed=false) {
  if(n===null||n===undefined) return '—';
  return (n<0?'−':signed&&n>0?'+':'')+Math.floor(Math.abs(n)/60)+' h '+String(Math.abs(n)%60).padStart(2,'0');
}
