import {PARTS} from './calendar.js';
import {placeSummary} from './places.js';

// Le journal historique mélange des tableaux de pointages et des objets métier.
// Le rendu ne transforme jamais les enregistrements conservés en base.
function snapshot(value){
 if(value==null)return 'vide';
 if(Array.isArray(value))return value.join(' / ')||'vide';
 if(typeof value==='object'){
  if(Array.isArray(value.times))return `${value.date||''} [${snapshot(value.times)}]${value.workPart?' · '+(PARTS[value.workPart]||value.workPart):''}`;
  if(value.kind&&value.start)return `${value.kind} · ${value.start} → ${value.end} · ${PARTS[value.startPart]||value.startPart||''} · ${value.status||''}${value.label?' · '+value.label:''}`;
  if(value.kind&&value.amount!==undefined)return `${value.kind} ${value.vintage} · ${value.amount} j · ${value.status||''}`;
  if(value.minutes!==undefined)return `${value.date||''} · ${value.minutes} min · ${value.status||''}${value.note?' · '+value.note:''}`;
  return JSON.stringify(value);
 }
 return String(value);
}
export function auditDescription(entry){
 if(entry.type==='lieu')return `Lieu : ${placeSummary(entry.beforePlace)} → ${placeSummary(entry.afterPlace)}`;
 if(entry.type==='type-jour')return `Type de journée : ${entry.beforeType} → ${entry.afterType}${entry.afterWorkPart?' ('+(PARTS[entry.afterWorkPart]||entry.afterWorkPart)+')':''} · [${snapshot(entry.before)}] → [${snapshot(entry.after)}]`;
 return `[${snapshot(entry.before)}] → [${snapshot(entry.after)}]`;
}
