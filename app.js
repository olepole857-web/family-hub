/* FAMILY HUB · mobile-first shared calendar */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const cfg=window.FAMILY_HUB_CONFIG||{};
const cloud=Boolean(cfg.supabaseUrl&&cfg.supabasePublishableKey);
let now=new Date();
const monthNames=["Januar","Februar","März","April","Mai","Juni","Juli","August","September","Oktober","November","Dezember"];
const dayNames=["So.","Mo.","Di.","Mi.","Do.","Fr.","Sa."];
const st={page:"calendar",month:new Date(now.getFullYear(),now.getMonth(),1),events:[],notes:[],members:[],profiles:[],activeProfileId:null,avatarUrls:{},avatarCache:{},avatarTargetId:null,avatarBusy:false,familyId:null,user:null,client:null,reloading:false,channel:null,busy:false,calendarStartMonth:null,calendarLastMonth:null,pendingTodayJump:true};
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const iso=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
const dateFor=s=>{const [y,m,d]=s.split("-").map(Number);return new Date(y,m-1,d)};
const addDay=(d,n)=>iso(new Date(d.getFullYear(),d.getMonth(),d.getDate()+n));
const uuid=()=>crypto.randomUUID();
const time=e=>e.all_day||!e.event_time?"Ganztägig":String(e.event_time).slice(0,5)+" Uhr";
const sorted=()=>[...st.events].sort((a,b)=>(a.event_date+" "+(a.all_day?"00:00":a.event_time||"99:99")).localeCompare(b.event_date+" "+(b.all_day?"00:00":b.event_time||"99:99")));
const shortDate=s=>dateFor(s).toLocaleDateString("de-DE",{day:"numeric",month:"long",year:"numeric"});
const recurrenceLabels={none:"Einmalig",daily:"Täglich",weekly:"Wöchentlich",monthly:"Monatlich",yearly:"Jährlich"};
function occursOn(e,key){
 const start=e.event_date,frequency=e.repeat_frequency||"none";
 if(!start||key<start||(e.repeat_until&&key>e.repeat_until))return false;
 if(frequency==="none")return key===start||(Boolean(e.event_end_date)&&key>=start&&key<=e.event_end_date);
 const origin=dateFor(start),target=dateFor(key);
 if(frequency==="daily")return true;
 if(frequency==="weekly"){
  const delta=Math.round((Date.UTC(target.getFullYear(),target.getMonth(),target.getDate())-Date.UTC(origin.getFullYear(),origin.getMonth(),origin.getDate()))/86400000);
  return delta%7===0;
 }
 if(frequency==="monthly")return target.getDate()===Math.min(origin.getDate(),new Date(target.getFullYear(),target.getMonth()+1,0).getDate());
 if(frequency==="yearly")return target.getMonth()===origin.getMonth()&&target.getDate()===Math.min(origin.getDate(),new Date(target.getFullYear(),target.getMonth()+1,0).getDate());
 return false;
}
function occurrencesBetween(first,last){
 const start=dateFor(first),end=dateFor(last),hits=[];
 for(let date=new Date(start);date<=end;date.setDate(date.getDate()+1)){
   const key=iso(date);
   for(const e of st.events){
     if(occursOn(e,key))hits.push({...e,event_date:key,_occurrence_date:key,_series_start:e.event_date});
   }
 }
 return hits.sort((a,b)=>(a.event_date+" "+(a.all_day?"00:00":a.event_time||"99:99")).localeCompare(b.event_date+" "+(b.all_day?"00:00":b.event_time||"99:99")));
}

function status(s,type=""){const el=$("statusbar");el.textContent=s;el.className="statusbar "+type}
function localRead(key){try{const v=JSON.parse(localStorage.getItem(key));return Array.isArray(v)?v:null}catch{return null}}
function saveLocal(){if(!cloud){localStorage.setItem("family-hub.events.v1",JSON.stringify(st.events));localStorage.setItem("family-hub.notes.v1",JSON.stringify(st.notes))}}

const profileStorageKey=()=> "family-hub.selected-profile."+st.familyId;
const activeProfile=()=>st.profiles.find(p=>p.id===st.activeProfileId)||null;
const profileName=id=>st.profiles.find(p=>p.id===id)?.display_name||"";
const photoBucket="family-profile-photos";
function profileAvatar(profile,sizeClass=""){
 const name=profile?.display_name||"?";
 const url=profile?.id?st.avatarUrls[profile.id]:null;
 return '<span class="avatar profile-avatar '+esc(sizeClass)+'" aria-label="Profilbild '+esc(name)+'"><span class="avatar-initial">'+esc(name.slice(0,1).toUpperCase())+'</span>'+
 (url?'<img class="avatar-photo" src="'+esc(url)+'" alt="" loading="lazy" referrerpolicy="no-referrer">':'')+'</span>';
}
async function refreshAvatarUrls(){
 const urls={};
 const now=Date.now();
 await Promise.all(st.profiles.map(async p=>{
   if(!p.avatar_path)return;
   const c=st.avatarCache[p.avatar_path];
   if(c?.expires>now){urls[p.id]=c.url;return;}
   try{
     const {data,error}=await st.client.storage.from(photoBucket).createSignedUrl(p.avatar_path,3600*8);
     if(error)throw error;
     if(data?.signedUrl){urls[p.id]=data.signedUrl;st.avatarCache[p.avatar_path]={url:data.signedUrl,expires:Date.now()+3600*7*1000};}
   }catch(e){console.warn("Profilbild nicht geladen",e);}
 }));
 st.avatarUrls=urls;
}

