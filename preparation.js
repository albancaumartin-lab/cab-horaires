const $=id=>document.getElementById(id);
function status(s){$('status').textContent=s;}
const specs={personal:{name:'cab-horaires-v1',space:'personnel'},fictif:{name:'cab-horaires-fictif-v1',space:'fictif'}};
async function inspect(name){
 const existing=typeof indexedDB.databases==='function' ? await indexedDB.databases():null;
 if(existing && !existing.some(x=>x.name===name))return {days:[],audit:[],version:0};
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open(name);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 try{
  if(!db.objectStoreNames.contains('days')||!db.objectStoreNames.contains('audit'))return {days:[],audit:[],version:db.version};
  if(db.version>1)throw Error('La base est déjà au format module 2. Utilise Paramètres → Exporter une sauvegarde JSON dans l’application pour inclure les absences.');
  return await new Promise((resolve,reject)=>{const data={},tx=db.transaction(['days','audit'],'readonly');for(const key of ['days','audit'])tx.objectStore(key).getAll().onsuccess=e=>data[key]=e.target.result;tx.oncomplete=()=>resolve(data);tx.onerror=()=>reject(tx.error);});
 }finally{db.close();}
}
function download(data,space){const blob=new Blob([JSON.stringify({schema:1,space,exportedAt:new Date().toISOString(),...data},null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`CAB_avant_module2_${space}_${new Date().toISOString().slice(0,10)}.json`;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}
for(const id of ['personal','fictif'])$(id).onclick=async()=>{try{const {name,space}=specs[id],data=await inspect(name);if(!data.days.length&&!data.audit.length){status(`L’espace ${space} ne contient aucun pointage ni journal à sauvegarder dans ce navigateur.`);return;}download(data,space);status(`Export de l’espace ${space} demandé : ${data.days.length} journée(s), ${data.audit.length} entrée(s) de journal. Vérifie le fichier téléchargé.`);}catch(e){status(`Impossible de sauvegarder : ${e.message}`);}};
$('ack').onchange=()=>{$('continue').disabled=!$('ack').checked;};
$('continue').onclick=()=>{sessionStorage.setItem('cab-module2-migration-ack','yes');location.href='./index.html';};
