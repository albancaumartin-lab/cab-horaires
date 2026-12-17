// Lecteur XLSX/XLSM minimal, autonome, sans appels réseau ni macros.
// Lit les cellules courantes (chaînes partagées, inline, nombres et dates Excel série).
// Un XLSX complexe peut demander une revue ou un export CSV depuis Excel.
const decode=new TextDecoder('utf-8');
const getText=bytes=>decode.decode(bytes);
function asDocument(xml){const d=new DOMParser().parseFromString(xml,'application/xml');if(d.querySelector('parsererror'))throw Error('XML Excel non lisible.');return d;}
function byLocal(root,name){return [...root.getElementsByTagName('*')].filter(n=>n.localName===name);}
function child(el,name){return [...el.children].find(n=>n.localName===name);}
function unzipEntries(arrayBuffer){
 const bytes=new Uint8Array(arrayBuffer),dv=new DataView(arrayBuffer);
 let tail=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-66000);i--)if(dv.getUint32(i,true)===0x06054b50){tail=i;break;}
 if(tail<0)throw Error('Archive XLSX incorrecte.');
 const total=dv.getUint16(tail+10,true),centralOffset=dv.getUint32(tail+16,true);if(total>5000)throw Error('Trop de fichiers internes.');
 let offset=centralOffset;const entries=new Map();
 for(let n=0;n<total;n++){
  if(dv.getUint32(offset,true)!==0x02014b50)throw Error('Index ZIP corrompu.');
  const method=dv.getUint16(offset+10,true),compressed=dv.getUint32(offset+20,true),uncompressed=dv.getUint32(offset+24,true);
  const nameLen=dv.getUint16(offset+28,true),extra=dv.getUint16(offset+30,true),comment=dv.getUint16(offset+32,true),local=dv.getUint32(offset+42,true);
  const name=getText(bytes.subarray(offset+46,offset+46+nameLen));
  if(!name.startsWith('/')&&!name.split('/').includes('..'))entries.set(name,{method,compressed,uncompressed,local});
  offset+=46+nameLen+extra+comment;
 }
 async function file(name){const e=entries.get(name);if(!e)return null;
  const pos=e.local;if(dv.getUint32(pos,true)!==0x04034b50)throw Error('En-tête ZIP incorrect.');
  const start=pos+30+dv.getUint16(pos+26,true)+dv.getUint16(pos+28,true);
  if(e.uncompressed>30*1024*1024)throw Error('Feuille trop volumineuse.');
  const input=bytes.slice(start,start+e.compressed);
  if(e.method===0)return getText(input);
  if(e.method!==8)throw Error(`Compression ZIP non reconnue (${e.method}).`);
  if(typeof DecompressionStream==='undefined')throw Error('Ce navigateur ne prend pas en charge la décompression XLSX. Exporte le classeur en CSV UTF-8.');
  let stream;try{stream=new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}catch{throw Error('Décompression XLSX impossible ici. Exporte le classeur en CSV UTF-8.');}
  return getText(new Uint8Array(await new Response(stream).arrayBuffer()));
 }
 return {file,names:[...entries.keys()]};
}
function spreadsheetCell(cell,shared){
 const type=cell.getAttribute('t'),v=child(cell,'v')?.textContent||'';
 if(type==='s')return shared[Number(v)]||'';
 if(type==='inlineStr')return byLocal(cell,'t').map(n=>n.textContent).join('');
 if(type==='b')return v==='1'?'VRAI':'FAUX';
 if(type==='str'||type==='e')return v;
 if(v==='')return '';
 const n=Number(v);return Number.isFinite(n)?n:v;
}
function toMatrix(xml,shared){
 const doc=asDocument(xml),rows=[];
 for(const r of byLocal(doc,'row')){
  const cells=[];
  for(const c of [...r.children].filter(n=>n.localName==='c')){
   const address=c.getAttribute('r')||'',letters=(address.match(/^[A-Z]+/)||[])[0];if(!letters)continue;
   let ix=0;for(const letter of letters)ix=ix*26+letter.charCodeAt(0)-64;ix--;
   if(ix>=0&&ix<200)cells[ix]=spreadsheetCell(c,shared);
  }
  if(cells.some(x=>x!==undefined&&x!==''))rows.push(cells.map(v=>v??''));
  if(rows.length>15000)throw Error('Plus de 15 000 lignes : découpe le fichier en plusieurs exports.');
 }
 return rows;
}
export async function readExcel(file){
 if(file.size>25*1024*1024)throw Error('Fichier limité à 25 Mo.');
 if(/\.csv$/i.test(file.name)){
  const raw=new Uint8Array(await file.arrayBuffer());let text=new TextDecoder('utf-8',{fatal:false}).decode(raw).replace(/^\uFEFF/,'');
  if(text.includes('\uFFFD'))text=new TextDecoder('windows-1252').decode(raw);
  const delimiter=(text.split(/\r?\n/)[0].match(/;/g)||[]).length>=(text.split(/\r?\n/)[0].match(/,/g)||[]).length?';':',';
  const rows=[];let value='',cols=[],quoted=false;
  for(let i=0;i<text.length;i++){
   const ch=text[i];if(ch==='"'){if(quoted&&text[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}
   else if(!quoted&&ch===delimiter){cols.push(value);value='';}
   else if(!quoted&&(ch==='\n'||ch==='\r')){if(ch==='\r'&&text[i+1]==='\n')i++;cols.push(value);value='';if(cols.some(x=>x.trim()))rows.push(cols);cols=[];}
   else value+=ch;
  }
  cols.push(value);if(cols.some(x=>x.trim()))rows.push(cols);
  return {sheets:[{name:'CSV',rows}]};
 }
 if(!/\.xlsx$|\.xlsm$/i.test(file.name))throw Error('Format accepté : .xlsx, .xlsm ou .csv. Les .xls anciens doivent être convertis en .xlsx.');
 const z=unzipEntries(await file.arrayBuffer());
 const w=await z.file('xl/workbook.xml');if(!w)throw Error('Classeur Excel sans workbook.xml.');
 const rel=await z.file('xl/_rels/workbook.xml.rels');if(!rel)throw Error('Relations Excel introuvables.');
 const relations=new Map(byLocal(asDocument(rel),'Relationship').map(x=>[x.getAttribute('Id'),x.getAttribute('Target')]));
 const sharedXml=await z.file('xl/sharedStrings.xml');
 const shared=sharedXml?byLocal(asDocument(sharedXml),'si').map(x=>byLocal(x,'t').map(n=>n.textContent).join('')):[];
 const sheets=[];
 for(const sheet of byLocal(asDocument(w),'sheet')){
  const rid=sheet.getAttribute('r:id')||sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
  let target=relations.get(rid);if(!target)continue;
  target=target.startsWith('/')?target.slice(1):target.startsWith('xl/')?target:'xl/'+target;
  const xml=await z.file(target);if(!xml)continue;
  const rows=toMatrix(xml,shared);if(rows.length)sheets.push({name:sheet.getAttribute('name')||`Feuille ${sheets.length+1}`,rows});
 }
 if(!sheets.length)throw Error('Aucune feuille lisible : utilise un export CSV UTF-8.');
 return {sheets};
}