function chooseProfile(id){
 if(!st.profiles.some(p=>p.id===id))return;
 st.activeProfileId=id;
 localStorage.setItem(profileStorageKey(),id);
 if($("profile-dialog").open)$("profile-dialog").close();
 render();
 jumpToTodayOnEntry();
}
function showProfileChooser(){
 if(!cloud||!st.familyId)return;
 $("profile-options").innerHTML=st.profiles.map(p=>
 '<button type="button" class="profile-choice'+(p.id===st.activeProfileId?' profile-selected':'')+'" data-profile-choice="'+esc(p.id)+'">'+
 profileAvatar(p)+'<span>'+esc(p.display_name)+'</span></button>').join("");
 if(!$("profile-dialog").open)$("profile-dialog").showModal();
}
function ensureSelectedProfile(){
 if(!cloud)return;
 const saved=localStorage.getItem(profileStorageKey());
 if(st.profiles.some(p=>p.id===saved))st.activeProfileId=saved;
 else{st.activeProfileId=null;showProfileChooser();}
}

function beginAvatarUpload(profileId){
 if(st.avatarBusy)return;
 const p=st.profiles.find(x=>x.id===profileId);
 if(!p||!cloud)return;
 st.avatarTargetId=profileId;
 const input=$("avatar-file-input");
 input.value="";
 input.click();
}
async function jpegSquare(file){
 if(!file||!file.type.startsWith("image/"))throw Error("Bitte eine Bilddatei auswählen.");
 if(file.size>15*1024*1024)throw Error("Das ausgewählte Bild ist größer als 15 MB.");
 const obj=URL.createObjectURL(file);
 try{
  const img=new Image();
  await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error("Foto konnte nicht gelesen werden. Bitte JPG, PNG oder ein anderes unterstütztes Foto wählen."));img.src=obj;});
  if(!img.naturalWidth||!img.naturalHeight)throw Error("Ungültiges Bild.");
  const side=Math.min(img.naturalWidth,img.naturalHeight);
  const canvas=document.createElement("canvas");canvas.width=320;canvas.height=320;
  const ctx=canvas.getContext("2d");
  if(!ctx)throw Error("Bildbearbeitung wird auf diesem Gerät nicht unterstützt.");
  ctx.fillStyle="#ffffff";ctx.fillRect(0,0,320,320);
  ctx.drawImage(img,(img.naturalWidth-side)/2,(img.naturalHeight-side)/2,side,side,0,0,320,320);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",0.84));
  if(!blob)throw Error("Foto konnte nicht verarbeitet werden.");
  if(blob.size>2*1024*1024)throw Error("Das Foto ist nach der Verarbeitung noch zu groß.");
  return blob;
 }finally{URL.revokeObjectURL(obj);}
}
async function uploadAvatar(profileId,file){
 if(st.avatarBusy)return;
 const p=st.profiles.find(x=>x.id===profileId);
 if(!p)return;
 st.avatarBusy=true;status("Profilfoto wird verarbeitet und hochgeladen …");
 const oldPath=p.avatar_path;
 let newPath=null;
 try{
  const jpeg=await jpegSquare(file);
  newPath=st.familyId+"/"+p.id+"/"+crypto.randomUUID()+".jpg";
  const storage=st.client.storage.from(photoBucket);
  const {error:uploadError}=await storage.upload(newPath,jpeg,{contentType:"image/jpeg",cacheControl:"3600",upsert:false});
  if(uploadError)throw uploadError;
  const {data, error:saveError}=await st.client.from("family_profiles").update({avatar_path:newPath}).eq("id",p.id).eq("family_id",st.familyId).select("id").single();
  if(saveError||!data)throw saveError||Error("Profil wurde nicht gefunden.");
  delete st.avatarCache[newPath];
  if(oldPath){delete st.avatarCache[oldPath];const {error:deleteError}=await storage.remove([oldPath]);if(deleteError)console.warn("Altes Profilfoto konnte nicht gelöscht werden",deleteError);}
  await reload(true);
  status("Profilfoto für "+p.display_name+" gespeichert.");
  newPath=null;
 }catch(e){
  if(newPath)await st.client.storage.from(photoBucket).remove([newPath]).catch(()=>{});
  status("Profilfoto konnte nicht gespeichert werden: "+(e.message||e),"error");
 }finally{st.avatarBusy=false;st.avatarTargetId=null;}
}
async function removeAvatar(profileId){
 if(st.avatarBusy)return;
 const p=st.profiles.find(x=>x.id===profileId);
 if(!p?.avatar_path)return;
 if(!confirm('Profilfoto von "'+p.display_name+'" entfernen?'))return;
 st.avatarBusy=true;
 const oldPath=p.avatar_path;
 try{
  const {data,error}=await st.client.from("family_profiles").update({avatar_path:null}).eq("id",p.id).eq("family_id",st.familyId).select("id").single();
  if(error||!data)throw error||Error("Profil wurde nicht gefunden.");
  delete st.avatarCache[oldPath];
  const {error:removeError}=await st.client.storage.from(photoBucket).remove([oldPath]);
  if(removeError)console.warn("Altes Bildobjekt konnte nicht gelöscht werden",removeError);
  await reload(true);
  status("Profilfoto entfernt.");
 }catch(e){status("Profilfoto konnte nicht entfernt werden: "+(e.message||e),"error");}
 finally{st.avatarBusy=false;}
}
async function renameProfile(id){
 const p=st.profiles.find(x=>x.id===id);
 if(!p)return;
 const entered=prompt("Name für dieses Familienprofil:",p.display_name);
 if(entered===null)return;
 const name=entered.trim();
 if(!name||name.length>70){status("Bitte einen Namen mit 1 bis 70 Zeichen eingeben.","error");return;}
 try{
 const {error}=await st.client.from("family_profiles").update({display_name:name}).eq("id",id).eq("family_id",st.familyId);
 if(error)throw error;
 await reload(true);status("Profil wurde umbenannt.");
 }catch(e){status("Umbenennen fehlgeschlagen: "+(e.message||e),"error");}
}
/* Opening FAMILY HUB returns to today's date; normal scrolling remains unchanged. */
function jumpToTodayOnEntry(force=false){
 if(st.page!=="calendar"||(cloud&&(!st.familyId||$("profile-dialog").open||$("login-dialog").open)))return;
 if(!force&&!st.pendingTodayJump)return;
 st.pendingTodayJump=false;
 now=new Date();
 st.month=new Date(now.getFullYear(),now.getMonth(),1);
 render(true);
 requestAnimationFrame(()=>{
  requestAnimationFrame(()=>{
   const row=document.querySelector(".date-label.today")?.closest(".calendar-row");
   if(row)row.scrollIntoView({behavior:"auto",block:"start"});
   syncCalendarScroll();
  });
 });
}
function goToToday(){
 st.page="calendar";
 jumpToTodayOnEntry(true);
}
function demo(){
st.events=localRead("family-hub.events.v1")||[
{id:uuid(),event_date:iso(now),event_time:"10:30",all_day:false,title:"Arzt",details:""},
{id:uuid(),event_date:iso(now),event_time:"17:00",all_day:false,title:"Einkaufen",details:""},
{id:uuid(),event_date:addDay(now,1),event_time:null,all_day:true,title:"Oma Geburtstag",details:""},
{id:uuid(),event_date:addDay(now,2),event_time:"18:00",all_day:false,title:"Fußball",details:""},
{id:uuid(),event_date:addDay(now,4),event_time:"18:00",all_day:false,title:"Familienessen",details:""}];
st.notes=localRead("family-hub.notes.v1")||[{id:uuid(),body:"Einkaufsliste für das Wochenende",done:false}];
st.members=[{display_name:"Familienmitglied 1"},{display_name:"Familienmitglied 2"},{display_name:"Familienmitglied 3"}];saveLocal();
status("Demo-Modus: Daten werden nur auf diesem Gerät gespeichert. Für die gemeinsame Nutzung Supabase verbinden.","demo");render();jumpToTodayOnEntry();
}
function showLogin(){st.pendingTodayJump=true;st.page="calendar";st.user=null;$("add-button").hidden=true;$("main-content").innerHTML='<div class="panel"><h1>Willkommen bei FAMILY HUB</h1><p>Bitte anmelden, um den Familienkalender zu sehen.</p></div>';if(!$("login-dialog").open)$("login-dialog").showModal()}
function hideLogin(){if($("login-dialog").open)$("login-dialog").close()}
async function initCloud(){
if(!window.supabase?.createClient){status("Supabase-Bibliothek konnte nicht geladen werden. Bitte Verbindung prüfen.","error");return}
try{st.client=window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
st.client.auth.onAuthStateChange((event)=>{if(event==="SIGNED_OUT"){if(st.channel){st.client.removeChannel(st.channel);st.channel=null}st.familyId=null;st.events=[];st.notes=[];st.members=[];st.profiles=[];st.activeProfileId=null;if($("profile-dialog").open)$("profile-dialog").close();status("Bitte anmelden.");showLogin()}});
const {data,error}=await st.client.auth.getSession();if(error)throw error;
if(data.session){st.user=data.session.user;await reload()}else showLogin();
window.addEventListener("focus",()=>{if(st.user)reload(true)});
let lastHiddenAt=null;
document.addEventListener("visibilitychange",()=>{
 if(document.hidden){lastHiddenAt=Date.now();return;}
 const oldDay=iso(now),newDay=iso(new Date());
 now=new Date();
 const awayFor=lastHiddenAt?Date.now()-lastHiddenAt:0;
 lastHiddenAt=null;
 if(st.page==="calendar"&&(awayFor>=10000||oldDay!==newDay)&&![...document.querySelectorAll("dialog")].some(x=>x.open)){
  jumpToTodayOnEntry(true);
 }
 if(st.user)reload(true);
});
setInterval(()=>{if(!document.hidden&&st.user)reload(true)},30000);
}catch(e){status("Anmeldung kann nicht gestartet werden: "+(e.message||e),"error");showLogin()}
}
async function reload(quiet=false){
if(st.reloading||!st.user)return;st.reloading=true;
try{
const {data:member,error:memberError}=await st.client.from("family_members").select("family_id").eq("user_id",st.user.id).maybeSingle();
if(memberError)throw memberError;
if(!member){st.familyId=null;st.events=[];st.notes=[];st.members=[];st.profiles=[];st.activeProfileId=null;status("Konto ist noch keiner Familie zugeordnet. Bitte in Supabase freischalten.","error");hideLogin();render();return}
st.familyId=member.family_id;
const r=await Promise.all([
st.client.from("events").select("id,title,event_date,event_end_date,event_time,all_day,details,created_by,profile_id,repeat_frequency,repeat_until").eq("family_id",st.familyId),
st.client.from("notes").select("id,body,done,created_by,profile_id").eq("family_id",st.familyId),
st.client.from("family_members").select("user_id,display_name").eq("family_id",st.familyId),
st.client.from("family_profiles").select("id,slot_number,display_name,avatar_path").eq("family_id",st.familyId).order("slot_number")]);
for(const x of r)if(x.error)throw x.error;
st.events=r[0].data||[];st.notes=r[1].data||[];st.members=r[2].data||[];st.profiles=r[3].data||[];
await refreshAvatarUrls();
hideLogin();if(!quiet)status("Gemeinsamer Kalender verbunden – alle Familienmitglieder sehen die Änderungen.","demo");
if(!st.channel){st.channel=st.client.channel("family-hub-"+st.familyId).on("postgres_changes",{event:"*",schema:"public",table:"events",filter:"family_id=eq."+st.familyId},()=>reload(true)).on("postgres_changes",{event:"*",schema:"public",table:"notes",filter:"family_id=eq."+st.familyId},()=>reload(true)).on("postgres_changes",{event:"*",schema:"public",table:"family_profiles",filter:"family_id=eq."+st.familyId},()=>reload(true)).subscribe()}
render();ensureSelectedProfile();jumpToTodayOnEntry();
}catch(e){status("Laden fehlgeschlagen: "+(e.message||e),"error");if(!quiet)render()}finally{st.reloading=false}
}
function iconFor(title){const t=title.toLowerCase();if(/arzt|klinik|zahnarzt/.test(t))return "♧";if(/einkauf/.test(t))return "🛒";if(/geburtstag|feier/.test(t))return "🎁";if(/schule|uni/.test(t))return "🎓";if(/fußball|sport/.test(t))return "⚽";if(/essen/.test(t))return "🍴";if(/müll/.test(t))return "♻";if(/flug|urlaub/.test(t))return "✈";return "•"}
function eventButton(e){
 const profile=st.profiles.find(p=>p.id===e.profile_id);
 const author=profile?.display_name||"";
 const isRange=(e.repeat_frequency||"none")==="none"&&e.event_end_date&&e.event_end_date>(e._series_start||e.event_date);
 return '<button class="event-item" type="button" data-event-id="'+esc(e.id)+'">'+
 '<span class="event-icon" aria-hidden="true">'+iconFor(e.title)+'</span>'+
 '<span class="event-info"><span class="event-title">'+esc(e.title)+'</span><br><span class="event-time">'+esc(time(e))+'</span>'+(e.repeat_frequency&&e.repeat_frequency!=="none"?'<span class="recurrence-marker" title="'+esc(recurrenceLabels[e.repeat_frequency])+'">↻ '+esc(recurrenceLabels[e.repeat_frequency])+'</span>':'')+(isRange?'<span class="recurrence-marker multi-day-marker" title="Mehrtägiger Termin">📅 bis '+esc(shortDate(e.event_end_date))+'</span>':'')+
 (author?'<span class="event-author-with-avatar">'+profileAvatar(profile,"author-avatar")+'<span class="event-author">Eingetragen von '+esc(author)+'</span></span>':'')+
 '</span></button>';
}
function week(d){const x=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));x.setUTCDate(x.getUTCDate()+4-(x.getUTCDay()||7));const y=x.getUTCFullYear();return [Math.ceil(((x-new Date(Date.UTC(y,0,1)))/86400000+1)/7),y]}

