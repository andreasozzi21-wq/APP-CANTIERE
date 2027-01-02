const $ = s => document.querySelector(s);
const todayISO = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
const cloneData = value => typeof structuredClone==='function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
const defaultData = {siteName:'APP CANTIERE',works:[], commitments:[], notes:[], monthLinks:{},categories:[{id:'cat1',name:'Sopralluogo',color:'#3978a8'},{id:'cat2',name:'Riunione',color:'#8a63a8'},{id:'cat3',name:'Consegna materiali',color:'#c47b36'},{id:'cat4',name:'Scadenza',color:'#b64d48'}]};
let db = cloneData(defaultData), lastSavedDb = cloneData(defaultData), cursor = new Date();
let editing = null;
let activityDraft = null;
let daySummaryDate = null;
let resumeDaySummaryAfterEditor = false;
let saveQueue = Promise.resolve();
let saveRequestNumber = 0;
let blockedData = null; // dati salvati non validi: non vanno mai sovrascritti
const BLOCKED_MSG='I dati salvati su questo dispositivo non superano i controlli di sicurezza. Non sono stati modificati. Usa "Esporta backup JSON" per conservarne una copia.';
const withDefaults=d=>d&&Object.getPrototypeOf(d)===Object.prototype&&Array.isArray(d.works)?{commitments:[],notes:[],categories:cloneData(defaultData.categories),...d}:d;

