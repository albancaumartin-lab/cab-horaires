import {dayContext} from './calendar.js';

// Lieu ou nature de travail, renseigné par demi-journée (matin / après-midi).
// Purement informatif : n'intervient dans aucun calcul d'horaire ni de solde.
export const PLACES={BUREAU:'Bureau',TELETRAVAIL:'Télétravail',FORMATION:'Formation',DEPLACEMENT:'Déplacement',ASA:'ASA',AUTRE:'Autre'};
export const PLACE_PARTS=['AM','PM'];

export function validatePlace(place){
 if(place===null||place===undefined)return true;
 if(typeof place!=='object'||Array.isArray(place))throw Error('Lieu de travail incorrect.');
 for(const key of Object.keys(place))if(!PLACE_PARTS.includes(key))throw Error('Période de lieu inconnue.');
 for(const part of PLACE_PARTS)if(place[part]!=null&&!Object.hasOwn(PLACES,place[part]))throw Error('Lieu de travail inconnu.');
 return true;
}
// Applique un choix sur la journée complète (FULL), le matin (AM) ou l'après-midi (PM).
// code null efface la ou les périodes visées.
export function applyPlace(place,period,code){
 if(!['FULL','AM','PM'].includes(period))throw Error('Choisissez journée, matin ou après-midi.');
 if(code!==null&&!Object.hasOwn(PLACES,code))throw Error('Lieu de travail inconnu.');
 const next={AM:place?.AM??null,PM:place?.PM??null};
 for(const part of period==='FULL'?PLACE_PARTS:[period])next[part]=code;
 return next.AM||next.PM?next:null;
}
export function placeSummary(place){
 if(!place||(!place.AM&&!place.PM))return 'Non renseigné';
 if(place.AM===place.PM)return `${PLACES[place.AM]} · journée`;
 return PLACE_PARTS.filter(p=>place[p]).map(p=>`${p==='AM'?'Matin':'Après-midi'} : ${PLACES[place[p]]}`).join(' · ');
}
// Décompte sur la période : pour chaque lieu, journées complètes (matin et après-midi identiques),
// demi-journées isolées et total en jours. Une demi-journée couverte par une absence confirmée n'est pas comptée.
export function countPlaces(days,absences,start,end){
 const result=Object.fromEntries(Object.keys(PLACES).map(k=>[k,{full:0,half:0,total:0}]));
 for(const d of days.filter(d=>d.place&&d.date>=start&&d.date<=end)){
  const booked=new Set(dayContext(d.date,d,absences).confirmed.flatMap(r=>r.part==='FULL'?PLACE_PARTS:[r.part]));
  const parts=PLACE_PARTS.filter(p=>d.place[p]&&Object.hasOwn(result,d.place[p])&&!booked.has(p));
  if(parts.length===2&&d.place.AM===d.place.PM){result[d.place.AM].full++;result[d.place.AM].total+=1;continue;}
  for(const p of parts){result[d.place[p]].half++;result[d.place[p]].total+=0.5;}
 }
 return result;
}