/* Gesetzliche Feiertage NRW (§ 2 Feiertagsgesetz NW).
   Dynamically calculated per year; never written to Supabase, so no duplicate entries. */
const holidayCache=new Map();
function easterSunday(year){
  // Gregorian Easter (Meeus/Jones/Butcher), valid for the app's year picker 2000–2100.
  const a=year%19,b=Math.floor(year/100),c=year%100;
  const d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25);
  const g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30;
  const i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k+7)%7;
  const m=Math.floor((a+11*h+22*l)/451);
  const n=h+l-7*m+114;
  return new Date(year,Math.floor(n/31)-1,(n%31)+1);
}
function nrwHolidays(year){
  if(holidayCache.has(year))return holidayCache.get(year);
  const result=new Map(),easter=easterSunday(year);
  const fixed=(month,day,label)=>result.set(iso(new Date(year,month-1,day)),label);
  const movable=(offset,label)=>result.set(addDay(easter,offset),label);
  fixed(1,1,"Neujahr");
  movable(-2,"Karfreitag");
  movable(1,"Ostermontag");
  fixed(5,1,"Tag der Arbeit");
  movable(39,"Christi Himmelfahrt");
  movable(50,"Pfingstmontag");
  movable(60,"Fronleichnam");
  fixed(10,3,"Tag der Deutschen Einheit");
  fixed(11,1,"Allerheiligen");
  fixed(12,25,"1. Weihnachtsfeiertag");
  fixed(12,26,"2. Weihnachtsfeiertag");
  holidayCache.set(year,result);
  return result;
}
function holidayLabel(title){
  return '<div class="nrw-holiday" role="note" aria-label="Gesetzlicher Feiertag in Nordrhein-Westfalen: '+esc(title)+'">'+
   '<span class="nrw-holiday-name">'+esc(title)+'</span>'+
   '<span class="nrw-holiday-caption">Gesetzlicher Feiertag · NRW</span></div>';
}
function calendarMonthHTML(month){
 const y=month.getFullYear(),m=month.getMonth(),last=new Date(y,m+1,0).getDate();
 const monthKey=y+"-"+String(m+1).padStart(2,"0");
 const events=occurrencesBetween(iso(new Date(y,m,1)),iso(new Date(y,m,last))),holidays=nrwHolidays(y);
 let h='<section class="calendar-month" data-month="'+monthKey+'" aria-label="'+monthNames[m]+' '+y+'">';
 h+='<h2 class="calendar-month-title">'+monthNames[m]+' '+y+'</h2>';
 for(let d=1;d<=last;d++){
  const date=new Date(y,m,d),key=iso(date);
  if(d===1||date.getDay()===1){
   const [w,yr]=week(date);
   h+='<div class="week-title"><h2>KW '+w+', '+yr+'</h2><small>Termine im Überblick</small></div>';
  }
  h+='<div class="calendar-row"><div class="date-label '+(key===iso(now)?"today":"")+'"><span class="weekday">'+dayNames[date.getDay()]+'</span><span class="day-number">'+d+'</span></div><div class="date-card">';
  const dayEvents=events.filter(e=>e.event_date===key),holiday=holidays.get(key);
  if(holiday)h+=holidayLabel(holiday);
  h+=dayEvents.map(eventButton).join("");
  h+='<button type="button" class="add-day'+(dayEvents.length?' has-events':'')+'" data-add-date="'+key+'" aria-label="Weiteren Termin am '+d+'. '+monthNames[m]+' hinzufügen">'+(dayEvents.length?'+ Weiteren Termin hinzufügen':'+ Termin hinzufügen')+'</button>';
  h+='</div></div>';
 }
 return h+'</section>';
}
function calendar(){
 const start=st.calendarStartMonth||new Date(st.month.getFullYear(),st.month.getMonth(),1);
 const last=st.calendarLastMonth&&st.calendarLastMonth>=start?st.calendarLastMonth:new Date(start.getFullYear(),start.getMonth()+1,1);
 st.calendarStartMonth=start;
 st.calendarLastMonth=last;
 let months="";
 for(let cursor=new Date(start);cursor<=last;cursor.setMonth(cursor.getMonth()+1))months+=calendarMonthHTML(cursor);
 return '<div class="month-navigation"><button class="text-button" data-month-shift="-1">← Vorheriger Monat</button><button class="text-button" data-month-shift="1">Nächster Monat →</button></div>'+
 '<div id="calendar-months">'+months+'</div>'+
 '<div id="calendar-load-more" class="calendar-load-more" aria-hidden="true"></div>';
}
function appendNextCalendarMonth(){
 const container=$("calendar-months");
 if(st.page!=="calendar"||!container||!st.calendarLastMonth)return;
 const next=new Date(st.calendarLastMonth.getFullYear(),st.calendarLastMonth.getMonth()+1,1);
 container.insertAdjacentHTML("beforeend",calendarMonthHTML(next));
 st.calendarLastMonth=next;
}
function syncCalendarScroll(){
 if(st.page!=="calendar")return;
 const container=$("calendar-months");
 if(!container)return;
 const months=container.querySelectorAll(".calendar-month");
 const threshold=Math.min(window.innerHeight*0.35,240);
 let active=months[0];
 for(const month of months){
  if(month.getBoundingClientRect().top<=threshold)active=month;
  else break;
 }
 if(active){
  const [year,month]=active.dataset.month.split("-").map(Number);
  st.month=new Date(year,month-1,1);
  $("month-title").textContent=monthNames[month-1]+" "+year;
 }
 const loader=$("calendar-load-more");
 if(loader&&loader.getBoundingClientRect().top<window.innerHeight+1000)appendNextCalendarMonth();
}
function home(){const n=occurrencesBetween(iso(now),addDay(now,400)).slice(0,8);return '<div class="today-feature"><div><span class="pill">FAMILY HUB</span><h1 class="page-title" style="margin-top:13px">Hallo, Familie!</h1><p>'+now.toLocaleDateString("de-DE",{weekday:"long",day:"numeric",month:"long"})+'</p></div><button class="outlined-button" data-go="calendar">Kalender →</button></div><div class="card-grid"><div class="mini-stat"><b>'+st.events.filter(e=>occursOn(e,iso(now))).length+'</b><span>Termine heute</span></div><div class="mini-stat"><b>'+(cloud?st.profiles.length:st.members.length)+'</b><span>Familienprofile</span></div></div><div class="section-heading"><h2>Nächste Termine</h2></div>'+(n.length?n.map(e=>'<div class="panel"><small class="muted">'+shortDate(e.event_date)+'</small>'+eventButton(e)+'</div>').join(""):'<div class="panel">Keine Termine geplant</div>')}
function family(){
 if(!cloud)return '<h1 class="page-title">Unsere Familie</h1><p>Familienprofile werden im gemeinsamen Kalender angezeigt.</p>';
 const current=activeProfile();
 return '<h1 class="page-title">Unsere Familie</h1>'+
 '<p class="lead">Ein Login für alle. Jede Person wählt auf ihrem Gerät einmal ihr Profil.</p>'+
 '<div class="panel"><div class="current-profile">'+profileAvatar(current,"active-profile-avatar")+
 '<div><small class="muted">Auf diesem Gerät ausgewählt</small><br><b>'+esc(current?.display_name||'Noch kein Profil')+'</b></div></div>'+
 '<button type="button" class="secondary-button full-width" data-switch-profile="1">Profil wechseln</button></div>'+
 '<div class="panel"><div class="section-heading" style="margin-top:0"><h2>Familienprofile</h2><small>'+st.profiles.length+' von 6</small></div>'+
 st.profiles.map(p=>'<div class="person-row family-profile-row">'+
 profileAvatar(p,"family-profile-avatar")+
 '<div class="person-label"><b>'+esc(p.display_name)+'</b><span>'+(current?.id===p.id?'Auf diesem Gerät aktiv':'Profil '+p.slot_number)+'</span></div>'+
 '<div class="profile-actions">'+
 '<button type="button" class="secondary-button profile-photo-button" data-upload-avatar="'+esc(p.id)+'" aria-label="Foto von '+esc(p.display_name)+' '+(p.avatar_path?'ändern':'hochladen')+'">📷 '+(p.avatar_path?'Ändern':'Foto')+'</button>'+
 (p.avatar_path?'<button type="button" class="photo-remove-button" data-remove-avatar="'+esc(p.id)+'" aria-label="Profilfoto von '+esc(p.display_name)+' entfernen" title="Foto entfernen">✕</button>':'')+
 '<button type="button" class="outlined-button rename-profile-button" data-rename-profile="'+esc(p.id)+'" aria-label="'+esc(p.display_name)+' umbenennen" title="Name ändern">✎</button>'+
 '</div></div>').join('')+
 '</div><div class="panel guide"><b>Profilfotos</b><p class="muted">Tippe auf „Foto“, um ein echtes Bild auszuwählen. Das Bild wird quadratisch zugeschnitten und geschützt für eure Familie gespeichert. Mit „Ändern“ kannst du es ersetzen.</p><b>Gut zu wissen</b><p class="muted">Das ausgewählte Profil wird auf diesem Gerät gespeichert. Wer das gemeinsame Passwort kennt, kann jedes Profil wechseln und Fotos ändern.</p></div>';
}
function notes(){
 return '<h1 class="page-title">Familien-Merkzettel</h1><p class="lead">Aufgaben und Einkaufsnotizen für alle.</p>'+
 (st.notes.length?st.notes.map(n=>'<div class="note-row"><input type="checkbox" data-note-check="'+esc(n.id)+'" '+(n.done?"checked":"")+' aria-label="Erledigt"><button class="note-button '+(n.done?"done":"")+'" data-note-id="'+esc(n.id)+'">'+esc(n.body)+(profileName(n.profile_id)?'<span class="note-author-with-avatar">'+profileAvatar(st.profiles.find(p=>p.id===n.profile_id),"author-avatar")+'<span class="note-author">Eingetragen von '+esc(profileName(n.profile_id))+'</span></span>':'')+'</button><button class="note-more" data-note-id="'+esc(n.id)+'" aria-label="Notiz bearbeiten">✎</button></div>').join(""):'<div class="panel empty-state"><strong>Keine Notizen</strong>Tippe auf +.</div>');
}
function help(){return '<h1 class="page-title">Hilfe & Einrichtung</h1><div class="panel guide"><h2>So funktioniert FAMILY HUB</h2><p>Tippe auf eine leere Tageskachel, um einen Termin einzutragen. Tippe auf einen Termin, um ihn zu bearbeiten oder zu löschen. Mit + kannst du jederzeit etwas hinzufügen.</p><p>Die Daten bleiben im Demo-Modus nur auf dem jeweiligen Gerät. Für den gemeinsamen Kalender meldet ihr euch mit dem Familienkonto an und wählt auf jedem Gerät einmal ein Profil aus. Die Namen können unter Familie geändert werden.</p><p>Auf dem iPhone: Safari → Teilen → Zum Home-Bildschirm. Auf Android: Browser-Menü → App installieren.</p></div>'}
function render(resetCalendar=false){
 const threshold=Math.min(window.innerHeight*0.35,240);
 const existing=!resetCalendar&&st.page==="calendar"
  ? [...document.querySelectorAll("#calendar-months .calendar-month")]:[];
 const anchor=existing.find(m=>m.getBoundingClientRect().bottom>threshold);
 const saved=anchor?{key:anchor.dataset.month,top:anchor.getBoundingClientRect().top}:null;
 if(saved){
  const [year,month]=saved.key.split("-").map(Number);
  st.month=new Date(year,month-1,1);
 }
 if(cloud&&!st.user){showLogin();return}
 $("month-title").textContent=monthNames[st.month.getMonth()]+" "+st.month.getFullYear();
 if(cloud&&!st.familyId){
  $("add-button").hidden=true;
  $("main-content").innerHTML='<div class="panel"><h1>Noch nicht freigeschaltet</h1><p>Dieses Konto muss erst der Familie zugeordnet werden.</p><button class="outlined-button" id="no-member-logout">Abmelden</button>';
  return;
 }
 if(resetCalendar){st.calendarStartMonth=null;st.calendarLastMonth=null;}
 const views={calendar,home,family,notes,help};
 $("main-content").innerHTML=(views[st.page]||calendar)();
 $("add-button").hidden=st.page==="family"||st.page==="help";
 document.querySelectorAll(".nav-item").forEach(b=>{
  b.classList.toggle("selected",b.dataset.page===st.page);
  if(b.dataset.page===st.page)b.setAttribute("aria-current","page");
  else b.removeAttribute("aria-current");
 });
 $("account-info").textContent=cloud?"Familienkonto · Profil: "+(activeProfile()?.display_name||"Nicht gewählt"):"Demo-Modus auf diesem Gerät";
 $("menu-switch-profile").hidden=!cloud;
 $("logout-button").hidden=!cloud;
 if(st.page==="calendar"){
  if(saved){
   const target=[...document.querySelectorAll("#calendar-months .calendar-month")].find(m=>m.dataset.month===saved.key);
   if(target)window.scrollBy(0,target.getBoundingClientRect().top-saved.top);
  }
  syncCalendarScroll();
 }
}
function go(page){st.page=page;render(true);window.scrollTo({top:0,behavior:"instant"})}
function changeMonth(n){st.month=new Date(st.month.getFullYear(),st.month.getMonth()+n,1);go("calendar")}
function openEvent(date=iso(now),id){const e=id?st.events.find(x=>x.id===id):null,f=$("event-form");f.reset();f.elements.id.value=e?.id||"";f.elements.title.value=e?.title||"";f.elements.event_date.value=e?.event_date||date;f.elements.event_time.value=String(e?.event_time||"").slice(0,5);f.elements.all_day.checked=Boolean(e?.all_day);f.elements.event_time.disabled=Boolean(e?.all_day);f.elements.details.value=e?.details||"";f.elements.repeat_frequency.value=e?.repeat_frequency||"none";f.elements.repeat_until.value=e?.repeat_until||"";f.elements.event_end_date.value=e?.event_end_date||"";updateRecurrenceForm();$("event-series-notice").hidden=!(e&&((e.repeat_frequency||"none")!=="none"||(e.event_end_date&&e.event_end_date>e.event_date)));$("event-series-notice").textContent=e&&e.event_end_date&&e.event_end_date>e.event_date?"Du bearbeitest den gesamten Zeitraum. Änderungen gelten für alle Tage.":"Du bearbeitest die gesamte Terminserie. Änderungen gelten für alle Wiederholungen.";$("delete-event").hidden=!e;$("event-dialog-title").textContent=e?"Termin bearbeiten":"Termin hinzufügen";$("event-error").textContent="";$("event-author-label").textContent=e?"Eingetragen von: "+(profileName(e.profile_id)||"Bisher ohne Profil"):"Wird eingetragen von: "+(activeProfile()?.display_name||"Bitte Profil wählen");$("event-dialog").showModal()}
function updateRecurrenceForm(){
 const f=$("event-form"),repeating=f.elements.repeat_frequency.value!=="none";
 $("event-repeat-until-wrap").hidden=!repeating;
 f.elements.repeat_until.disabled=!repeating;
 if(!repeating)f.elements.repeat_until.value="";
 f.elements.repeat_until.min=f.elements.event_date.value||"";
 $("event-date-range-wrap").hidden=repeating;
 f.elements.event_end_date.disabled=repeating;
 if(repeating)f.elements.event_end_date.value="";
 f.elements.event_end_date.min=f.elements.event_date.value||"";
}
function openNote(id){const n=id?st.notes.find(x=>x.id===id):null,f=$("note-form");f.reset();f.elements.id.value=n?.id||"";f.elements.body.value=n?.body||"";$("delete-note").hidden=!n;$("note-dialog-title").textContent=n?"Notiz bearbeiten":"Notiz hinzufügen";$("note-error").textContent="";$("note-author-label").textContent=n?"Eingetragen von: "+(profileName(n.profile_id)||"Bisher ohne Profil"):"Wird eingetragen von: "+(activeProfile()?.display_name||"Bitte Profil wählen");$("note-dialog").showModal()}
async function saveEvent(p){if(cloud){const f=st.client.from("events");if(!p.id&&!activeProfile())throw Error("Bitte zuerst ein Familienprofil auswählen.");const q=p.id?f.update({title:p.title,event_date:p.event_date,event_time:p.event_time,all_day:p.all_day,details:p.details,repeat_frequency:p.repeat_frequency,repeat_until:p.repeat_until,event_end_date:p.event_end_date}).eq("id",p.id).eq("family_id",st.familyId):f.insert({title:p.title,event_date:p.event_date,event_time:p.event_time,all_day:p.all_day,details:p.details,repeat_frequency:p.repeat_frequency,repeat_until:p.repeat_until,event_end_date:p.event_end_date,family_id:st.familyId,created_by:st.user.id,profile_id:st.activeProfileId});const {error}=await q;if(error)throw error;await reload(true)}else{if(p.id){st.events=st.events.map(e=>e.id===p.id?{...e,...p}:e)}else st.events.push({...p,id:uuid()});saveLocal();render()}}
async function saveNote(p){if(cloud){const f=st.client.from("notes");if(!p.id&&!activeProfile())throw Error("Bitte zuerst ein Familienprofil auswählen.");const q=p.id?f.update({body:p.body,done:p.done}).eq("id",p.id).eq("family_id",st.familyId):f.insert({body:p.body,done:p.done,family_id:st.familyId,created_by:st.user.id,profile_id:st.activeProfileId});const {error}=await q;if(error)throw error;await reload(true)}else{if(p.id)st.notes=st.notes.map(n=>n.id===p.id?{...n,...p}:n);else st.notes.push({...p,id:uuid()});saveLocal();render()}}
async function remove(table,id){if(cloud){const {error}=await st.client.from(table).delete().eq("id",id).eq("family_id",st.familyId);if(error)throw error;await reload(true)}else{if(table==="events")st.events=st.events.filter(e=>e.id!==id);else st.notes=st.notes.filter(n=>n.id!==id);saveLocal();render()}}
function busy(v){st.busy=v;document.querySelectorAll(".sheet .primary-button").forEach(b=>b.disabled=v)}
$("event-form").addEventListener("submit",async e=>{e.preventDefault();if(st.busy)return;const f=e.target,p={id:f.elements.id.value||null,title:f.elements.title.value.trim(),event_date:f.elements.event_date.value,event_time:f.elements.all_day.checked?null:f.elements.event_time.value||null,all_day:f.elements.all_day.checked,details:f.elements.details.value.trim(),repeat_frequency:f.elements.repeat_frequency.value,repeat_until:f.elements.repeat_frequency.value==="none"?null:f.elements.repeat_until.value||null,event_end_date:f.elements.repeat_frequency.value==="none"?f.elements.event_end_date.value||null:null};if(!p.title)return;if(p.event_end_date&&p.event_end_date<p.event_date){$("event-error").textContent="Das Enddatum darf nicht vor dem Startdatum liegen.";return;}if(p.repeat_until&&p.repeat_until<p.event_date){$("event-error").textContent="Das Enddatum darf nicht vor dem ersten Termin liegen.";return;}busy(true);try{await saveEvent(p);$("event-dialog").close()}catch(x){$("event-error").textContent=x.message||"Fehler beim Speichern"}finally{busy(false)}});
$("note-form").addEventListener("submit",async e=>{e.preventDefault();if(st.busy)return;const f=e.target,n=st.notes.find(x=>x.id===f.elements.id.value),p={id:f.elements.id.value||null,body:f.elements.body.value.trim(),done:n?.done||false};if(!p.body)return;busy(true);try{await saveNote(p);$("note-dialog").close()}catch(x){$("note-error").textContent=x.message||"Fehler beim Speichern"}finally{busy(false)}});
$("event-allday").addEventListener("change",e=>{$("event-time").disabled=e.target.checked;if(e.target.checked)$("event-time").value=""});
$("event-repeat").addEventListener("change",updateRecurrenceForm);
$("event-date").addEventListener("change",updateRecurrenceForm);
$("add-button").addEventListener("click",()=>st.page==="notes"?openNote():openEvent());
document.querySelectorAll(".nav-item").forEach(x=>x.addEventListener("click",()=>x.dataset.page==="calendar"?goToToday():go(x.dataset.page)));
$("today-button").addEventListener("click",goToToday);
$("month-picker-button").addEventListener("click",()=>{const s=$("jump-month");s.innerHTML=monthNames.map((v,i)=>'<option value="'+i+'">'+v+'</option>').join("");s.value=st.month.getMonth();$("jump-year").value=st.month.getFullYear();$("month-dialog").showModal()});
$("jump-button").addEventListener("click",()=>{const y=Number($("jump-year").value),m=Number($("jump-month").value);if(y>=2000&&y<=2100){st.month=new Date(y,m,1);$("month-dialog").close();go("calendar")}});
for(const id of ["menu-button","more-button"])$(id).addEventListener("click",()=>$("menu-dialog").showModal());
$("menu-today").addEventListener("click",()=>{$("menu-dialog").close();$("today-button").click()});
$("menu-switch-profile").addEventListener("click",()=>{$("menu-dialog").close();showProfileChooser()});
$("menu-help").addEventListener("click",()=>{$("menu-dialog").close();go("help")});
$("logout-button").addEventListener("click",async()=>{$("menu-dialog").close();if(st.client)await st.client.auth.signOut()});
document.querySelectorAll("[data-close-dialog]").forEach(b=>b.addEventListener("click",()=>$(b.dataset.closeDialog).close()));
$("main-content").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;if(b.dataset.eventId)openEvent(undefined,b.dataset.eventId);else if(b.dataset.addDate)openEvent(b.dataset.addDate);else if(b.dataset.monthShift)changeMonth(Number(b.dataset.monthShift));else if(b.dataset.go)(b.dataset.go==="calendar"?goToToday():go(b.dataset.go));else if(b.dataset.noteId)openNote(b.dataset.noteId);else if(b.dataset.switchProfile)showProfileChooser();else if(b.dataset.uploadAvatar)beginAvatarUpload(b.dataset.uploadAvatar);else if(b.dataset.removeAvatar)removeAvatar(b.dataset.removeAvatar);else if(b.dataset.renameProfile)renameProfile(b.dataset.renameProfile);else if(b.id==="no-member-logout")st.client?.auth.signOut()});
$("main-content").addEventListener("change",async e=>{const id=e.target.dataset.noteCheck,n=st.notes.find(x=>x.id===id);if(!n)return;try{await saveNote({...n,done:e.target.checked})}catch(x){status("Notiz konnte nicht geändert werden: "+x.message,"error");render()}});
$("delete-event").addEventListener("click",async()=>{const id=$("event-form").elements.id.value;if(!id)return;const old=st.events.find(x=>x.id===id),series=(old?.repeat_frequency||"none")!=="none",multiDay=old?.event_end_date&&old.event_end_date>old.event_date;if(!confirm(series?"Gesamte Terminserie mit allen Wiederholungen löschen?":multiDay?"Mehrtägigen Termin für den gesamten Zeitraum löschen?":"Termin löschen?"))return;busy(true);try{await remove("events",id);$("event-dialog").close()}catch(e){$("event-error").textContent=e.message}finally{busy(false)}});
$("delete-note").addEventListener("click",async()=>{const id=$("note-form").elements.id.value;if(!id||!confirm("Notiz löschen?"))return;busy(true);try{await remove("notes",id);$("note-dialog").close()}catch(e){$("note-error").textContent=e.message}finally{busy(false)}});
$("login-form").addEventListener("submit",async e=>{e.preventDefault();const b=e.target.querySelector('button[type="submit"]');b.disabled=true;$("login-error").textContent="";try{const {data,error}=await st.client.auth.signInWithPassword({email:$("login-email").value.trim(),password:$("login-password").value});if(error)throw error;st.user=data.user;await reload();if(st.familyId)hideLogin()}catch(x){$("login-error").textContent=x.message||"Login fehlgeschlagen"}finally{b.disabled=false}});
$("avatar-file-input").addEventListener("change",e=>{
 const file=e.target.files?.[0],profileId=st.avatarTargetId;
 if(file&&profileId)uploadAvatar(profileId,file);
 else st.avatarTargetId=null;
});
$("main-content").addEventListener("error",e=>{
 if(e.target?.classList?.contains("avatar-photo"))e.target.hidden=true;
},true);
$("profile-options").addEventListener("error",e=>{
 if(e.target?.classList?.contains("avatar-photo"))e.target.hidden=true;
},true);
$("profile-options").addEventListener("click",e=>{const b=e.target.closest("[data-profile-choice]");if(b)chooseProfile(b.dataset.profileChoice)});
$("profile-dialog").addEventListener("cancel",e=>{if(!activeProfile())e.preventDefault()});
for(const d of document.querySelectorAll("dialog"))d.addEventListener("click",e=>{if(e.target===d&&d.id!=="login-dialog"&&d.id!=="profile-dialog")d.close()});
let calendarScrollScheduled=false;
window.addEventListener("scroll",()=>{
 if(st.page!=="calendar"||calendarScrollScheduled)return;
 calendarScrollScheduled=true;
 requestAnimationFrame(()=>{calendarScrollScheduled=false;syncCalendarScroll();});
},{passive:true});
if("scrollRestoration" in history)history.scrollRestoration="manual";
cloud?initCloud():demo();
if("serviceWorker" in navigator&&location.protocol==="https:")navigator.serviceWorker.register("./sw.js").catch(()=>{});
})();