function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open('app-cantiere-db',1);req.onupgradeneeded=()=>req.result.createObjectStore('state');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function load(){
 try{
  const d=await openDB();
  try{
   const tx=d.transaction('state','readonly');
   const req=tx.objectStore('state').get('main');
   const stored=await new Promise((resolve,reject)=>{
    let result;
    req.onsuccess=()=>{result=req.result;};
    req.onerror=()=>reject(req.error||new Error('Lettura IndexedDB non riuscita'));
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(tx.error||new Error('Lettura IndexedDB annullata'));
    tx.onerror=()=>reject(tx.error||new Error('Errore lettura IndexedDB'));
   });
   if(stored!==undefined){try{db=validateBackupData(withDefaults(stored));}catch{blockedData=stored;db=cloneData(defaultData);}}
  }finally{d.close();}
 }catch(e){
  let raw=null;
  try{raw=localStorage.getItem('app-cantiere-backup');if(raw)db=validateBackupData(withDefaults(JSON.parse(raw)));else db=cloneData(defaultData);}
  catch{blockedData=raw;db=cloneData(defaultData);}
 }
 lastSavedDb=cloneData(db);
 render();
 if(blockedData!==null)alert(BLOCKED_MSG);
}
function save(replaceBlocked=false){
 if(blockedData!==null&&!replaceBlocked){db=cloneData(lastSavedDb);render();alert(BLOCKED_MSG);return Promise.resolve(false);}
 const requestNumber=++saveRequestNumber;
 let snapshot;
 try{snapshot=cloneData(db);}
 catch(e){
  if(requestNumber===saveRequestNumber){db=cloneData(lastSavedDb);render();alert('Impossibile preparare i dati per il salvataggio. Le modifiche non salvate sono state annullate.');}
  return Promise.resolve(false);
 }
 const operation=saveQueue.then(async()=>{
  try{
   snapshot=validateBackupData(snapshot);
   let d=null;
   try{d=await openDB();}catch{}
   if(!d){
    localStorage.setItem('app-cantiere-backup',JSON.stringify(snapshot));
   }else{
    try{
     const tx=d.transaction('state','readwrite');
     tx.objectStore('state').put(snapshot,'main');
     await new Promise((resolve,reject)=>{
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error||new Error('Transazione annullata'));
      tx.onerror=()=>reject(tx.error||new Error('Errore transazione'));
     });
    }finally{d.close();}
   }
   lastSavedDb=cloneData(snapshot);
   render();
   return true;
  }catch(e){
   if(requestNumber===saveRequestNumber){
    db=cloneData(lastSavedDb);
    render();
    alert('Salvataggio non riuscito. Le modifiche non salvate sono state annullate; i dati salvati in precedenza sono stati mantenuti.');
   }
   return false;
  }
 });
 saveQueue=operation.catch(()=>false);
 return operation;
}
const fmt = s => s ? new Date(s+'T12:00:00').toLocaleDateString('it-IT',{day:'numeric',month:'short',year:'numeric'}) : '';
function workIntervals(w){const raw=[{start:w.start,end:w.end},...(Array.isArray(w.intervals)?w.intervals:[])];return raw.filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.start||'')&&/^\d{4}-\d{2}-\d{2}$/.test(x.end||'')&&x.end>=x.start).map(x=>({start:x.start,end:x.end}));}
function workIntervalsText(w){return workIntervals(w).map((r,i)=>`${i+1}° intervallo: ${fmt(r.start)} – ${fmt(r.end)}`).join(' · ');}
function workOverallPeriodText(w){const ranges=workIntervals(w);if(!ranges.length)return '';const first=ranges.reduce((a,r)=>r.start<a?r.start:a,ranges[0].start);const last=ranges.reduce((a,r)=>r.end>a?r.end:a,ranges[0].end);return `${fmt(first)} – ${fmt(last)}`;}
function workCalendarIntervals(w){const sorted=workIntervals(w).slice().sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end)),merged=[];sorted.forEach(r=>{const last=merged[merged.length-1];if(last&&r.start<=shiftDate(last.end,1)){if(r.end>last.end)last.end=r.end;}else merged.push({...r});});return merged;}
// Nei festivi le barre si interrompono, ma un periodo fatto solo di giorni festivi va mostrato.
function isWorkVisibleOn(w,iso){if(!isNonWorkingDate(iso))return isWorkScheduledOn(w,iso);return workIntervals(w).some(r=>{if(r.start>iso||r.end<iso)return false;for(let d=r.start;d<=r.end;d=shiftDate(d,1))if(!isNonWorkingDate(d))return false;return true;});}
function isWorkScheduledOn(w,iso){return workIntervals(w).some(r=>r.start<=iso&&r.end>=iso);}
const workTypePrefixes = {presa_visione:'P.V', lavoro:'', riunione:'MEET', offerta:'OFFERT.', ferie:'FERIE'};
const workPalette = ['#795548','#F57C00','#FFC107','#F9E547','#A3D900','#2E7D32','#00A86B','#008C8C','#00A6D6','#29B6F6','#1565C0','#3949AB','#6A1B9A','#9C27B0','#607D8B'];
const FERIE_COLOR = '#D32F2F';
const timedWorkTypes = ['presa_visione','offerta','riunione'];
// Tipologie di lavoro: quelle di partenza si possono rinominare, altre si aggiungono.
const DEFAULT_WORK_TYPES=[{id:'presa_visione',name:'Presa visione',prefix:'P.V',timed:true},{id:'lavoro',name:'Lavoro',prefix:'',timed:false},{id:'riunione',name:'Riunione',prefix:'MEET',timed:true},{id:'offerta',name:'Offerta',prefix:'OFFERT.',timed:true},{id:'ferie',name:'Ferie',prefix:'FERIE',timed:false}];
function workTypes(){const saved=db?.workTypes||[];return [...DEFAULT_WORK_TYPES.map(d=>saved.find(t=>t.id===d.id)||d),...saved.filter(t=>!DEFAULT_WORK_TYPES.some(d=>d.id===t.id))].filter(t=>!t.removed);}
function syncWorkTypes(){timedWorkTypes.length=0;workTypes().forEach(t=>{workTypePrefixes[t.id]=escapeHTML(t.prefix||'');if(t.timed)timedWorkTypes.push(t.id);});}
const quarterMinutes = ['00','15','30','45'];
// Festività nazionali italiane (escluse quelle comunali/locali).
const holidayCache = new Map();
function easterSunday(year){const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=((h+l-7*m+114)%31)+1;return new Date(year,month-1,day);}
function nationalHolidays(year){if(holidayCache.has(year))return holidayCache.get(year);const dates=[`${year}-01-01`,`${year}-01-06`,`${year}-04-25`,`${year}-05-01`,`${year}-06-02`,`${year}-08-15`,`${year}-11-01`,`${year}-12-08`,`${year}-12-25`,`${year}-12-26`];const easter=easterSunday(year);const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;dates.push(iso(easter));const monday=new Date(easter);monday.setDate(monday.getDate()+1);dates.push(iso(monday));const set=new Set(dates);holidayCache.set(year,set);return set;}
function italianHolidayName(iso){const fixed={'01-01':'Capodanno','01-06':'Epifania','04-25':'Festa della Liberazione','05-01':'Festa dei Lavoratori','06-02':'Festa della Repubblica','08-15':'Ferragosto','11-01':'Tutti i Santi','12-08':'Immacolata Concezione','12-25':'Natale','12-26':'Santo Stefano'};const key=iso.slice(5);if(fixed[key])return fixed[key];const d=new Date(iso+'T12:00:00');return d.getDay()===0?'Pasqua':'Lunedì dell’Angelo';}
function isNonWorkingDate(iso){const d=new Date(iso+'T12:00:00');return d.getDay()===0||d.getDay()===6||nationalHolidays(d.getFullYear()).has(iso);}
function shiftDate(iso,days){const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+days);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function nextWorkingDate(iso){while(isNonWorkingDate(iso))iso=shiftDate(iso,1);return iso;}
function workingDaysBetween(start,end){let count=0;for(let d=start;d<=end;d=shiftDate(d,1))if(!isNonWorkingDate(d))count++;return Math.max(1,count);}
function addWorkingDays(start,count){let date=nextWorkingDate(start),added=0;while(added<count){if(!isNonWorkingDate(date))added++;if(added<count)date=shiftDate(date,1);}return date;}
function timeSelects(prefix,value){const [hour,minute]=(value||'09:00').split(':');return `<div class="time-pair"><select name="${prefix}Hour" aria-label="Ora ${prefix==='start'?'inizio':'fine'}">${Array.from({length:24},(_,h)=>String(h).padStart(2,'0')).map(h=>`<option value="${h}" ${h===hour?'selected':''}>${h}</option>`).join('')}</select><span>:</span><select name="${prefix}Minute" aria-label="Minuti ${prefix==='start'?'inizio':'fine'}">${quarterMinutes.map(m=>`<option value="${m}" ${m===minute?'selected':''}>${m}</option>`).join('')}</select></div>`;}
function workTimeField(item,selectedType){const visible=timedWorkTypes.includes(selectedType);return `<div class="field work-time-field ${visible?'':'hidden'}"><label>Orario</label><div class="work-time-row"><div><span class="time-caption">Inizio</span>${timeSelects('start',item?.startTime||'09:00')}</div><div><span class="time-caption">Fine</span>${timeSelects('end',item?.endTime||'10:00')}</div></div><p class="work-color-hint">Puoi scegliere ore intere e minuti a intervalli di 15 minuti.</p></div>`;}
function readableTextColor(hex){const n=parseInt(hex.slice(1),16),r=n>>16,g=(n>>8)&255,b=n&255;const linear=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;};return .2126*linear(r)+.7152*linear(g)+.0722*linear(b)>.42?'#263238':'#ffffff';}
const fmtPickerDate = s => { if(!s)return ''; const d=new Date(s+'T12:00:00'); const weekdays=['Dom.','Lun.','Mar.','Mer.','Gio.','Ven.','Sab.']; const months=['Gen','Feb','Mar','Apr','Mag','Giu','Lug','Ago','Set','Ott','Nov','Dic']; return `${weekdays[d.getDay()]} ${d.getDate()} - ${months[d.getMonth()]} - ${d.getFullYear()}`; };
const escapeHTML = s => String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeColor = value => typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value) ? value : '#657f91';
// Attività aperte prima (per data prevista), completate dopo (per data/ora di completamento).
function sortTaskRows(items,dateField){return items.map((item,index)=>({item,index})).sort((a,b)=>{const ad=!!a.item.done,bd=!!b.item.done;if(ad!==bd)return ad?1:-1;if(!ad){const da=a.item[dateField]||'9999-12-31',db=b.item[dateField]||'9999-12-31';return da.localeCompare(db)||a.index-b.index;}const ta=Number(a.item.completedAt)||Number.MAX_SAFE_INTEGER,tb=Number(b.item.completedAt)||Number.MAX_SAFE_INTEGER;return ta-tb||a.index-b.index;}).map(x=>x.item);}
function render(){syncWorkTypes();renderCalendar();renderWorks();renderNotes();renderSiteName();renderLinks();renderWorkTypes();}
function switchView(v){document.querySelectorAll('.view').forEach(x=>x.classList.add('hidden'));$('#'+v+'View').classList.remove('hidden');document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x.dataset.view===v));document.querySelector('.notes-book-button').classList.toggle('active',v==='notes');document.querySelector('.works-top-button').classList.toggle('active',v==='works');document.querySelector('.calendar-top-button').classList.toggle('active',v==='calendar');}
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>switchView(b.dataset.view));
document.querySelector('.calendar-top-button').onclick=()=>switchView('calendar');
document.querySelector('.works-top-button').onclick=()=>switchView('works');
document.querySelector('.settings-gear').onclick=()=>switchView('settings');
document.querySelector('.notes-book-button').onclick=()=>switchView('notes');
function renderSiteName(){const name=(db.siteName||'APP CANTIERE').trim()||'APP CANTIERE';$('#siteNameHeading').textContent=name;$('#siteNameInput').value=name;}
$('#siteNameForm').onsubmit=e=>{e.preventDefault();const name=$('#siteNameInput').value.trim();if(!name)return;db.siteName=name;save();};
$('#siteNameCancel').onclick=()=>renderSiteName();
// Viste: 2 settimane, 1-3 mesi a griglia, 6-12 mesi in piccolo.
const VIEW_NAMES={week:'2 SETTIMANE',month:'MESE',m2:'BIMESTRE',m3:'TRIMESTRE',m6:'SEMESTRE',year:'ANNO'};
var calendarMode;
try{calendarMode=localStorage.getItem('app-cantiere-view');}catch{}
if(!VIEW_NAMES[calendarMode])calendarMode='month';
const thursdayOf=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()-((d.getDay()+6)%7)+3,12);
const isoWeek=t=>Math.floor((Date.UTC(t.getFullYear(),t.getMonth(),t.getDate())-Date.UTC(t.getFullYear(),0,1))/604800000)+1;
const longMonth=d=>d.toLocaleDateString('it-IT',{month:'long'}).toUpperCase();
function updateCalendarTitle(isWeek){
 const label=$('#monthLabel');$('#calendarView').classList.toggle('week-view',isWeek);
 if(!isWeek){label.textContent=cursor.toLocaleDateString('it-IT',{month:'long',year:'numeric'});return;}
 const a=cursor,b=new Date(a.getFullYear(),a.getMonth(),a.getDate()+7,12),n=d=>Math.ceil(d.getDate()/7)+'ª';
 const top=a.getMonth()===b.getMonth()?`${n(a)} - ${n(b)} W ${longMonth(a)} ${a.getFullYear()}`:`${n(a)} W ${longMonth(a).slice(0,3)} - ${n(b)} W ${longMonth(b).slice(0,3)} ${b.getFullYear()}`;
 const low=a.getFullYear()===b.getFullYear()?`W ${isoWeek(a)} - ${isoWeek(b)} ${a.getFullYear()}`:`W ${isoWeek(a)} ${a.getFullYear()} - ${isoWeek(b)} ${b.getFullYear()}`;
 label.innerHTML=`<span class="week-title">${top}</span><small>${low}</small>`;
}
// La settimana corrente sta sotto quella precedente.
function weekWindowFor(date){const t=thursdayOf(date);t.setDate(t.getDate()-7);return t;}
function setCalendarMode(mode){
 const today=new Date(),shown=calendarMode==='week'?new Date(cursor.getFullYear(),cursor.getMonth(),cursor.getDate()+7,12):new Date(cursor);
 const current=shown.getFullYear()===today.getFullYear()&&shown.getMonth()===today.getMonth();
 if(mode==='week')cursor=weekWindowFor(current?today:new Date(shown.getFullYear(),shown.getMonth(),11,12));
 else cursor=new Date(shown.getFullYear(),shown.getMonth(),1,12);
 calendarMode=mode;try{localStorage.setItem('app-cantiere-view',mode);}catch{}renderCalendar();
}
function openMonth(y,m){cursor=new Date(y,m,1,12);calendarMode='month';try{localStorage.setItem('app-cantiere-view','month');}catch{}renderCalendar();}
function workDaysMap(){
 const map={},add=(iso,color)=>{(map[iso]||(map[iso]=[])).includes(color)||map[iso].push(color);};
 db.works.forEach(w=>[w,...(w.intervals||[])].forEach(r=>{if(!r.start||!r.end)return;for(let d=r.start,i=0;d<=r.end&&i<800;d=shiftDate(d,1),i++)if(!isNonWorkingDate(d)||r.start===r.end)add(d,safeColor(w.workType==='ferie'?FERIE_COLOR:w.color));}));
 db.commitments.forEach(c=>c.date&&add(c.date,'#667985'));
 return map;
}
function miniMonth(y,m,days){
 const offset=(new Date(y,m,1).getDay()+6)%7,count=new Date(y,m+1,0).getDate(),today=todayISO();
 let cells=['L','M','M','G','V','S','D'].map(x=>`<b>${x}</b>`).join('')+'<span></span>'.repeat(offset);
 for(let d=1;d<=count;d++){const iso=`${y}-${String(m+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
  cells+=`<span class="${isNonWorkingDate(iso)?'off':''}${iso===today?' now':''}">${d}<i>${(days[iso]||[]).slice(0,3).map(c=>`<u style="background:${c}"></u>`).join('')}</i></span>`;}
 return `<div class="mini-grid">${cells}</div>`;
}
function renderCalendar(){
 const size={m2:2,m3:3,m6:6,year:12}[calendarMode];
 $('#calendarView').classList.toggle('multi-view',!!size);
 let host=$('#multiView');if(!host){host=document.createElement('div');host.id='multiView';$('#calendar').closest('.calendar-wrap').after(host);}
 if(!size){host.innerHTML='';return renderGrid();}
 const mode=calendarMode,year=cursor.getFullYear(),first=mode==='year'?0:cursor.getMonth(),days=size>3?workDaysMap():null;
 const months=Array.from({length:size},(_,i)=>new Date(year,first+i,1,12));
 const blocks=months.map(d=>{
  let body;
  if(size>3)body=miniMonth(d.getFullYear(),d.getMonth(),days);
  else{calendarMode='month';cursor=new Date(d);renderGrid();const g=$('#calendar'),weeks=Number(g.style.getPropertyValue('--weeks'))||5;body=`<div class="calendar mini-cal" style="grid-template-rows:auto repeat(${weeks},minmax(0,1fr))">${g.innerHTML}</div>`;}
  return `<div class="month-block" role="button" tabindex="0" data-y="${d.getFullYear()}" data-m="${d.getMonth()}"><h3>${longMonth(d)} ${d.getFullYear()}</h3>${body}</div>`;
 });
 calendarMode=mode;cursor=new Date(year,mode==='year'?cursor.getMonth():first,1,12);
 $('#calendarView').classList.remove('week-view');
 const last=months[size-1];
 $('#monthLabel').textContent=mode==='year'?String(year):year===last.getFullYear()?`${longMonth(months[0])} - ${longMonth(last)} ${year}`:`${longMonth(months[0]).slice(0,3)} ${year} - ${longMonth(last).slice(0,3)} ${last.getFullYear()}`;
 updateMonthLinkButton();
 host.className='view-'+mode;host.innerHTML=blocks.join('');
 host.querySelectorAll('.month-block').forEach(el=>{const go=()=>openMonth(Number(el.dataset.y),Number(el.dataset.m));el.onclick=go;el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go();}};});
}
function renderGrid(){
 const isWeek=calendarMode==='week';
 // In vista settimana il cursore è il giovedì: decide mese e anno della settimana.
 if(isWeek)cursor=thursdayOf(cursor);
 const y=cursor.getFullYear(),m=cursor.getMonth(),first=new Date(y,m,1);
 // Griglia lunedì-domenica: parte dal lunedì della prima settimana e termina
 // la domenica dell'ultima settimana che contiene un giorno del mese.
 const offset=(first.getDay()+6)%7;
 const start=isWeek?new Date(y,m,cursor.getDate()-3):new Date(y,m,1-offset);
 const daysInMonth=new Date(y,m+1,0).getDate();
 const weekCount=isWeek?2:Math.ceil((offset+daysInMonth)/7);
 updateCalendarTitle(isWeek);
 updateMonthLinkButton();
 const names=['Lun','Mar','Mer','Gio','Ven','Sab','Dom'];let html=names.map(n=>`<div class="weekday">${n}</div>`).join('');
 const weeks=[];
 for(let week=0;week<weekCount;week++){
  const days=[];
  for(let col=0;col<7;col++){
   const d=new Date(start);d.setDate(start.getDate()+week*7+col);
   const iso=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
   days.push({date:d,iso,col});
  }
  weeks.push(days);
 }
 // Assegna le righe una sola volta sull'intero mese visibile, ordinando i lavori
 // per data d'inizio. Una riga torna disponibile dal giorno successivo alla fine
 // del lavoro; la stessa riga viene poi mantenuta in tutte le settimane.
 const calendarStart=weeks[0][0].iso,calendarEnd=weeks[weeks.length-1][6].iso;
 const monthWorks=db.works.filter(w=>workCalendarIntervals(w).some(r=>r.start<=calendarEnd&&r.end>=calendarStart))
  .slice().sort((a,b)=>workIntervals(a).map(r=>r.start).sort()[0].localeCompare(workIntervals(b).map(r=>r.start).sort()[0])||a.title.localeCompare(b.title));
 // Le linee dei lavori e quelle delle attività fuori periodo condividono
 // un'unica assegnazione globale delle corsie: la posizione resta stabile
 // per tutte le settimane e non si creano righe duplicate per attività sovrapposte.
 const extensionGroups=[];
 db.works.forEach(w=>{
  const covered=new Set();
  const activities=[...(w.tasks||[]),...(w.extraActivities||[])];
  activities.forEach(activity=>{
   const start=activity.startDate||activity.date||'',end=activity.endDate||activity.date||start;
   if(!start||!end||end<calendarStart||start>calendarEnd)return;
   const clippedStart=start<calendarStart?calendarStart:start,clippedEnd=end>calendarEnd?calendarEnd:end;
   const explicitlySingleDay=start===end;
   for(let date=clippedStart;date<=clippedEnd;date=shiftDate(date,1)){
    const inside=isWorkScheduledOn(w,date);
    const explicitNonWorking=explicitlySingleDay&&date===start&&isNonWorkingDate(date);
    if(!inside&&(!isNonWorkingDate(date)||explicitNonWorking))covered.add(date);
   }
  });
  if(covered.size){const dates=[...covered].sort();extensionGroups.push({work:w,start:dates[0],end:dates[dates.length-1],dates,lane:-1});}
 });
 // Assegnazione unica di corsia a lavori e gruppi di attività. Gli intervalli
 // di uno stesso lavoro fuori periodo condividono la corsia anche se interrotti
 // da fine settimana/festività.
 const laneItems=[...monthWorks.map(work=>{const ranges=workCalendarIntervals(work);return {kind:'work',work,start:ranges.map(r=>r.start).sort()[0],end:ranges.map(r=>r.end).sort().at(-1)};}),...extensionGroups.map(group=>({kind:'extension',group,work:group.work,start:group.start,end:group.end}))]
  .sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end)||(a.kind==='work'?-1:1));
 const laneEnds=[],workLanes=new Map(),extensionLanes=new Map();
 laneItems.forEach(item=>{let lane=laneEnds.findIndex(end=>end<item.start);if(lane<0){lane=laneEnds.length;laneEnds.push('');}laneEnds[lane]=item.end;if(item.kind==='work')workLanes.set(item.work.id,lane);else extensionLanes.set(item.group,lane);});
 const totalLanes=laneEnds.length;
 const extensionBlocks=[];
 extensionGroups.forEach(group=>{
  const lane=extensionLanes.get(group);let runStart=null,runEnd=null;
  for(let date=group.start;date<=group.end;date=shiftDate(date,1)){
   const included=group.dates.includes(date);
   if(!included){if(runStart){extensionBlocks.push({work:group.work,start:runStart,end:runEnd,lane});runStart=null;runEnd=null;}}
   else{if(!runStart)runStart=date;runEnd=date;}
  }
  if(runStart)extensionBlocks.push({work:group.work,start:runStart,end:runEnd,lane});
 });
 for(const days of weeks){
  const weekStart=days[0].iso,weekEnd=days[6].iso;
  const activeWorks=[];
  const activeExtensions=extensionBlocks.filter(block=>block.start<=weekEnd&&block.end>=weekStart).map(block=>{
   const start=block.start<weekStart?weekStart:block.start,end=block.end>weekEnd?weekEnd:block.end;
   return {...block,start,end,firstCol:days.findIndex(d=>d.iso===start),lastCol:days.findIndex(d=>d.iso===end)};
  });
  monthWorks.forEach(w=>{
   const lane=workLanes.get(w.id);
   workCalendarIntervals(w).filter(r=>r.start<=weekEnd&&r.end>=weekStart).forEach(range=>{
    const clippedStart=range.start<weekStart?weekStart:range.start,clippedEnd=range.end>weekEnd?weekEnd:range.end;
    let runStart=null,runEnd=null;
    for(let date=clippedStart;date<=clippedEnd;date=shiftDate(date,1)){
     if(isNonWorkingDate(date)&&!isWorkVisibleOn(w,date)){
      if(runStart){activeWorks.push({work:w,start:runStart,end:runEnd,lane,showLabel:true});runStart=null;runEnd=null;}
     }else{if(!runStart)runStart=date;runEnd=date;}
    }
    if(runStart)activeWorks.push({work:w,start:runStart,end:runEnd,lane,showLabel:true});
   });
  });
  for(const seg of activeWorks){
   seg.firstCol=days.findIndex(d=>d.iso===seg.start);seg.lastCol=days.findIndex(d=>d.iso===seg.end);
  }
  const reserve=totalLanes*22+8;
  // Numero della settimana secondo lo standard ISO 8601 (settimana da lunedì).
  const thursday=new Date(days[3].date);
  const weekYear=thursday.getFullYear();
  const firstThursday=new Date(weekYear,0,4);
  firstThursday.setDate(firstThursday.getDate()-((firstThursday.getDay()+6)%7)+3);
  const weekNumber=1+Math.round((thursday-firstThursday)/(7*24*60*60*1000));
  html+=`<div class="week-row" style="--work-lanes:${totalLanes};--work-reserve:${reserve}px"><div class="week-marker" aria-label="Settimana ${weekNumber}">sett. ${weekNumber}</div>`;
  for(const day of days){
   const iso=day.iso,inMonth=day.date.getMonth()===m;
   const holiday=nationalHolidays(day.date.getFullYear()).has(iso);const holidayName=holiday?italianHolidayName(iso):'';html+=`<div class="day ${inMonth?'':'other'} ${iso===todayISO()?'today':''} ${holiday?'holiday':''}" data-date="${iso}" ${holiday?`title="${holidayName}"`:''}><div class="daynum">${(day.date.getDate()===1||day.date.getDate()===new Date(day.date.getFullYear(),day.date.getMonth()+1,0).getDate())?`${day.date.getDate()}<span class="daylong">-${day.date.toLocaleDateString('it-IT',{month:'long'}).toLowerCase()}-${day.date.getFullYear()}</span>`:day.date.getDate()}</div>`;
   db.commitments.filter(c=>c.date===iso).forEach(c=>{const cat=db.categories.find(x=>x.id===c.categoryId);html+=`<button class="eventbar commitment" style="border-left:4px solid ${safeColor(cat?.color||'#3978a8')}" data-open-commit="${escapeHTML(c.id)}">${escapeHTML(c.title)}</button>`;});
   html+='</div>';
  }
  activeWorks.forEach(seg=>{
   const w=seg.work;
   const prefix=workTypePrefixes[w.workType||'lavoro']||'';
   const isFerie=(w.workType||'lavoro')==='ferie';
   const barColor=isFerie?'rgba(211,47,47,.13)':safeColor(w.color||'#1976D2');
   const textColor=isFerie?FERIE_COLOR:readableTextColor(barColor);
   html+=`<button class="eventbar workbar-segment ${isFerie?'ferie-workbar':''}" style="background:${barColor};color:${textColor};left:${seg.firstCol*100/7}%;width:${(seg.lastCol-seg.firstCol+1)*100/7}%;bottom:calc(4px + ${totalLanes-1-seg.lane} * var(--lane-h,22px))" data-open-work="${escapeHTML(w.id)}" title="${escapeHTML((prefix?prefix+' ':'')+w.title)}">${seg.showLabel&&prefix?`<strong class="work-type-prefix">${prefix}</strong>`:''}${seg.showLabel?escapeHTML(w.title):''}${seg.showLabel&&w.startTime&&w.endTime?` <span class="workbar-time">· ${escapeHTML(w.startTime)}–${escapeHTML(w.endTime)}</span>`:''}</button>`;
  });
  activeExtensions.forEach(seg=>{
   const w=seg.work,prefix=workTypePrefixes[w.workType||'lavoro']||'';
   const isFerie=(w.workType||'lavoro')==='ferie';
   const barColor=isFerie?'rgba(211,47,47,.13)':safeColor(w.color||'#1976D2');
   const textColor=isFerie?FERIE_COLOR:readableTextColor(barColor);
   const activityNames=[...(w.tasks||[]).filter(a=>(a.startDate||a.date||'')<=seg.end&&(a.endDate||a.date||a.startDate||'')>=seg.start).map(a=>a.text||'Attività giornaliera'),...(w.extraActivities||[]).filter(a=>(a.startDate||a.date||'')<=seg.end&&(a.endDate||a.date||a.startDate||'')>=seg.start).map(a=>a.title||'Attività extra commessa')];
   const title=(prefix?prefix+' ':'')+w.title;
   html+=`<button class="eventbar workbar-segment activity-extension-segment ${isFerie?'ferie-workbar':''}" style="background:${barColor};color:${textColor};left:${seg.firstCol*100/7}%;width:${(seg.lastCol-seg.firstCol+1)*100/7}%;bottom:calc(4px + ${totalLanes-1-seg.lane} * var(--lane-h,22px))" data-open-work="${escapeHTML(w.id)}" title="${escapeHTML(title+' · '+activityNames.join(', '))}">${prefix?`<strong class="work-type-prefix">${prefix}</strong>`:''}${escapeHTML(w.title)}</button>`;
  });
  html+='</div>';
 }
 $('#calendar').innerHTML=html;
 $('#calendar').style.setProperty('--weeks',weekCount);
 $('#calendar').querySelectorAll('[data-open-work]').forEach(b=>b.onclick=()=>{if(Date.now()<(window.__dragClickBlock||0))return;showWork(b.dataset.openWork);});
 $('#calendar').querySelectorAll('[data-open-commit]').forEach(b=>b.onclick=()=>{if(Date.now()<(window.__dragClickBlock||0))return;editItem('commitment',b.dataset.openCommit);});
 $('#calendar').querySelectorAll('.day').forEach(cell=>cell.onclick=e=>{if(e.target.closest('button'))return;openDaySummary(cell.dataset.date);});
 $('#legend').innerHTML=db.categories.map(c=>`<span><i class="dot" style="background:${safeColor(c.color)}"></i>${escapeHTML(c.name)}</span>`).join('')+`<span><i class="dot" style="background:#657f91"></i>Lavori</span>`;
}
function openDaySummary(iso){
 daySummaryDate=iso;
 const dateLabel=new Date(iso+'T12:00:00').toLocaleDateString('it-IT',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 $('#daySummaryTitle').textContent='Lavori del giorno';$('#daySummaryDate').textContent=dateLabel.charAt(0).toUpperCase()+dateLabel.slice(1);
 const entries=[];
 const tint=color=>{const match=/^#([0-9a-f]{6})$/i.exec(color||'');if(!match)return 'rgba(101,127,145,.13)';const n=parseInt(match[1],16);return `rgba(${n>>16},${(n>>8)&255},${n&255},.14)`;};
 const borderTint=color=>{const match=/^#([0-9a-f]{6})$/i.exec(color||'');if(!match)return 'rgba(101,127,145,.45)';const n=parseInt(match[1],16);return `rgba(${n>>16},${(n>>8)&255},${n&255},.55)`;};
 const workLabel=w=>{const type=w.workType||'lavoro',prefix=workTypePrefixes[type]||'';return `${prefix?prefix+' ':''}${w.title||'Lavoro senza nome'}`;};
 db.works.forEach(w=>{
  const workType=w.workType||'lavoro',isFerie=workType==='ferie',workColor=isFerie?'#D32F2F':(w.color||'#1976D2');
  const workBg=isFerie?'rgba(211,47,47,.13)':tint(workColor),workBorder=isFerie?'rgba(211,47,47,.55)':borderTint(workColor);
  if(isWorkVisibleOn(w,iso))entries.push({kind:'work',id:w.id,title:workLabel(w),subtitle:`Lavoro · ${workIntervalsText(w)}`,parent:w.title,background:workBg,borderColor:workBorder});
  (w.tasks||[]).forEach(a=>{const start=a.startDate||a.date||'',end=a.endDate||a.date||start;if(start&&start<=iso&&end>=iso){const prefix=workTypePrefixes[workType]||'';entries.push({kind:'daily',id:a.id,workId:w.id,title:a.text||'Attività giornaliera',subtitle:`Attività giornaliera · ${prefix?prefix+' ':''}${w.title}${a.done?' · Completata':''}`,parent:w.title,background:workBg,borderColor:workBorder});}});
  (w.extraActivities||[]).forEach(a=>{const start=a.startDate||a.date||'',end=a.endDate||a.date||start;if(start&&start<=iso&&end>=iso){const prefix=workTypePrefixes[workType]||'';entries.push({kind:'extra',id:a.id,workId:w.id,title:a.title||'Attività extra',subtitle:`Attività extra commessa · ${prefix?prefix+' ':''}${w.title}${a.done?' · Completata':''}`,parent:w.title,background:workBg,borderColor:workBorder});}});
 });
 db.commitments.filter(c=>c.date===iso).forEach(c=>{const cat=db.categories.find(x=>x.id===c.categoryId),color=cat?.color||'#3978a8';entries.push({kind:'commitment',id:c.id,title:c.title,subtitle:`Impegno${c.time?' · '+c.time:''}`,parent:'',background:tint(color),borderColor:borderTint(color)});});
 const body=$('#daySummaryBody');
 body.innerHTML=entries.length?entries.map(x=>`<button type="button" class="day-summary-item" style="background:${x.background};border-color:${x.borderColor}" data-summary-kind="${escapeHTML(x.kind)}" data-summary-id="${escapeHTML(x.id)}" ${x.workId?`data-summary-work="${escapeHTML(x.workId)}"`:''}><span class="day-summary-item-main"><strong>${escapeHTML(x.title)}</strong><small>${escapeHTML(x.subtitle)}</small></span><span class="day-summary-chevron" aria-hidden="true">›</span></button>`).join(''):'<p class="hint day-summary-empty">Nessun lavoro, attività o impegno programmato per questa giornata.</p>';
 if(!$('#daySummaryDialog').open)$('#daySummaryDialog').showModal();
}
$('#daySummaryAddWork').onclick=()=>{const date=daySummaryDate;if(!date)return;resumeDaySummaryAfterEditor=true;$('#daySummaryDialog').close();editItem('work',null,date);};
$('#daySummaryClose').onclick=()=>{resumeDaySummaryAfterEditor=false;daySummaryDate=null;$('#daySummaryDialog').close();};
$('#daySummaryBody').onclick=e=>{const item=e.target.closest('[data-summary-kind]');if(!item)return;const {summaryKind:kind,summaryId:id,summaryWork:workId}=item.dataset;resumeDaySummaryAfterEditor=false;daySummaryDate=null;$('#daySummaryDialog').close();if(kind==='work')showWork(id);else if(kind==='daily')openDailyActivity(workId,id);else if(kind==='extra')openExtraActivity(workId,id);else if(kind==='commitment')editItem('commitment',id);};
$('#editor').addEventListener('close',()=>{if(resumeDaySummaryAfterEditor&&daySummaryDate&&!$('#daySummaryDialog').open){resumeDaySummaryAfterEditor=false;openDaySummary(daySummaryDate);}});
const jumpMonths=['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
const jumpDialog=$('#calendarJumpDialog'),jumpMonth=$('#calendarJumpMonth'),jumpYear=$('#calendarJumpYear');
function syncJumpMonth(delta){let index=jumpMonths.findIndex(name=>name.toLocaleLowerCase('it-IT')===jumpMonth.value.trim().toLocaleLowerCase('it-IT'));if(index<0)index=cursor.getMonth();index=(index+delta+12)%12;jumpMonth.value=jumpMonths[index];}
function openCalendarJump(){jumpMonth.value=jumpMonths[cursor.getMonth()];jumpYear.value=String(cursor.getFullYear());jumpMonth.setCustomValidity('');jumpYear.setCustomValidity('');jumpDialog.showModal();}
$('#monthLabel').onclick=openCalendarJump;
$('#monthLabel').onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openCalendarJump();}};
$('#calendarJumpMonthPrev').onclick=()=>syncJumpMonth(-1);$('#calendarJumpMonthNext').onclick=()=>syncJumpMonth(1);
function adjustJumpYear(delta){const raw=jumpYear.value.trim(),y=raw===''?cursor.getFullYear():Number(raw);jumpYear.value=String((Number.isSafeInteger(y)?y:cursor.getFullYear())+delta);}
$('#calendarJumpYearPrev').onclick=()=>adjustJumpYear(-1);$('#calendarJumpYearNext').onclick=()=>adjustJumpYear(1);
function closeCalendarJump(){jumpDialog.close();}
$('#calendarJumpClose').onclick=closeCalendarJump;$('#calendarJumpCancel').onclick=closeCalendarJump;
$('#calendarJumpForm').onsubmit=e=>{e.preventDefault();const year=Number(jumpYear.value),monthText=jumpMonth.value.trim().toLocaleLowerCase('it-IT');let month=jumpMonths.findIndex(name=>name.toLocaleLowerCase('it-IT')===monthText);if(month<0&&/^\d{1,2}$/.test(monthText)){const n=Number(monthText);if(n>=1&&n<=12)month=n-1;}jumpMonth.setCustomValidity(month<0?'Inserisci un mese valido, ad esempio Ottobre.':'');if(!Number.isSafeInteger(year)){jumpYear.setCustomValidity('Inserisci un anno intero valido.');}else{const testDate=new Date(0);testDate.setFullYear(year,Math.max(0,month),1);testDate.setHours(12,0,0,0);jumpYear.setCustomValidity(Number.isNaN(testDate.getTime())?'L’anno inserito non è valido.':'');}if(!jumpMonth.reportValidity()||!jumpYear.reportValidity())return;const target=new Date(0);target.setFullYear(year,month,1);target.setHours(12,0,0,0);cursor=target;closeCalendarJump();renderCalendar();};
jumpMonth.addEventListener('input',()=>jumpMonth.setCustomValidity(''));jumpYear.addEventListener('input',()=>jumpYear.setCustomValidity(''));
const stepCalendar=dir=>{if(calendarMode==='week')cursor.setDate(cursor.getDate()+7*dir);else{cursor.setDate(1);if(calendarMode==='year')cursor.setFullYear(cursor.getFullYear()+dir);else cursor.setMonth(cursor.getMonth()+dir);}renderCalendar();};$('#prevMonth').onclick=()=>stepCalendar(-1);$('#nextMonth').onclick=()=>stepCalendar(1);$('#todayBtn').onclick=()=>{const today=todayISO();cursor=new Date(today+'T12:00:00');if(calendarMode==='week')cursor=weekWindowFor(cursor);renderCalendar();openDaySummary(today)};
// Trascinamento diretto sul calendario: mouse, penna e touch.
let calendarDrag=null;
// Lo spostamento si attiva solo tenendo premuta la barra per LONG_PRESS_MS.
const LONG_PRESS_MS=600;
$('#calendar').addEventListener('pointerdown',e=>{const bar=e.target.closest('[data-open-work],[data-open-commit]');if(!bar||!e.isPrimary||e.button!==0&&e.pointerType==='mouse')return;cancelCalendarDrag();const drag={id:bar.dataset.openWork||bar.dataset.openCommit,type:bar.dataset.openWork?'work':'commitment',x:e.clientX,y:e.clientY,armed:false,moved:false,bar,grab:dayUnder(e.clientX,e.clientY)?.dataset.date};drag.timer=setTimeout(()=>{drag.armed=true;bar.classList.add('drag-armed');const r=bar.getBoundingClientRect(),ghost=bar.cloneNode(true);ghost.removeAttribute('data-open-work');ghost.removeAttribute('data-open-commit');ghost.className='drag-ghost';ghost.style.cssText=`background:${getComputedStyle(bar).backgroundColor};color:${getComputedStyle(bar).color};width:${Math.min(Math.max(r.width,90),180)}px`;document.body.appendChild(ghost);drag.ghost=ghost;moveDragGhost(drag,drag.x,drag.y);document.body.classList.add('calendar-dragging');navigator.vibrate?.(30);},LONG_PRESS_MS);calendarDrag=drag;});
function moveDragGhost(drag,x,y){if(!drag.ghost)return;const w=drag.ghost.offsetWidth,left=Math.max(2,Math.min(innerWidth-w-2,x-w/2));drag.ghost.style.transform=`translate3d(${left}px,${y-52}px,0)`;const day=dayUnder(x,y);if(day!==drag.day){drag.day=day;showDropPreview(drag,day);}}
function cancelCalendarDrag(){if(!calendarDrag)return;calendarDrag.ghost?.remove();document.querySelectorAll('#calendar .drop-target').forEach(el=>el.classList.remove('drop-target'));clearTimeout(calendarDrag.timer);calendarDrag.bar.classList.remove('drag-armed');calendarDrag=null;document.body.classList.remove('calendar-dragging');}
// Un movimento prima dell'attivazione annulla tutto; un tocco breve apre il popup.
document.addEventListener('pointermove',e=>{if(!calendarDrag||calendarDrag.moved||Math.hypot(e.clientX-calendarDrag.x,e.clientY-calendarDrag.y)<9)return;if(!calendarDrag.armed){window.__dragClickBlock=Date.now()+500;cancelCalendarDrag();return;}calendarDrag.moved=true;});
document.addEventListener('pointermove',e=>{if(calendarDrag?.armed)moveDragGhost(calendarDrag,e.clientX,e.clientY);});
$('#calendar').addEventListener('touchmove',e=>{if(calendarDrag?.armed)e.preventDefault();},{passive:false});
$('#calendar').addEventListener('contextmenu',e=>{if(e.target.closest('.eventbar'))e.preventDefault();});
// Il lavoro si sposta di quanti giorni si è mosso il dito, ovunque lo si sia afferrato.
function dayUnder(x,y){return document.elementsFromPoint(x,y).map(el=>el.closest('.day[data-date]')).find(Boolean)||null;}
function planDrop(drag,targetIso){
 if(!drag.grab)return null;
 const delta=Math.round((new Date(targetIso+'T12:00:00')-new Date(drag.grab+'T12:00:00'))/86400000);
 if(!delta)return null;
 const shifted=iso=>{let d=shiftDate(iso,delta);while(isNonWorkingDate(d))d=shiftDate(d,delta<0?-1:1);return d;};
 if(drag.type!=='work'){const c=db.commitments.find(x=>x.id===drag.id);return c?{item:c,start:shifted(c.date)}:null;}
 const w=db.works.find(x=>x.id===drag.id);if(!w)return null;
 const item=[w,...(w.intervals||[])].find(r=>r.start&&r.end&&r.start<=drag.grab&&r.end>=drag.grab)||w;
 const start=shifted(item.start);
 return{work:w,item,start,end:addWorkingDays(start,workingDaysBetween(item.start,item.end))};
}
function showDropPreview(drag,day){
 document.querySelectorAll('#calendar .drop-target').forEach(el=>el.classList.remove('drop-target'));
 const plan=day&&planDrop(drag,day.dataset.date);if(!plan)return;
 document.querySelectorAll('#calendar .day[data-date]').forEach(el=>{const d=el.dataset.date;if(d>=plan.start&&d<=(plan.end||plan.start)&&(d===plan.start||!isNonWorkingDate(d)))el.classList.add('drop-target');});
}
document.addEventListener('pointerup',e=>{if(!calendarDrag)return;const drag=calendarDrag;cancelCalendarDrag();if(drag.armed)window.__dragClickBlock=Date.now()+500;if(!drag.moved)return;const day=dayUnder(e.clientX,e.clientY);const plan=day&&planDrop(drag,day.dataset.date);if(!plan)return;if(drag.type==='work'){plan.item.start=plan.start;plan.item.end=plan.end;plan.work.splitNonWorking=true;}else plan.item.date=plan.start;save();});
document.addEventListener('pointercancel',cancelCalendarDrag);
function projectMarkersHTML(w,interactive=false){const pendingExtra=[...(w.extraActivities||[]),...(w.tasks||[])].filter(a=>a&&!a.done);const hasPurchase=w.manualPurchase===true||pendingExtra.some(a=>a.needsPurchase===true);const hasExtra=w.manualExtra===true||pendingExtra.some(a=>a.isExtra===true);const cart=`<svg class="project-cart-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h2l2.2 11.2a2 2 0 0 0 2 1.6h8.9a2 2 0 0 0 1.9-1.4L22 8H6"/><circle cx="10" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/></svg>`;if(interactive)return `<button type="button" class="project-flag ${hasPurchase?'active':''}" data-work-flag="purchase" data-id="${escapeHTML(w.id)}" aria-pressed="${hasPurchase}" aria-label="Acquisti">${cart}</button><button type="button" class="project-extra-flag ${hasExtra?'active':''}" data-work-flag="extra" data-id="${escapeHTML(w.id)}" aria-pressed="${hasExtra}" aria-label="Extra: tocco per segnare, pressione lunga per la cartella">EXTRA</button>`;return `<span class="project-flag ${hasPurchase?'active':''}" title="${hasPurchase?'Acquisti da effettuare':'Nessun acquisto da effettuare'}" aria-label="${hasPurchase?'Acquisti da effettuare':'Nessun acquisto da effettuare'}">${cart}</span><span class="project-extra-flag ${hasExtra?'active':''}" title="${hasExtra?'Attività extra non completate':'Nessuna attività extra non completata'}" aria-label="${hasExtra?'Attività extra':'Nessuna attività extra'}">EXTRA</span>`;}
// Cartella sul NAS: al primo tocco si incolla il link, poi il pulsante lo apre.
function validFolderLink(v){try{return ['https:','http:'].includes(new URL(String(v||'').trim()).protocol);}catch{return false;}}
// Tocco: segna o toglie il rosso. Pressione lunga su EXTRA: cartella NAS.
function bindWorkFlag(button){
 const id=button.dataset.id,kind=button.dataset.workFlag;let timer=null,held=false;
 let ignoreUntil=0;const stop=()=>{clearTimeout(timer);button.classList.remove('holding');};
 button.addEventListener('pointerdown',()=>{held=false;stop();if(kind==='extra')timer=setTimeout(()=>{held=true;button.classList.add('holding');navigator.vibrate?.(30);},600);});
 button.addEventListener('pointerup',()=>{stop();if(held){held=false;ignoreUntil=Date.now()+800;openWorkFolder(id,'extraLink','Cartella EXTRA');}});
 ['pointercancel','pointerleave'].forEach(n=>button.addEventListener(n,()=>{stop();held=false;}));
 button.addEventListener('contextmenu',e=>e.preventDefault());
 button.onclick=e=>{e.preventDefault();e.stopPropagation();if(Date.now()<ignoreUntil)return;const w=db.works.find(x=>x.id===id);if(!w)return;const key=kind==='extra'?'manualExtra':'manualPurchase';w[key]=!w[key];save();};
}
function openWorkFolder(id,key='folderLink',title='Cartella NAS'){
 const w=db.works.find(x=>x.id===id);if(!w)return;
 if(validFolderLink(w[key])){const a=document.createElement('a');a.href=w[key];a.target='_blank';a.rel='noopener noreferrer';document.body.appendChild(a);a.click();a.remove();return;}
 const d=document.createElement('dialog');d.className='folder-dialog';
 d.innerHTML='<form><h2></h2><p class="taskmeta"></p><div class="field"><label for="folderLinkInput">Incolla il link della cartella</label><input id="folderLinkInput" type="url" inputmode="url" autocapitalize="off" autocomplete="off" placeholder="https://..." required></div><div class="folder-actions"><button type="button" class="secondary">Annulla</button><button type="submit" class="primary">Salva</button></div></form>';
 d.querySelector('h2').textContent=title;d.querySelector('p').textContent=w.title;
 d.querySelector('button[type=button]').onclick=()=>d.close();
 d.addEventListener('close',()=>d.remove());
 d.querySelector('form').onsubmit=e=>{e.preventDefault();const link=d.querySelector('input').value.trim();if(!validFolderLink(link))return alert('Incolla un link che inizia con https://');w[key]=link;d.close();save();};
 document.body.appendChild(d);d.showModal();
}
// Un collegamento per ogni mese: tocco per aprirlo, pressione prolungata per cambiarlo.
const shownDate=()=>calendarMode==='week'?new Date(cursor.getFullYear(),cursor.getMonth(),cursor.getDate()+7,12):cursor;
const monthKey=()=>`${shownDate().getFullYear()}-${String(shownDate().getMonth()+1).padStart(2,'0')}`;
const monthName=()=>shownDate().toLocaleDateString('it-IT',{month:'long',year:'numeric'});
function updateMonthLinkButton(){const b=$('#monthLinkBtn');if(!b)return;const linked=validFolderLink(db.monthLinks?.[monthKey()]);b.classList.toggle('linked',linked);b.setAttribute('aria-label',`File di ${monthName()}${linked?'':' (da collegare)'}`);}
function editMonthLink(){
 const key=monthKey(),current=db.monthLinks?.[key]||'';
 const d=document.createElement('dialog');d.className='folder-dialog';
 d.innerHTML='<form><h2></h2><div class="field"><label for="monthLinkInput">Incolla il link del file</label><input id="monthLinkInput" type="url" inputmode="url" autocapitalize="off" autocomplete="off" placeholder="https://..." required></div><div class="folder-actions"><button type="button" class="danger" data-remove>Scollega</button><button type="button" class="secondary" data-cancel>Annulla</button><button type="submit" class="primary">Salva</button></div></form>';
 d.querySelector('h2').textContent=`File di ${monthName()}`;
 d.querySelector('input').value=current;
 const remove=d.querySelector('[data-remove]');if(!current)remove.remove();else remove.onclick=()=>{delete db.monthLinks[key];d.close();save();};
 d.querySelector('[data-cancel]').onclick=()=>d.close();
 d.addEventListener('close',()=>d.remove());
 d.querySelector('form').onsubmit=e=>{e.preventDefault();const link=d.querySelector('input').value.trim();if(!validFolderLink(link))return alert('Incolla un link che inizia con https://');db.monthLinks={...db.monthLinks,[key]:link};d.close();save();};
 document.body.appendChild(d);d.showModal();
}
(()=>{const b=$('#monthLinkBtn');if(!b)return;let timer=null,held=false;
 b.addEventListener('pointerdown',()=>{held=false;clearTimeout(timer);timer=setTimeout(()=>{held=true;},600);});
 ['pointercancel','pointerleave'].forEach(n=>b.addEventListener(n,()=>{clearTimeout(timer);held=false;}));
 b.addEventListener('pointerup',()=>clearTimeout(timer));
 b.addEventListener('contextmenu',e=>e.preventDefault());
 b.onclick=()=>{const link=db.monthLinks?.[monthKey()];if(held||!validFolderLink(link)){held=false;return editMonthLink();}const a=document.createElement('a');a.href=link;a.target='_blank';a.rel='noopener noreferrer';document.body.appendChild(a);a.click();a.remove();};
})();
// Impostazioni: tutti i link NAS in un unico posto.
let linksYear=new Date().getFullYear();
function renderLinks(){
 const panel=$('#linksPanel');if(!panel)return;
 const row=(attr,label,value)=>`<div class="field"><label>${escapeHTML(label)}<input type="url" inputmode="url" autocapitalize="off" autocomplete="off" placeholder="Nessun link" ${attr} value="${escapeHTML(value||'')}"></label></div>`;
 const months=Array.from({length:12},(_,i)=>{const key=`${linksYear}-${String(i+1).padStart(2,'0')}`;const name=new Date(linksYear,i,1).toLocaleDateString('it-IT',{month:'long'});return row(`data-month-link="${key}"`,name.charAt(0).toUpperCase()+name.slice(1),db.monthLinks?.[key]);}).join('');
 const works=db.works.map(w=>row(`data-folder-link="${escapeHTML(w.id)}"`,w.title,w.folderLink)).join('')||'<p class="small">Nessun lavoro.</p>';
 const extras=db.works.map(w=>row(`data-extra-link="${escapeHTML(w.id)}"`,w.title,w.extraLink)).join('')||'<p class="small">Nessun lavoro.</p>';
 const open=[...panel.querySelectorAll('details')].map(d=>d.open);
 panel.innerHTML=`<h3>Collegamenti NAS</h3><p>Incolla, cambia o cancella un link, poi premi Salva.</p><form id="linksForm"><details><summary>File delle ore</summary><div class="links-year"><button type="button" class="secondary" data-year="-1" aria-label="Anno precedente">‹</button><strong>${linksYear}</strong><button type="button" class="secondary" data-year="1" aria-label="Anno successivo">›</button></div>${months}</details><details><summary>Cartelle dei lavori</summary>${works}</details><details><summary>Cartelle EXTRA</summary>${extras}</details><button type="submit" class="primary">Salva collegamenti</button></form>`;
 panel.querySelectorAll('details').forEach((d,i)=>d.open=!!open[i]);
 const dirty=()=>[...panel.querySelectorAll('input')].some(i=>i.value!==i.defaultValue);
 panel.querySelectorAll('[data-year]').forEach(b=>b.onclick=()=>{if(dirty()&&!confirm('Cambiare anno senza salvare le modifiche?'))return;linksYear+=Number(b.dataset.year);renderLinks();});
 panel.querySelector('form').onsubmit=e=>{e.preventDefault();
  const inputs=[...panel.querySelectorAll('input')];
  const bad=inputs.find(i=>i.value.trim()&&!validFolderLink(i.value));if(bad)return alert('Ogni link deve iniziare con https://');
  const monthLinks={...db.monthLinks};
  inputs.forEach(i=>{const v=i.value.trim();if(i.dataset.monthLink){if(v)monthLinks[i.dataset.monthLink]=v;else delete monthLinks[i.dataset.monthLink];}else{const key=i.dataset.extraLink?'extraLink':'folderLink';const w=db.works.find(x=>x.id===(i.dataset.extraLink||i.dataset.folderLink));if(w)w[key]=v;}});
  db.monthLinks=monthLinks;save().then(ok=>{if(ok!==false)alert('Collegamenti salvati.');});
 };
}
function renderWorks(){const el=$('#workList');if(!db.works.length){el.innerHTML='<p class="hint">Ancora nessun lavoro. Aggiungi il primo per iniziare.</p>';return;}
 el.innerHTML=db.works.map(w=>{const tasks=w.tasks||[],done=tasks.filter(t=>t.done).length,pct=tasks.length?Math.round(done/tasks.length*100):0;const markers=projectMarkersHTML(w,true);const bookmarkColor=safeColor(w.workType==='ferie'?'#D32F2F':(w.color||'#1976D2'));return `<article class="workcard workcard-open" data-work-open="${escapeHTML(w.id)}" role="button" tabindex="0" aria-label="Apri scheda ${escapeHTML(w.title)}"><span class="workcard-bookmark" style="background:${bookmarkColor}" aria-hidden="true"></span><div class="cardtop"><div class="project-title-line"><h3>${escapeHTML(w.title)}</h3></div></div><p class="workcard-dates">${workOverallPeriodText(w)}</p><div class="workcard-controls">${markers}<button type="button" class="workcard-folder${validFolderLink(w.folderLink)?' linked':''}" data-work-folder="${escapeHTML(w.id)}" aria-label="Cartella NAS di ${escapeHTML(w.title)}" title="Cartella NAS"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M3 6h6l2 2h10v11H3z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg></button><button type="button" class="workcard-delete" data-work-delete="${escapeHTML(w.id)}" aria-label="Elimina lavoro ${escapeHTML(w.title)}" title="Elimina lavoro"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 10v7m4-7v7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div><div class="progress work-progress"><i style="width:${pct}%"></i></div><p class="workcard-completion">${done} di ${tasks.length} attività completate</p></article>`}).join('');
 el.querySelectorAll('[data-work-delete]').forEach(button=>button.onclick=e=>{e.preventDefault();e.stopPropagation();const work=db.works.find(w=>w.id===button.dataset.workDelete);if(!work)return;if(!confirm(`Eliminare il lavoro \"${work.title}\"? L'operazione non può essere annullata.`))return;db.works=db.works.filter(w=>w.id!==work.id);save();});
 el.querySelectorAll('[data-work-flag]').forEach(bindWorkFlag);
 el.querySelectorAll('[data-work-folder]').forEach(button=>button.onclick=e=>{e.preventDefault();e.stopPropagation();openWorkFolder(button.dataset.workFolder);});
 el.querySelectorAll('[data-work-open]').forEach(card=>{const open=()=>showWork(card.dataset.workOpen);card.onclick=e=>{if(e.target.closest('[data-work-delete],[data-work-folder],[data-work-flag]'))return;open();};card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){if(e.target.closest('[data-work-delete],[data-work-folder],[data-work-flag]'))return;e.preventDefault();open();}};});
}
let activityEditing=null;
function showWork(id){const w=db.works.find(x=>x.id===id);if(!w)return;w.tasks=w.tasks||[];w.extraActivities=w.extraActivities||[];$('#detailTitle').textContent=w.title;$('#detailProjectMarkers').innerHTML=projectMarkersHTML(w);const tasks=sortTaskRows(w.tasks,'date'),extra=sortTaskRows(w.extraActivities,'date');$('#detailBody').innerHTML=`<p class="taskmeta work-interval-summary">${escapeHTML(workIntervalsText(w))}${w.description?' · '+escapeHTML(w.description):''}</p><section class="daily-activities"><div class="activity-section-head"><h3>Attività giornaliere</h3><button type="button" class="primary add-activity-button" data-add-activity="daily">＋ Aggiungi</button></div><div class="daily-task-list">${tasks.length?tasks.map(t=>`<div class="taskrow daily-taskrow ${t.done?'done':''}" data-daily-card="${escapeHTML(t.id)}" role="button" tabindex="0" aria-label="Apri attività giornaliera ${escapeHTML(t.text)}"><div class="taskrow-main"><input type="checkbox" data-task="${escapeHTML(t.id)}" ${t.done?'checked':''} aria-label="Segna completata"><span><b>${escapeHTML(t.text)}</b><small class="taskmeta">${(t.startDate||t.date)===(t.endDate||t.date)?'Data: '+fmt(t.startDate||t.date):'Dal '+fmt(t.startDate||t.date)+' al '+fmt(t.endDate||t.date)}${t.originalDate&&t.originalDate!==t.date?' · Originaria: '+fmt(t.originalDate):''}${t.notes?' · '+escapeHTML(t.notes):''}</small></span></div><div class="taskrow-actions"><button type="button" class="danger task-extra-delete" data-daily-delete="${escapeHTML(t.id)}" aria-label="Elimina attività" title="Elimina"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 10v7m4-7v7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></div>`).join(''):'<p class="hint">Nessuna attività giornaliera inserita.</p>'}</div></section><section class="extra-activities"><div class="activity-section-head"><h3>Attività extra commessa</h3><button type="button" class="primary add-activity-button" data-add-activity="extra">＋ Aggiungi</button></div><div class="extra-activity-list">${extra.length?extra.map(a=>`<div class="taskrow extra-taskrow ${a.done?'done':''}" data-extra-card="${escapeHTML(a.id)}" role="button" tabindex="0" aria-label="Apri attività extra commessa ${escapeHTML(a.title)}"><input type="checkbox" data-extra-task="${escapeHTML(a.id)}" ${a.done?'checked':''} aria-label="Segna completata"><span class="extra-task-content"><b>${escapeHTML(a.title)}</b><small class="taskmeta">${(a.startDate||a.date)===(a.endDate||a.date)?'Data: '+(a.date?fmt(a.startDate||a.date):'Data non definita'):'Dal '+fmt(a.startDate||a.date)+' al '+fmt(a.endDate||a.date)}${a.notes?' · '+escapeHTML(a.notes):' · Nessuna nota'}</small></span><div class="taskrow-actions"><button type="button" class="danger task-extra-delete" data-extra-delete="${escapeHTML(a.id)}" aria-label="Elimina attività extra" title="Elimina"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 10v7m4-7v7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div></div>`).join(''):'<p class="hint">Nessuna attività extra commessa inserita.</p>'}</div></section>`;
 if(!$('#detailDialog').open)$('#detailDialog').showModal();$('#notifyBtn').onclick=()=>openNotifyDialog(id);$('#editWork').onclick=()=>{ $('#detailDialog').close();editItem('work',id);};
 $('#detailBody').querySelectorAll('[data-add-activity]').forEach(b=>b.onclick=()=>openNewActivity(id,b.dataset.addActivity));
 $('#detailBody').querySelectorAll('[data-task]').forEach(c=>c.onchange=()=>{const t=w.tasks.find(x=>x.id===c.dataset.task);if(!t)return;t.done=c.checked;if(c.checked)t.completedAt=Date.now();else delete t.completedAt;save();showWork(id);});
 $('#detailBody').querySelectorAll('[data-daily-card]').forEach(card=>{const open=()=>openDailyActivity(id,card.dataset.dailyCard);card.onclick=e=>{if(e.target.closest('input,button'))return;open();};card.onkeydown=e=>{if((e.key==='Enter'||e.key===' ')&&e.target===card){e.preventDefault();open();}};});
 $('#detailBody').querySelectorAll('[data-daily-delete]').forEach(b=>b.onclick=e=>{e.stopPropagation();const activityId=b.dataset.dailyDelete;if(!confirm('Eliminare questa attività giornaliera?'))return;w.tasks=w.tasks.filter(t=>t.id!==activityId);save();showWork(id);});
 $('#detailBody').querySelectorAll('[data-extra-task]').forEach(c=>c.onchange=()=>{const a=w.extraActivities.find(x=>x.id===c.dataset.extraTask);if(!a)return;a.done=c.checked;if(c.checked)a.completedAt=Date.now();else delete a.completedAt;save();showWork(id);});

 $('#detailBody').querySelectorAll('[data-extra-card]').forEach(card=>{const open=()=>openExtraActivity(id,card.dataset.extraCard);card.onclick=e=>{if(e.target.closest('input,button'))return;open();};card.onkeydown=e=>{if((e.key==='Enter'||e.key===' ')&&e.target===card){e.preventDefault();open();}};});
 $('#detailBody').querySelectorAll('[data-extra-delete]').forEach(b=>b.onclick=e=>{e.stopPropagation();const activityId=b.dataset.extraDelete;if(!confirm('Eliminare questa attività extra commessa?'))return;w.extraActivities=w.extraActivities.filter(a=>a.id!==activityId);save();showWork(id);});
}
function addTask(id){const text=prompt('Descrizione attività giornaliera:');if(!text)return;const date=prompt('Data prevista (AAAA-MM-GG):',todayISO());if(!date||!/^\d{4}-\d{2}-\d{2}$/.test(date))return;db.works.find(w=>w.id===id).tasks.push({id:uid(),text,date,done:false,originalDate:date});save();showWork(id);}
let creatingActivity=null;
function openNewActivity(workId,type){creatingActivity={workId,type};$('#newActivityDialogTitle').textContent=type==='daily'?'Nuova attività giornaliera':'Nuova attività extra commessa';$('#newActivityTitle').value='';$('#newActivityFlags').querySelectorAll('[data-new-activity-flag]').forEach(button=>{button.classList.remove('active');button.setAttribute('aria-pressed','false');});const date=todayISO();for(const [fieldId,hiddenId,displayId] of [['newActivityStartField','newActivityStartDate','newActivityStartDisplay'],['newActivityEndField','newActivityEndDate','newActivityEndDisplay']]){const field=$('#'+fieldId),panel=field.querySelector('.date-picker-panel');$('#'+hiddenId).value=date;$('#'+displayId).value=fmtPickerDate(date);panel.dataset.month=date.slice(0,7);panel.classList.add('hidden');}$('#newActivityNotes').value='';$('#newActivityDialog').showModal();$('#newActivityTitle').focus();}
$('#newActivityForm').addEventListener('click',e=>{
 const open=e.target.closest('[data-date-open]');
 if(open){const field=open.closest('.date-picker-field'),panel=field?.querySelector('.date-picker-panel');if(!panel)return;panel.classList.toggle('hidden');if(!panel.classList.contains('hidden')){const date=field.querySelector('input[type=hidden]').value||todayISO();panel.dataset.month=date.slice(0,7);drawDatePicker(panel);}e.preventDefault();return;}
 const prev=e.target.closest('[data-date-prev]'),next=e.target.closest('[data-date-next]');
 if(prev||next){const panel=e.target.closest('.date-picker-panel');if(!panel)return;const [y,m]=panel.dataset.month.split('-').map(Number);const d=new Date(y,m-1+(next?1:-1),1);panel.dataset.month=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;drawDatePicker(panel);e.preventDefault();return;}
 const day=e.target.closest('[data-date-select]');if(day){const panel=day.closest('.date-picker-panel'),field=panel?.closest('.date-picker-field');if(!field)return;const iso=day.dataset.dateSelect,hidden=field.querySelector('input[type=hidden]'),display=field.querySelector('[data-date-open]');if(!hidden||!display)return;hidden.value=iso;display.value=fmtPickerDate(iso);panel.classList.add('hidden');e.preventDefault();}
});
$('#newActivityFlags').querySelectorAll('[data-new-activity-flag]').forEach(button=>button.onclick=()=>{const active=!button.classList.contains('active');button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
$('#newActivityForm').onsubmit=e=>{e.preventDefault();if(!creatingActivity)return;const {workId,type}=creatingActivity;const w=db.works.find(x=>x.id===workId);if(!w)return;const title=$('#newActivityTitle').value.trim();if(!title)return;const startDate=$('#newActivityStartDate').value||todayISO();const endDate=$('#newActivityEndDate').value||startDate;if(endDate<startDate)return alert('La data fine non può essere precedente alla data inizio.');const date=startDate;const notes=$('#newActivityNotes').value.trim();const needsPurchase=$('#newActivityFlags [data-new-activity-flag=\"purchase\"]').classList.contains('active');const isExtra=$('#newActivityFlags [data-new-activity-flag=\"extra\"]').classList.contains('active');let item;if(type==='daily'){item={id:uid(),text:title,date,startDate,endDate,done:false,originalDate:date,notes,needsPurchase,isExtra};w.tasks.push(item);}else{item={id:uid(),title,date,startDate,endDate,notes,done:false,needsPurchase,isExtra};w.extraActivities.push(item);}$('#newActivityDialog').close();creatingActivity=null;save();showWork(workId);};
$('#newActivityCancel').onclick=$('#newActivityClose').onclick=()=>{creatingActivity=null;$('#newActivityDialog').close();};
function setActivityEditMode(enabled){$('#activityTitle').disabled=!enabled;$('#activityStartDate').disabled=!enabled;$('#activityEndDate').disabled=!enabled;$('#activityNotes').readOnly=!enabled;$('#activityFlags')?.querySelectorAll('[data-popup-flag]').forEach(button=>{button.disabled=!enabled;});const toggle=$('#activityEnableEdit');toggle.textContent=enabled?'Modifica abilitata':'Abilita modifica';toggle.disabled=enabled;const saveButton=$('#activityForm button[type=submit]');saveButton.classList.remove('hidden');saveButton.disabled=!enabled;$('#activityCancel').classList.remove('hidden');$('#activityCancel').disabled=!enabled;$('#activityCancel').textContent='Annulla';}
function closeActivityWithoutSaving(){if($('#activityDialog').open)$('#activityDialog').close();activityEditing=null;activityDraft=null;}
function openActivity(workId,activityId,type){const w=db.works.find(x=>x.id===workId);if(!w)return;const collection=type==='daily'?w.tasks:w.extraActivities;const a=(collection||[]).find(x=>x.id===activityId);if(!a)return;activityEditing={workId,activityId,type};activityDraft={...a};$('#activityDialogTitle').textContent=`${type==='daily'?'Attività giornaliera':'Attività extra commessa'} - ${w.title||'Lavoro'}`;$('#activityTitle').value=type==='daily'?(activityDraft.text||''):(activityDraft.title||'');$('#activityStartDate').value=activityDraft.startDate||activityDraft.date||todayISO();$('#activityEndDate').value=activityDraft.endDate||activityDraft.date||activityDraft.startDate||todayISO();$('#activityNotes').value=activityDraft.notes||'';const flags=$('#activityFlags');if(flags){flags.innerHTML=`<button type="button" class="activity-flag-button activity-cart-button ${activityDraft.needsPurchase?'active':''}" data-popup-flag="purchase" aria-label="Segna che servono acquisti" aria-pressed="${!!activityDraft.needsPurchase}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h2l2.2 11.2a2 2 0 0 0 2 1.6h8.9a2 2 0 0 0 1.9-1.4L22 8H6"/><circle cx="10" cy="20" r="1.3"/><circle cx="18" cy="20" r="1.3"/></svg></button><button type="button" class="activity-flag-button ${activityDraft.isExtra?'active':''}" data-popup-flag="extra" aria-pressed="${!!activityDraft.isExtra}">EXTRA</button>`;flags.querySelectorAll('[data-popup-flag]').forEach(b=>b.onclick=()=>{if(b.disabled||!activityDraft)return;const key=b.dataset.popupFlag==='purchase'?'needsPurchase':'isExtra';activityDraft[key]=!activityDraft[key];b.classList.toggle('active',activityDraft[key]);b.setAttribute('aria-pressed',String(activityDraft[key]));});}setActivityEditMode(false);$('#activityDelete').classList.remove('hidden');const dialog=$('#activityDialog');['position','inset','left','top','right','bottom','width','max-width','height','max-height','margin','border-radius','padding','overflow-y'].forEach((prop)=>dialog.style.removeProperty(prop));dialog.style.setProperty('position','fixed','important');dialog.style.setProperty('inset','0','important');dialog.style.setProperty('left','0','important');dialog.style.setProperty('top','0','important');dialog.style.setProperty('right','0','important');dialog.style.setProperty('bottom','0','important');dialog.style.setProperty('width','100vw','important');dialog.style.setProperty('max-width','none','important');dialog.style.setProperty('height','100dvh','important');dialog.style.setProperty('max-height','100dvh','important');dialog.style.setProperty('margin','0','important');dialog.style.setProperty('border-radius','0','important');dialog.style.setProperty('padding','clamp(16px,3vw,32px)','important');dialog.style.setProperty('overflow-y','auto','important');dialog.showModal();$('#activityTitle').focus();}
function openExtraActivity(workId,activityId){openActivity(workId,activityId,'extra');}
function openDailyActivity(workId,activityId){openActivity(workId,activityId,'daily');}
$('#activityForm').onsubmit=e=>{e.preventDefault();if(!activityEditing||!activityDraft||$('#activityForm button[type=submit]').disabled)return;const {workId,activityId,type}=activityEditing;const w=db.works.find(x=>x.id===workId);const a=(type==='daily'?w?.tasks:w?.extraActivities)?.find(x=>x.id===activityId);if(!a)return;const title=$('#activityTitle').value.trim();if(!title)return alert('Inserisci il nome dell’attività.');const startDate=$('#activityStartDate').value||todayISO(),endDate=$('#activityEndDate').value||startDate;if(endDate<startDate)return alert('La data fine non può essere precedente alla data inizio.');if(type==='daily'){if(a.date&&a.date!==startDate&&!a.originalDate)a.originalDate=a.date;activityDraft.text=title;}else{activityDraft.title=title;}activityDraft.date=startDate;activityDraft.startDate=startDate;activityDraft.endDate=endDate;activityDraft.notes=$('#activityNotes').value.trim();activityDraft.needsPurchase=!!activityDraft.needsPurchase;activityDraft.isExtra=!!activityDraft.isExtra;Object.assign(a,activityDraft);const targetWorkId=workId;$('#activityDialog').close();activityEditing=null;activityDraft=null;save();showWork(targetWorkId);};
function deleteActivity(){if(!activityEditing)return;const {workId,activityId,type}=activityEditing;if(!confirm(type==='daily'?'Eliminare questa attività giornaliera?':'Eliminare questa attività extra commessa?'))return;const w=db.works.find(x=>x.id===workId);if(w){if(type==='daily')w.tasks=(w.tasks||[]).filter(a=>a.id!==activityId);else w.extraActivities=(w.extraActivities||[]).filter(a=>a.id!==activityId);}$('#activityDialog').close();activityEditing=null;activityDraft=null;save();showWork(workId);}
$('#activityDelete').onclick=deleteActivity;$('#activityEnableEdit').onclick=()=>setActivityEditMode(true);$('#activityClose').onclick=closeActivityWithoutSaving;$('#activityCancel').onclick=closeActivityWithoutSaving;
function renderNotes(){const el=$('#noteList');const all=[...db.notes.map(n=>({...n,type:'note'})),...db.commitments.map(c=>({...c,type:'commitment'}))];if(!all.length){el.innerHTML='<p class="hint">Nessuna nota o impegno ancora inserito.</p>';return;}el.innerHTML=all.map(n=>`<article class="workcard"><div class="cardtop"><h3>${escapeHTML(n.title)}</h3><span class="pill">${n.type==='note'?'Nota':'Impegno'}</span></div><p>${fmt(n.date)}</p><p>${escapeHTML(n.body||n.description||'')}</p><div class="cardactions"><button class="secondary" data-type="${n.type}" data-id="${escapeHTML(n.id)}">Modifica</button></div></article>`).join('');el.querySelectorAll('button').forEach(b=>b.onclick=()=>editItem(b.dataset.type,b.dataset.id));}
function field(label,name,type='text',value='',extra=''){return `<div class="field"><label>${label}</label>${type==='textarea'?`<textarea name="${name}">${escapeHTML(value)}</textarea>`:`<input name="${name}" type="${type}" value="${escapeHTML(value)}" ${extra}>`}</div>`;}
function dateField(label,name,value){const iso=value||'',pickerMonth=(iso||todayISO()).slice(0,7);return `<div class="field date-picker-field"><label>${label}</label><input class="date-display" type="text" value="${escapeHTML(fmtPickerDate(iso))}" placeholder="Seleziona data" readonly data-date-open aria-label="Seleziona ${label.toLowerCase()}"><input type="hidden" name="${name}" value="${escapeHTML(iso)}"><div class="date-picker-panel hidden" data-month="${pickerMonth}"></div></div>`;}
function drawDatePicker(panel){const field=panel.closest('.date-picker-field');const value=field.querySelector('input[type=hidden]').value||todayISO();const [y,m]=panel.dataset.month.split('-').map(Number);const first=new Date(y,m-1,1);const offset=(first.getDay()+6)%7;const count=new Date(y,m,0).getDate();const names=['Lun','Mar','Mer','Gio','Ven','Sab','Dom'];let html=`<div class="date-picker-head"><button type="button" class="secondary" data-date-prev aria-label="Mese precedente">‹</button><strong>${first.toLocaleDateString('it-IT',{month:'long',year:'numeric'})}</strong><button type="button" class="secondary" data-date-next aria-label="Mese successivo">›</button></div><div class="date-picker-grid">${names.map(n=>`<span class="date-picker-weekday">${n}</span>`).join('')}`;for(let i=0;i<offset;i++)html+='<span class="date-picker-empty"></span>';for(let d=1;d<=count;d++){const iso=`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;html+=`<button type="button" class="date-picker-day ${iso===value?'selected':''}" data-date-select="${iso}">${d}</button>`;}html+='</div>';panel.innerHTML=html;}
// Gestione centralizzata del selettore date: mantiene attivi i click anche dopo ogni ricostruzione del popup.
$('#editorFields').addEventListener('click',e=>{
 const intervalToggle=e.target.closest('#toggleExtraIntervals');if(intervalToggle){$('#extraWorkIntervals')?.classList.toggle('hidden');intervalToggle.textContent=$('#extraWorkIntervals').classList.contains('hidden')?'＋ Aggiungi altri 5 intervalli':'− Nascondi intervalli aggiuntivi';e.preventDefault();return;}
 const typeOption=e.target.closest('[data-work-type]');
 if(typeOption){
  const field=typeOption.closest('.work-type-field');
  const hidden=field?.querySelector('input[name="workType"]');
  if(!field||!hidden)return;
  hidden.value=typeOption.dataset.workType;
  field.querySelectorAll('[data-work-type]').forEach(button=>{const active=button===typeOption;button.classList.toggle('selected',active);button.setAttribute('aria-pressed',active?'true':'false');});
  const timeField=field.parentElement.querySelector('.work-time-field');
  if(timeField)timeField.classList.toggle('hidden',!timedWorkTypes.includes(hidden.value));
  const colorField=field.parentElement.querySelector('.work-color-field');
  const colorInput=colorField?.querySelector('input[name="color"]');
  const isFerie=hidden.value==='ferie';
  if(colorField&&colorInput){colorField.classList.toggle('is-locked',isFerie);if(isFerie)colorInput.value=FERIE_COLOR;else if(!workPalette.includes(colorInput.value.toUpperCase()))colorInput.value='#1976D2';colorField.querySelectorAll('[data-work-color]').forEach(b=>{b.disabled=isFerie;b.classList.toggle('selected',!isFerie&&b.dataset.workColor.toLowerCase()===colorInput.value.toLowerCase());});const hint=colorField.querySelector('.work-color-hint');if(hint)hint.textContent=isFerie?'Per FERIE la scritta sul calendario sarà sempre rossa.':'Scegli un colore tra i 15 disponibili, dal più caldo al più freddo.';}
  e.preventDefault();return;
 }
 const colorOption=e.target.closest('[data-work-color]');
 if(colorOption&&!colorOption.disabled){const colorField=colorOption.closest('.work-color-field');const hidden=colorField?.querySelector('input[name="color"]');if(hidden){hidden.value=colorOption.dataset.workColor;colorField.querySelectorAll('[data-work-color]').forEach(b=>b.classList.toggle('selected',b===colorOption));}e.preventDefault();return;}
 const open=e.target.closest('[data-date-open]');
 if(open){
  const field=open.closest('.date-picker-field');
  const panel=field?.querySelector('.date-picker-panel');
  if(!field||!panel)return;
  document.querySelectorAll('#editorFields .date-picker-panel').forEach(p=>{if(p!==panel)p.classList.add('hidden');});
  panel.classList.toggle('hidden');
  if(!panel.classList.contains('hidden')){const date=field.querySelector('input[type="hidden"]')?.value||todayISO();panel.dataset.month=date.slice(0,7);drawDatePicker(panel);}
  e.preventDefault();return;
 }
 const prev=e.target.closest('[data-date-prev]'),next=e.target.closest('[data-date-next]');
 if(prev||next){
  const panel=e.target.closest('.date-picker-panel');if(!panel)return;
  const [y,m]=panel.dataset.month.split('-').map(Number);
  const d=new Date(y,m-1+(next?1:-1),1);
  panel.dataset.month=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  drawDatePicker(panel);e.preventDefault();return;
 }
 const day=e.target.closest('[data-date-select]');
 if(day){
  const panel=day.closest('.date-picker-panel');
  const field=panel?.parentElement?.closest('.date-picker-field');
  if(!field||!panel)return;
  const iso=day.dataset.dateSelect;
  const hidden=field.querySelector('input[type="hidden"]');
  const display=field.querySelector('[data-date-open]');
  if(!hidden||!display||!/^\d{4}-\d{2}-\d{2}$/.test(iso))return;
  hidden.value=iso;display.value=fmtPickerDate(iso);
  hidden.dispatchEvent(new Event('input',{bubbles:true}));
  hidden.dispatchEvent(new Event('change',{bubbles:true}));
  panel.classList.add('hidden');e.preventDefault();
 }
});
function editItem(type,id=null,defaultDate=null){editing={type,id};$('#editor').classList.toggle('work-editor',type==='work');const item=id?(type==='work'?db.works:type==='commitment'?db.commitments:db.notes).find(x=>x.id===id):null;$('#editorTitle').textContent=(item?'Modifica ':'Nuovo ')+({work:'lavoro',commitment:'impegno',note:'nota'}[type]);$('#deleteBtn').classList.toggle('hidden',!item);let f='';
 if(type==='work'){const selectedType=item?.workType||'lavoro';const selectedColor=item?.color&&workPalette.includes(item.color.toUpperCase())?item.color:'#1976D2';const typeOptions=workTypes().map(t=>[t.id,escapeHTML(t.name.toUpperCase())]);const extras=Array.from({length:5},(_,i)=>{const n=i+2,r=item?.intervals?.[i]||{};return `<section class="extra-work-interval"><h4>${n}° intervallo</h4><div class="fieldrow">${dateField('Data inizio',`interval${n}Start`,r.start||'')}${dateField('Data fine',`interval${n}End`,r.end||'')}</div></section>`;}).join('');f=field('Nome lavoro','title','text',item?.title||'')+`<div class="field work-type-field"><label>Tipologia lavoro</label><input type="hidden" name="workType" value="${selectedType}"><div class="work-type-options" role="group" aria-label="Tipologia lavoro">${typeOptions.map(([value,label])=>`<button type="button" class="work-type-option ${selectedType===value?'selected':''}" data-work-type="${value}" aria-pressed="${selectedType===value?'true':'false'}">${label}</button>`).join('')}</div></div><div class="fieldrow">${dateField('Data inizio','start',item?.start||defaultDate||todayISO())}${dateField('Data fine','end',item?.end||defaultDate||todayISO())}</div><div class="work-interval-toggle-row"><button type="button" class="secondary" id="toggleExtraIntervals">${item?.intervals?.length?"− Nascondi intervalli aggiuntivi":"＋ Aggiungi altri 5 intervalli"}</button><span class="hint">Un solo lavoro, fino a 6 periodi.</span></div><div id="extraWorkIntervals" class="${item?.intervals?.length?'':'hidden'}">${extras}</div>${workTimeField(item,selectedType)}<div class="field work-color-field ${selectedType==='ferie'?'is-locked':''}"><label>Colore del lavoro</label><input type="hidden" name="color" value="${selectedType==='ferie'?FERIE_COLOR:escapeHTML(selectedColor)}"><div class="work-color-palette" role="group" aria-label="Selezione colore">${workPalette.map(color=>`<button type="button" class="work-color-swatch ${selectedType!=='ferie'&&selectedColor.toLowerCase()===color.toLowerCase()?'selected':''}" data-work-color="${color}" style="background:${color}" title="${color}" aria-label="Colore ${color}" ${selectedType==='ferie'?'disabled':''}></button>`).join('')}</div><p class="work-color-hint">${selectedType==='ferie'?'Per FERIE la scritta sul calendario sarà sempre rossa.':'Scegli un colore tra i 15 disponibili, dal più caldo al più freddo.'}</p></div>`+field('Descrizione','description','textarea',item?.description||'');}
 if(type==='commitment')f=field('Titolo','title','text',item?.title||'')+`<div class="fieldrow">${field('Data','date','date',item?.date||todayISO())}${field('Ora (facoltativa)','time','time',item?.time||'')}</div>`+`<div class="field"><label>Categoria</label><select name="categoryId">${db.categories.map(c=>`<option value="${escapeHTML(c.id)}" ${item?.categoryId===c.id?'selected':''}>${escapeHTML(c.name)}</option>`).join('')}</select></div>`+field('Descrizione / note','description','textarea',item?.description||'')+field('Promemoria (facoltativo)','reminder','datetime-local',item?.reminder||'');
 if(type==='note')f=field('Titolo','title','text',item?.title||'')+field('Data','date','date',item?.date||todayISO())+`<div class="field"><label>Collega a un lavoro (facoltativo)</label><select name="workId"><option value="">Nessuno</option>${db.works.map(w=>`<option value="${escapeHTML(w.id)}" ${item?.workId===w.id?'selected':''}>${escapeHTML(w.title)}</option>`).join('')}</select></div>`+field('Testo','body','textarea',item?.body||'');
 if(type==='work')f+=field('Link cartella NAS (facoltativo)','folderLink','url',item?.folderLink||'','autocapitalize="off" placeholder="https://..."');
 if(type==='work')f+='<div class="field editor-reminders"><label>🔔 Avvisami</label><input type="hidden" name="reminders"><div class="reminder-list"></div><div class="reminder-add"><input class="reminder-n" type="number" inputmode="numeric" min="0" max="999" value="1" aria-label="Quanto prima"><select class="reminder-unit" aria-label="Unità"><option value="m">Minuti prima</option><option value="h">Ore prima</option><option value="d" selected>Giorni prima</option><option value="w">Settimane prima</option></select></div><button type="button" class="secondary reminder-btn">＋ Aggiungi avviso</button></div>';
 $('#editorFields').innerHTML=f;if(type==='work'){const box=$('#editorFields .editor-reminders'),desc=$('#editorFields [name=description]');if(desc)(desc.closest('.field')||desc).before(box);bindEditorReminders(item?.reminders||[]);}$('#editor').showModal();}
function formObj(form){return Object.fromEntries(new FormData(form).entries());}
$('#editorForm').onsubmit=e=>{e.preventDefault();const v=formObj(e.currentTarget),{type,id}=editing;if(type==='work'){if(!workTypes().some(t=>t.id===v.workType))return alert('Tipologia lavoro non valida.');if(!v.title||v.end<v.start)return alert('Inserisci un nome e un intervallo date valido.');v.folderLink=(v.folderLink||'').trim();try{v.reminders=JSON.parse(v.reminders||'[]');}catch{v.reminders=[];}if(v.folderLink&&!validFolderLink(v.folderLink))return alert('Il link della cartella NAS deve iniziare con https://');const hasTime=timedWorkTypes.includes(v.workType);const startTime=hasTime?`${v.startHour}:${v.startMinute}`:'';const endTime=hasTime?`${v.endHour}:${v.endMinute}`:'';if(hasTime&&endTime<startTime)return alert('L’orario di fine deve essere successivo all’orario di inizio.');const intervals=[];for(let n=2;n<=6;n++){const start=v[`interval${n}Start`]||'',end=v[`interval${n}End`]||'';if(!start&&!end)continue;if(!start||!end)return alert(`Completa entrambe le date del ${n}° intervallo oppure lascia vuoti entrambi i campi.`);if(end<start)return alert(`La data fine del ${n}° intervallo non può precedere la data inizio.`);intervals.push({start,end});}const obj={...(id?db.works.find(x=>x.id===id):{}),...v,intervals,startTime,endTime,color:v.workType==='ferie'?FERIE_COLOR:(workPalette.includes((v.color||'').toUpperCase())?v.color:'#1976D2'),id:id||uid(),tasks:id?db.works.find(x=>x.id===id).tasks||[]:[],extraActivities:id?db.works.find(x=>x.id===id).extraActivities||[]:[]};delete obj.startHour;delete obj.startMinute;delete obj.endHour;delete obj.endMinute;for(let n=2;n<=6;n++){delete obj[`interval${n}Start`];delete obj[`interval${n}End`];}if(id)db.works=db.works.map(x=>x.id===id?obj:x);else db.works.push(obj);}
 if(type==='commitment'){const obj={...v,id:id||uid()};if(id)db.commitments=db.commitments.map(x=>x.id===id?obj:x);else db.commitments.push(obj);}
 if(type==='note'){const obj={...v,id:id||uid()};if(id)db.notes=db.notes.map(x=>x.id===id?obj:x);else db.notes.push(obj);}
 $('#editor').close();save();};
function deleteEditing(){const {type,id}=editing;if(!id)return;if(!confirm('Eliminare questo elemento?'))return;const key=type==='work'?'works':type==='commitment'?'commitments':'notes';db[key]=db[key].filter(x=>x.id!==id);$('#editor').close();save();}
$('#deleteBtn').onclick=deleteEditing;$('#closeDialog').onclick=()=>$('#editor').close();$('#cancelBtn').onclick=()=>$('#editor').close();$('#detailClose').onclick=()=>$('#detailDialog').close();
document.querySelectorAll('[data-create]').forEach(b=>b.onclick=()=>editItem(b.dataset.create));
$('#exportBtn').onclick=()=>{const blob=new Blob([typeof blockedData==='string'?blockedData:JSON.stringify(blockedData??db,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='backup-app-cantiere.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);};
function validateBackupData(data){
 const fail=()=>{throw new Error('Backup non valido o non sicuro');};
 const validDate=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const [y,m,d]=value.split('-').map(Number);
  const date=new Date(Date.UTC(y,m-1,d));
  return date.getUTCFullYear()===y&&date.getUTCMonth()===m-1&&date.getUTCDate()===d;
 };
 if(!data||Object.getPrototypeOf(data)!==Object.prototype)fail();
 const allowedTop=['siteName','works','commitments','notes','categories','monthLinks','workTypes'];
 if(Object.keys(data).some(k=>!allowedTop.includes(k)))fail();
 if(data.siteName!==undefined&&(typeof data.siteName!=='string'||data.siteName.length>120))fail();
 for(const key of ['works','commitments','notes','categories'])if(!Array.isArray(data[key]))fail();
 if(data.works.length>2000||data.commitments.length>10000||data.notes.length>10000||data.categories.length>200)fail();
 let nodes=0;
 const walk=(value,key='')=>{
  if(++nodes>150000)fail();
  if(value===null||typeof value==='boolean')return;
  if(typeof value==='number'){if(!Number.isFinite(value))fail();return;}
  if(typeof value==='string'){
   if(value.length>20000||/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value))fail();
   if(/(^|_)(id)$/i.test(key)&&value!==''&&!/^[A-Za-z0-9_.-]{1,100}$/.test(value))fail();
   if(/color|background|borderColor/i.test(key)&&value!==''&&!/^#[0-9a-f]{6}$/i.test(value))fail();
   return;
  }
  if(Array.isArray(value)){if(value.length>20000)fail();value.forEach(v=>walk(v,key));return;}
  if(typeof value==='object'){
   if(Object.getPrototypeOf(value)!==Object.prototype)fail();
   for(const k of Object.keys(value)){if(['__proto__','prototype','constructor'].includes(k))fail();walk(value[k],k);}
   return;
  }
  fail();
 };
 walk(data);
 if(data.workTypes!==undefined&&(!Array.isArray(data.workTypes)||data.workTypes.some(t=>!t||!/^[A-Za-z0-9_.-]{1,100}$/.test(t.id)||typeof t.name!=='string'||!t.name.trim()||t.name.length>40||typeof t.prefix!=='string'||t.prefix.length>8||typeof t.timed!=='boolean')))fail();
 if(data.monthLinks!==undefined&&(Object.getPrototypeOf(data.monthLinks)!==Object.prototype||Object.entries(data.monthLinks).some(([k,v])=>!/^\d{4}-\d{2}$/.test(k)||!validFolderLink(v))))fail();
 const uniqueIds=arr=>{const ids=new Set();for(const item of arr){if(!item||typeof item!=='object'||Array.isArray(item)||typeof item.id!=='string'||!/^[A-Za-z0-9_.-]{1,100}$/.test(item.id)||ids.has(item.id))fail();ids.add(item.id);}};
 const checkDate=(obj,key)=>{if(obj[key]!==undefined&&obj[key]!==''&&!validDate(obj[key]))fail();};
 const checkBool=(obj,key)=>{if(obj[key]!==undefined&&typeof obj[key]!=='boolean')fail();};
 uniqueIds(data.works);uniqueIds(data.commitments);uniqueIds(data.notes);uniqueIds(data.categories);
 for(const w of data.works){
  if(w.workType!==undefined&&!['presa_visione','lavoro','riunione','offerta','ferie',...(data.workTypes||[]).map(t=>t.id)].includes(w.workType))fail();
  if(typeof w.title!=='string'||w.title.length>500||!Array.isArray(w.tasks||[])||!Array.isArray(w.extraActivities||[])||!Array.isArray(w.intervals||[]))fail();
  if(w.description!==undefined&&(typeof w.description!=='string'||w.description.length>10000))fail();
  for(const key of ['start','end'])checkDate(w,key);
  if(w.start&&w.end&&w.end<w.start)fail();
  for(const key of ['startTime','endTime'])if(w[key]!==undefined&&w[key]!==''&&!/^([01]\d|2[0-3]):([0-5]\d)$/.test(w[key]))fail();
  uniqueIds(w.tasks||[]);uniqueIds(w.extraActivities||[]);
  for(const interval of w.intervals||[]){if(!interval||typeof interval!=='object'||Array.isArray(interval)||!validDate(interval.start)||!validDate(interval.end)||interval.end<interval.start)fail();}
  for(const a of [...(w.tasks||[]),...(w.extraActivities||[])]){
   for(const k of ['text','title','notes'])if(a[k]!==undefined&&(typeof a[k]!=='string'||a[k].length>10000))fail();
   for(const k of ['date','startDate','endDate','originalDate'])checkDate(a,k);
   const activityStart=a.startDate||a.date||'',activityEnd=a.endDate||a.date||activityStart;if(activityStart&&activityEnd&&activityEnd<activityStart)fail();
   for(const k of ['done','needsPurchase','isExtra'])checkBool(a,k);
   if(a.completedAt!==undefined&&(typeof a.completedAt!=='number'||!Number.isFinite(a.completedAt)||a.completedAt<0))fail();
  }
 }
 for(const item of [...data.commitments,...data.notes]){
  for(const k of ['title','body','description'])if(item[k]!==undefined&&(typeof item[k]!=='string'||item[k].length>10000))fail();
  checkDate(item,'date');
 }
 for(const c of data.categories)if(typeof c.name!=='string'||c.name.length>200||typeof c.color!=='string'||!/^#[0-9a-f]{6}$/i.test(c.color))fail();
 return data;
}
$('#importFile').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 if(!confirm('Importare questo backup e sostituire tutti i dati attualmente presenti in APP CANTIERE? È consigliabile esportare prima una copia di sicurezza.')){e.target.value='';return;}
 const previous=cloneData(db);
 try{
  if(file.size>5*1024*1024)throw Error('Backup troppo grande');
  const raw=await file.text();
  if(raw.length>5*1024*1024)throw Error('Backup troppo grande');
  const imported=validateBackupData(withDefaults(JSON.parse(raw)));
  db=cloneData(imported);
  const saved=await save(true);
  if(!saved){db=previous;render();throw Error('Salvataggio non riuscito');}
  blockedData=null;
  alert('Backup importato e salvato.');
 }catch(err){
  db=previous;render();
  alert(err.message==='Backup troppo grande'?'Il backup supera il limite di 5 MB.':err.message==='Salvataggio non riuscito'?'Importazione annullata: il salvataggio non è riuscito e i dati precedenti sono stati mantenuti.':'Backup non valido o contenente dati non sicuri. Nessun dato è stato modificato.');
 }
 e.target.value='';
};
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').then(()=>$('#offlineStatus').textContent='Pronta per la cache offline dopo il primo caricamento.').catch(()=>$('#offlineStatus').textContent='Cache offline non disponibile in questa anteprima.');
const loaded=load();
// Il pulsante delle ore ha la stessa larghezza di "Oggi".
(()=>{const t=$('#todayBtn');if(!t||!window.ResizeObserver)return;new ResizeObserver(()=>{if(t.offsetWidth)t.parentElement.style.setProperty('--today-w',t.offsetWidth+'px');}).observe(t);})();

// Pulsante TIME: scelta della vista.
(()=>{const b=$('#timeViewBtn');if(!b)return;
 b.onclick=()=>{const d=document.createElement('dialog');d.className='folder-dialog view-dialog';
  d.innerHTML='<h2>Vista calendario</h2><div class="view-options">'+Object.entries(VIEW_NAMES).map(([k,v])=>`<button type="button" data-mode="${k}">${v}</button>`).join('')+'</div><button type="button" data-cancel class="secondary">Annulla</button>';
  d.querySelectorAll('[data-mode]').forEach(x=>{x.className=x.dataset.mode===calendarMode?'primary':'secondary';x.onclick=()=>{d.close();setCalendarMode(x.dataset.mode);};});
  d.querySelector('[data-cancel]').onclick=()=>d.close();d.addEventListener('close',()=>d.remove());
  document.body.appendChild(d);d.showModal();};
})();
// Con "Vai a mese e anno" in vista settimana si apre la prima settimana del mese.
$('#calendarJumpForm').addEventListener('submit',()=>{if(calendarMode==='week'){cursor.setDate(4);renderCalendar();}else if(calendarMode!=='month')renderCalendar();});

// Vista a 2 settimane: altezza delle caselle misurata sullo spazio realmente libero.
function fitWeekRows(){
 const grid=$('#calendar'),view=$('#calendarView');
 grid.style.removeProperty('--rowh');
 const row=grid.querySelector('.week-row');
 if(calendarMode!=='week'||view.classList.contains('hidden')||!row)return;
 const probe=document.createElement('div');probe.style.cssText='position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom,0px)';document.body.appendChild(probe);
 const safe=parseFloat(getComputedStyle(probe).paddingBottom)||0;probe.remove();
 const free=innerHeight-(row.getBoundingClientRect().top+scrollY)-safe-2;
 grid.style.setProperty('--rowh',Math.max(120,Math.floor(free/2))+'px');
}
addEventListener('resize',()=>requestAnimationFrame(fitWeekRows));
new MutationObserver(()=>requestAnimationFrame(fitWeekRows)).observe($('#calendar'),{childList:true});
new MutationObserver(()=>{if(!$('#calendarView').classList.contains('hidden'))requestAnimationFrame(fitWeekRows);}).observe($('#calendarView'),{attributes:true,attributeFilter:['class']});
requestAnimationFrame(fitWeekRows);


// Impostazioni: tipologie di lavoro.
function renderWorkTypes(){
 const list=$('#categoryList');if(!list)return;
 list.innerHTML=workTypes().map(t=>`<div class="categoryrow"><span>${escapeHTML(t.name)}${t.prefix?` <small>(${escapeHTML(t.prefix)})</small>`:''}</span><button type="button" class="secondary" data-type="${escapeHTML(t.id)}">Modifica</button></div>`).join('');
 list.querySelectorAll('[data-type]').forEach(b=>b.onclick=()=>editWorkType(b.dataset.type));
}
function editWorkType(id){
 const t=workTypes().find(x=>x.id===id),d=document.createElement('dialog');d.className='folder-dialog';
 d.innerHTML=`<form><h2>${t?'Modifica':'Aggiungi'} tipologia</h2><div class="field"><label for="typeName">Nome</label><input id="typeName" maxlength="40" required></div><div class="field"><label for="typePrefix">Sigla nel calendario (facoltativa)</label><input id="typePrefix" maxlength="8"></div>${id==='ferie'?'':'<label class="type-timed"><input id="typeTimed" type="checkbox"> Con orario di inizio e fine</label>'}<div class="folder-actions">${t&&id!=='lavoro'?'<button type="button" class="danger" data-delete-type>Elimina</button>':''}<button type="button" class="secondary" data-cancel>Annulla</button><button type="submit" class="primary">Salva</button></div></form>`;
 d.querySelector('#typeName').value=t?.name||'';d.querySelector('#typePrefix').value=t?.prefix||'';
 const timed=d.querySelector('#typeTimed');if(timed)timed.checked=!!t?.timed;
 d.querySelector('[data-cancel]').onclick=()=>d.close();d.addEventListener('close',()=>d.remove());
 const del=d.querySelector('[data-delete-type]');if(del)del.onclick=()=>{
  const used=db.works.filter(w=>(w.workType||'lavoro')===id).length;
  if(used)return alert(`Non puoi eliminare "${t.name}": è usata da ${used} ${used===1?'lavoro':'lavori'}. Cambia prima la tipologia.`);
  if(!confirm(`Eliminare la tipologia "${t.name}"?`))return;
  const rest=(db.workTypes||[]).filter(x=>x.id!==id);
  db.workTypes=DEFAULT_WORK_TYPES.some(x=>x.id===id)?[...rest,{...t,removed:true}]:rest;
  d.close();save();};
 d.querySelector('form').onsubmit=e=>{e.preventDefault();const name=d.querySelector('#typeName').value.trim();if(!name)return;
  if(workTypes().some(x=>x.id!==id&&x.name.toLowerCase()===name.toLowerCase()))return alert('Esiste già una tipologia con questo nome.');
  const item={id:id||uid(),name,prefix:d.querySelector('#typePrefix').value.trim(),timed:!!timed?.checked};
  db.workTypes=[...(db.workTypes||[]).filter(x=>x.id!==item.id),item];
  if(!DEFAULT_WORK_TYPES.some(x=>x.id===item.id)){const order=workTypes().map(x=>x.id);db.workTypes.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));}
  d.close();save();};
 document.body.appendChild(d);d.showModal();
}
$('#addCategoryBtn').onclick=()=>editWorkType(null);
syncWorkTypes();render();


// Notifiche push: gli avvisi stanno nel lavoro, il server cloud li invia all'ora giusta.
const UNITS={m:['minuti',60000],h:['ore',3600000],d:['giorni',86400000],w:['settimane',604800000]};
const PUSH_KEY='app-cantiere-push';
function pushConfig(){try{return JSON.parse(localStorage.getItem(PUSH_KEY))||{};}catch{return{};}}
function setPushConfig(c){localStorage.setItem(PUSH_KEY,JSON.stringify(c));}
function reminderList(){
 const base=pushConfig().base||'08:00',now=Date.now(),out=[];
 db.works.forEach(w=>(w.reminders||[]).forEach(r=>{
  const unit=UNITS[r.unit];if(!unit||!(r.n>=0))return;
  const timed=timedWorkTypes.includes(w.workType)&&w.startTime;
  [w,...(w.intervals||[])].forEach(p=>{if(!p.start)return;const time=timed?w.startTime:base;
   let start=new Date(`${p.start}T${time}:00`),at;
   // giorni e settimane seguono il calendario, anche con il cambio dell'ora
   if(r.unit==='d'||r.unit==='w'){const d=new Date(start);d.setDate(d.getDate()-r.n*(r.unit==='w'?7:1));at=d.getTime();}else at=start.getTime()-r.n*unit[1];
   if(at>now-60000)out.push({id:`${w.id}|${at}`,at,title:w.title,body:`${fmt(p.start)}${timed?' alle '+time:''}`});});
 }));
 return out.sort((a,b)=>a.at-b.at).slice(0,300);
}
async function server(path,body){
 const c=pushConfig();
 const res=await fetch(c.url.replace(/\/+$/,'')+path,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify(body||{})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw new Error(data.error||'Errore del server '+(data.status||res.status));
 return data;
}
async function syncReminders(){
 const c=pushConfig();if(!c.active||blockedData!==null)return;
 try{const sub=await(await navigator.serviceWorker.ready).pushManager.getSubscription();if(!sub)throw new Error('Notifiche da riattivare');
  await server('/sync',{device:c.device,subscription:sub.toJSON(),reminders:reminderList()});setPushStatus('Avvisi aggiornati sul server.');
 }catch(e){setPushStatus('Avvisi non aggiornati: '+e.message);}
}
let syncTimer=null;
const queueSync=()=>{clearTimeout(syncTimer);syncTimer=setTimeout(async()=>{await cloudSync();await syncReminders();},800);};
const saveLocal=save;
save=function(...args){if(isReadonly()){db=cloneData(lastSavedDb);render();alert('Accesso in sola lettura: non puoi modificare.');return Promise.resolve(false);}return saveLocal(...args).then(ok=>{queueSync();return ok;});};
addEventListener('online',queueSync);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)queueSync();});
function setPushStatus(text){const el=$('#pushStatus');if(el)el.textContent=text;}
async function enablePush(){
 if(!('PushManager' in window)||!('Notification' in window))throw new Error('Apri l’app dall’icona sulla schermata Home (iOS 16.4 o successivo).');
 if(await Notification.requestPermission()!=='granted')throw new Error('Permesso notifiche non concesso.');
 const {key}=await server('/key');
 const raw=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
 const reg=await navigator.serviceWorker.ready;
 const old=await reg.pushManager.getSubscription();if(old)await old.unsubscribe();
 await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:raw});
 const c=pushConfig();setPushConfig({...c,active:true,device:c.device||uid()});
 await syncReminders();
}
(()=>{const form=$('#pushForm');if(!form)return;const c=pushConfig();
 $('#pushUrl').value=c.url||'';$('#pushKey').value=c.key||'';$('#pushBase').value=c.base||'08:00';
 if(c.active)setPushStatus('Notifiche attive su questo dispositivo.');
 const store=()=>{const url=$('#pushUrl').value.trim(),key=$('#pushKey').value.trim();if(!/^https:\/\//.test(url)||!key){alert('Inserisci l’indirizzo https del server e la chiave.');return false;}setPushConfig({...pushConfig(),url,key,base:$('#pushBase').value||'08:00'});return true;};
 form.onsubmit=async e=>{e.preventDefault();if(!store())return;try{await enablePush();alert('Notifiche attivate.');}catch(x){alert(x.message);}};
 $('#pushTest').onclick=async()=>{if(!store())return;try{await server('/test',{device:pushConfig().device});alert('Notifica di prova inviata.');}catch(x){alert(x.message);}};
})();
function openNotifyDialog(id){
 const w=db.works.find(x=>x.id===id);if(!w)return;
 const d=document.createElement('dialog');d.className='folder-dialog';
 d.innerHTML='<form><h2>Avvisami</h2><p class="taskmeta"></p><div id="notifyList"></div><div class="field"><label for="notifyN">Quanto prima dell’evento</label><input id="notifyN" type="number" inputmode="numeric" min="0" max="999" value="1" required></div><div class="field"><label for="notifyUnit">Unità</label><select id="notifyUnit"><option value="m">Minuti prima</option><option value="h">Ore prima</option><option value="d" selected>Giorni prima</option><option value="w">Settimane prima</option></select></div><div class="folder-actions"><button type="button" class="secondary" data-cancel>Chiudi</button><button type="submit" class="primary">Aggiungi avviso</button></div></form>';
 d.querySelector('p').textContent=w.title+(pushConfig().active?'':' · attiva le notifiche in Impostazioni');
 const list=()=>{const box=d.querySelector('#notifyList');box.innerHTML=(w.reminders||[]).map((r,i)=>`<div class="notify-row"><span>${Number(r.n)} ${UNITS[r.unit]?.[0]||''} prima</span><button type="button" class="danger" data-i="${i}">Elimina</button></div>`).join('');
  box.querySelectorAll('[data-i]').forEach(b=>b.onclick=async()=>{const work=db.works.find(x=>x.id===id);work.reminders.splice(Number(b.dataset.i),1);await save();reopen();});};
 const reopen=()=>{d.close();openNotifyDialog(id);};
 list();
 d.querySelector('[data-cancel]').onclick=()=>d.close();d.addEventListener('close',()=>d.remove());
 d.querySelector('form').onsubmit=async e=>{e.preventDefault();const n=Math.floor(Number(d.querySelector('#notifyN').value)),unit=d.querySelector('#notifyUnit').value;
  if((w.reminders||[]).some(r=>r.n===n&&r.unit===unit))return alert('Questo avviso c’è già.');
  w.reminders=[...(w.reminders||[]),{n,unit}];await save();showWork(id);reopen();};
 document.body.appendChild(d);d.showModal();
}
queueSync();

// Avvisi nella finestra di creazione e modifica del lavoro: si salvano con il lavoro.
function bindEditorReminders(initial){
 const box=$('#editorFields .editor-reminders');let list=initial.map(r=>({n:r.n,unit:r.unit}));
 const draw=()=>{box.querySelector('[name=reminders]').value=JSON.stringify(list);const el=box.querySelector('.reminder-list');el.innerHTML=list.map((r,i)=>`<div class="notify-row"><span>${Number(r.n)} ${UNITS[r.unit]?.[0]||''} prima</span><button type="button" class="danger" data-i="${i}">Elimina</button></div>`).join('');el.querySelectorAll('[data-i]').forEach(b=>b.onclick=()=>{list.splice(Number(b.dataset.i),1);draw();});};
 box.querySelector('.reminder-btn').onclick=()=>{const n=Math.floor(Number(box.querySelector('.reminder-n').value)),unit=box.querySelector('.reminder-unit').value;if(!(n>=0&&n<=999))return alert('Inserisci un numero da 0 a 999.');if(!list.some(r=>r.n===n&&r.unit===unit))list.push({n,unit});draw();};
 draw();
}

// Condivisione tra dispositivi: ogni elemento è un record; si inviano solo quelli cambiati.
const SYNC_KEY='app-cantiere-sync';
const syncState=()=>{try{return JSON.parse(localStorage.getItem(SYNC_KEY))||{};}catch{return{};}};
const storeSync=v=>localStorage.setItem(SYNC_KEY,JSON.stringify(v));
const setSyncStatus=t=>{const el=$('#syncStatus');if(el)el.textContent=t;};
function flatData(data){
 const m=new Map(),put=(k,v)=>m.set(k,JSON.stringify(v));
 (data.works||[]).forEach(w=>{const{tasks,extraActivities,...rest}=w;put('w:'+w.id,rest);(tasks||[]).forEach(t=>put(`t:${w.id}:${t.id}`,t));(extraActivities||[]).forEach(t=>put(`x:${w.id}:${t.id}`,t));});
 (data.commitments||[]).forEach(x=>put('c:'+x.id,x));(data.notes||[]).forEach(x=>put('n:'+x.id,x));(data.categories||[]).forEach(x=>put('k:'+x.id,x));(data.workTypes||[]).forEach(x=>put('y:'+x.id,x));
 Object.entries(data.monthLinks||{}).forEach(([k,v])=>put('m:'+k,v));
 if(data.siteName!==undefined)put('s:siteName',data.siteName);
 return m;
}
function buildData(records){
 const data={works:[],commitments:[],notes:[],categories:[],workTypes:[],monthLinks:{}},works=new Map(),children=[];
 const lists={c:'commitments',n:'notes',k:'categories',y:'workTypes'};
 records.forEach((json,key)=>{const [kind,a]=key.split(':'),v=JSON.parse(json);
  if(kind==='w'){const w={...v,tasks:[],extraActivities:[]};works.set(a,w);data.works.push(w);}
  else if(kind==='t'||kind==='x')children.push([kind,a,v]);
  else if(kind==='m')data.monthLinks[a]=v;
  else if(kind==='s')data.siteName=v;
  else if(lists[kind])data[lists[kind]].push(v);});
 children.forEach(([kind,id,v])=>works.get(id)?.[kind==='t'?'tasks':'extraActivities'].push(v));
 const types=new Set([...DEFAULT_WORK_TYPES,...data.workTypes].map(t=>t.id));
 data.works.forEach(w=>{if(w.workType&&!types.has(w.workType))w.workType='lavoro';});
 return data;
}
let syncing=false;
async function cloudSync(){
 await loaded;
 const state=syncState();
 if(!state.active||syncing||blockedData!==null||!navigator.onLine||document.querySelector('dialog[open]'))return;
 syncing=true;
 try{
  const base=state.base||{},sent=flatData(db),changes=[];
  sent.forEach((v,k)=>{if(base[k]!==v)changes.push({k,v});});
  Object.keys(base).forEach(k=>{if(!sent.has(k))changes.push({k,v:null});});
  let part=state.readonly?[]:changes.slice(0,400);
  const res=await server('/data',{since:state.rev||0,changes:part});
  // ruolo cambiato dall'amministratore
  if(!!res.readonly!==!!state.readonly){storeSync(res.readonly?{active:true,readonly:true,rev:0,base:{}}:{...state,readonly:false});applyRole();if(res.readonly){db={...db,works:[],commitments:[],notes:[]};queueSync();return;}}
  if(res.readonly)part=[];
  // una finestra aperta nel frattempo: si applica al giro successivo
  if(document.querySelector('dialog[open]'))return;
  const now=flatData(db),next={...base};
  part.forEach(c=>{if(c.v===null)delete next[c.k];else next[c.k]=c.v;});
  let changed=false;
  res.rows.forEach(({k,v})=>{
   const edited=now.get(k)!==sent.get(k);
   if(v===null)delete next[k];else next[k]=v;
   if(edited&&!res.readonly)return;
   if(v===null){if(now.delete(k))changed=true;}else if(now.get(k)!==v){now.set(k,v);changed=true;}
  });
  if(changed){const previous=db;db={...db,...buildData(now)};if(await saveLocal()===false){db=previous;render();throw new Error('dati ricevuti non validi');}queueSync();}
  storeSync({...state,readonly:!!res.readonly,rev:res.rev,base:next});
  if(!res.readonly&&changes.length>part.length)queueSync();
  setSyncStatus('Sincronizzato alle '+new Date().toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'}));
 }catch(e){setSyncStatus('Non sincronizzato: '+e.message);}
 finally{syncing=false;}
}
async function startSync(){
 const remote=await server('/data',{since:0});
 await loaded;
 if(remote.rows.length||remote.readonly){
  if(!confirm('Sul server ci sono già dei dati condivisi. I dati di questo dispositivo saranno sostituiti (hai un backup?). Continuare?'))return false;
  const records=new Map(remote.rows.filter(r=>r.v!==null).map(r=>[r.k,r.v]));
  const previous=db;db={...db,siteName:undefined,...buildData(records)};if(db.siteName===undefined)delete db.siteName;
  if(await saveLocal(true)===false){db=previous;render();throw new Error('dati ricevuti non validi');}
  storeSync({active:true,readonly:!!remote.readonly,rev:remote.rev,base:Object.fromEntries(records)});applyRole();
 }else{
  if(!confirm('Il server è vuoto: i dati di questo dispositivo diventeranno quelli condivisi. Continuare?'))return false;
  storeSync({active:true,rev:0,base:{}});
 }
 await cloudSync();return true;
}
async function manageUsers(body){
 const res=await server('/users',body||{}),box=$('#userList');
 box.innerHTML=res.users.map(u=>`<div class="notify-row"><span>${escapeHTML(u.name)} · ${u.viewer?'sola lettura':'completo'}</span><button type="button" class="danger" data-user="${escapeHTML(u.name)}">Rimuovi</button></div>`).join('')||'<p class="small">Nessun utente.</p>';
 box.querySelectorAll('[data-user]').forEach(b=>b.onclick=()=>{if(confirm(`Togliere l’accesso a ${b.dataset.user}?`))manageUsers({remove:b.dataset.user}).catch(e=>alert(e.message));});
 if(res.code){$('#userCode').value=res.code;$('#userCodeBox').hidden=false;}
}
(()=>{if(!$('#syncStart'))return;
 const store=()=>{const url=$('#pushUrl').value.trim(),key=$('#pushKey').value.trim();if(!/^https:\/\//.test(url)&&!/^http:\/\/localhost/.test(url)||!key){alert('Inserisci l’indirizzo del server e il codice.');return false;}setPushConfig({...pushConfig(),url,key});return true;};
 if(syncState().active)setSyncStatus('Condivisione attiva.');
 $('#syncStart').onclick=async()=>{if(!store())return;try{if(await startSync())alert('Condivisione attivata.');}catch(e){alert(e.message);}};
 $('#userForm').onsubmit=async e=>{e.preventDefault();if(!store())return;try{await manageUsers({add:$('#userName').value.trim(),viewer:$('#userRole').value==='viewer'});$('#userName').value='';}catch(x){alert(x.message);}};
 $('#userShow').onclick=()=>{if(store())manageUsers().catch(e=>alert(e.message));};
})();
setInterval(()=>{if(!document.hidden)cloudSync();},30000);

// Sola lettura: si consulta e si aprono i file, senza modificare.
function isReadonly(){return !!syncState().readonly;}
function applyRole(){document.body.classList.toggle('readonly',isReadonly());}
applyRole();
