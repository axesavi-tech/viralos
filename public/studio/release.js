/* Kathavi Releases 1-2 in the studio.
   R1 "Product-True": product check on every AI image (side by side, lock product, approval gate), Teach Kathavi (brand memory),
   design-partner code, product events.  R2 "Bharat Voice": nine Indian languages, festive & wedding calendar, WhatsApp
   (Status, click-to-chat, catalogue), Shopify App Store link and billing. Extends the studio via window.VIRALOS. */
(()=>{'use strict';
const V=window.VIRALOS,X=window.VX;if(!V||!X)return;
const{h,q,qa,chip,head,Store}=V;
const spin=t=>`<span class="vx-busy"></span> ${h(t)}`;
const say=m=>V.notify(m);
const err=e=>(e&&e.message)||'Something went wrong. Try again.';
let ME=null;window.addEventListener('vx:me',e=>{ME=e.detail});
const isManager=()=>ME&&['owner','admin'].includes(ME.role);

/* ---------- product events (batched; names are checked again on the server) ---------- */
const EVQ=[];let evT=0;
const ev=(name,props)=>{EVQ.push({name,props:props||{}});clearTimeout(evT);evT=setTimeout(()=>{const events=EVQ.splice(0,25);X.api('/api/events',{json:{events}}).catch(()=>{})},1500)};
window.kvEvent=ev;
ev('studio_opened',{lang:navigator.language||''});

/* ---------- a small dialog ---------- */
function dlg(title,body,{wide}={}){let d=q('#kvDlg');if(!d){d=document.createElement('dialog');d.id='kvDlg';d.className='kv-dlg';document.body.append(d);
  d.addEventListener('click',e=>{if(e.target===d||e.target.closest('[data-kv-close]')){d.close();return}
    /* the studio dispatches actions only inside its own views, drawer and modal: this dialog dispatches its own */
    const a=e.target.closest('[data-act]');if(a&&d.contains(a)&&a.tagName!=='SELECT'&&!(a.tagName==='INPUT'&&a.type!=='button')){const fn=V.ACT[a.dataset.act];if(fn){e.preventDefault();e.stopPropagation();fn(a,e)}}})}
  d.classList.toggle('wide',!!wide);d.innerHTML=`<div class="kv-dlg-in"><div class="vx-row" style="justify-content:space-between;align-items:flex-start"><h2 style="margin:0">${h(title)}</h2><button class="vx-btn sm" data-kv-close type="button" aria-label="Close">Close</button></div>${body}</div>`;
  if(!d.open)d.showModal();return d}

/* ================= R1 · Product-True ================= */
const aiAssets=it=>(V.Session.assets.get(it.id)||[]).filter(a=>a.ai&&a.serverUrl);
const VERD={pass:['ok','Product check passed'],review:['warn','Compare before approving'],reject:['bad','Product changed']};
const badge=(a,i,itId)=>{const f=a.fidelity;if(!f)return`<button class="vx-chip" data-act="kvfid" data-id="${itId}" data-i="${i}" type="button">Check product</button>`;
  const[k,l]=VERD[f.verdict]||['','Checked'];return`<button class="vx-chip ${k}" data-act="kvfid" data-id="${itId}" data-i="${i}" type="button" title="${h(l)}">${h(l)} · ${f.score}/100</button>`};
function fidPanel(it){const A=aiAssets(it);if(!A.length)return'';
  return`<div class="kv-box"><h3 style="margin:0 0 6px">Product check</h3><p class="vx-small vx-muted" style="margin:0 0 8px">Every AI image made from your product photo is compared with it: colours, weave and pattern, shape and details.</p><div class="vx-row">${A.map((a,i)=>badge(a,i,it.id)).join('')}</div></div>`}
const sw=c=>`<span class="kv-sw" style="background:${h(c)}" title="${h(c)}"></span>`;
function fidDialog(it,i){const a=aiAssets(it)[i];if(!a)return;const f=a.fidelity;
  const body=`<div class="kv-sbs"><figure><img src="${h(a.original||'')}" alt="Your product photo"><figcaption>Your photo</figcaption></figure><figure><img src="${h(a.url)}" alt="AI image"><figcaption>AI image</figcaption></figure></div>
  ${f?`<p>${chip(VERD[f.verdict][1]+' · '+f.score+'/100',VERD[f.verdict][0])} <span class="vx-small vx-muted">Colour ${f.components.colour} · Texture ${f.components.texture} · Pattern ${f.components.orientation}${f.judged?' · checked by eye and by measurement':' · measured'}</span></p>
   ${f.reasons.length?`<ul class="vx-checks">${f.reasons.map(r=>`<li class="${f.verdict==='pass'?'':'f'}">${h(r)}</li>`).join('')}</ul>`:''}
   <p class="vx-small">Your colours ${f.palettes.original.map(sw).join('')} &nbsp; AI image ${f.palettes.generated.map(sw).join('')}</p>`:`<p class="vx-small">Not checked yet.</p>`}
  <div class="vx-row" style="margin-top:10px">${!f?`<button class="vx-btn sm" data-act="kvfidrun" data-id="${it.id}" data-i="${i}" type="button">Check now (free)</button>`:''}
   ${f&&f.verdict!=='pass'?`<button class="vx-btn pri sm" data-act="kvlock" data-id="${it.id}" data-i="${i}" type="button">Lock product · ${(ME?.rates?.fidelity_lock)??8} credits</button>`:''}</div>
  <p class="vx-small vx-muted">Lock product cuts your real product out of your photo and places it into this scene, so buyers see exactly what they will receive.</p><span class="vx-status" id="kvFidSt"></span>`;
  dlg('Product check',body,{wide:1})}
V.ACT.kvfid=el=>fidDialog(Store.get(el.dataset.id),+el.dataset.i);
V.ACT.kvfidrun=async el=>{const it=Store.get(el.dataset.id),a=aiAssets(it)[+el.dataset.i],st=q('#kvFidSt');el.disabled=true;st.innerHTML=spin('Comparing with your photo…');
  try{const r=await X.api('/api/fidelity',{json:{original:a.original,generated:a.serverUrl}});a.fidelity=r.report;fidDialog(it,+el.dataset.i);repaintDrawer(it)}catch(e){st.textContent=err(e)}finally{el.disabled=false}};
V.ACT.kvlock=async el=>{const it=Store.get(el.dataset.id),i=+el.dataset.i,a=aiAssets(it)[i],st=q('#kvFidSt');el.disabled=true;st.innerHTML=spin('Cutting out your product and placing it in the scene…');
  try{const r=await X.api('/api/fidelity/lock',{json:{original:a.original,generated:a.serverUrl,box:a.fidelity?.box||null}});
    const file=await X.fileFromUrl(r.url,a.name.replace(/\.png$/,'')+'-locked.png');
    const n={kind:'image',blob:file,url:URL.createObjectURL(file),name:file.name,serverUrl:r.url,ai:true,locked:true,fidelity:r.report,original:a.original};
    const arr=V.Session.assets.get(it.id)||[];arr.splice(arr.indexOf(a)+1,0,n);V.Session.assets.set(it.id,arr);try{handleFiles([file])}catch(e){}
    X.refresh();ev('fidelity_locked',{after:r.report.verdict});fidDialog(it,aiAssets(it).indexOf(n));repaintDrawer(it);say('Product locked: your real product is now in the scene.')}catch(e){st.textContent=err(e)}finally{el.disabled=false}};

/* Approval: every approve button in the studio goes through the product check. */
async function gate(list,override){for(const it of list){const A=aiAssets(it).filter(a=>!a.superseded);
  const memo={kind:'approve',facet:'template',value:String(it.template||'')};
  if(A.length){try{await X.api('/api/fidelity/approve',{json:{assets:A.map(a=>a.serverUrl),itemId:it.id,edited:!!it.edited,override}})}
    catch(e){if(e.code==='fidelity_blocked'){blocked(it,e.message);return false}throw e}}
  else ev('asset_approved',{edited:!!it.edited,product:false});
  const b=V.brand();if(b&&memo.value)X.api('/api/memory',{json:{brand:b.id,...memo}}).catch(()=>{})}
  return true}
function blocked(it,msg){dlg('This image failed the product check',`<p>${h(msg)}</p><div class="vx-row"><button class="vx-btn pri sm" data-act="kvfid" data-id="${it.id}" data-i="0" type="button">Compare and lock product</button></div>
  ${isManager()?`<form data-form="kvoverride" class="kv-box" style="margin-top:12px"><input type="hidden" name="id" value="${h(it.id)}"><label class="vx-small" for="kvOvr">Owner override: say why the product is right (recorded)</label><div class="vx-row"><input id="kvOvr" name="why" type="text" minlength="8" required placeholder="e.g. Only the lighting differs; checked against the saree" style="flex:1"><button class="vx-btn sm" type="submit">Approve anyway</button></div></form>`:''}`)}
V.FORM.kvoverride=async f=>{const fd=new FormData(f),it=Store.get(fd.get('id'));try{if(await gate([it],String(fd.get('why')))){it.status='Approved';Store.put(it);q('#kvDlg')?.close();say('Approved with your reason on record.');V.rerender()}}catch(e){say(err(e))}};
const wrap=(name,pick)=>{const orig=V.ACT[name];if(!orig||orig.__kv)return;const w=async el=>{try{const list=pick(el).filter(Boolean);if(!list.length||await gate(list))orig(el)}catch(e){say(err(e))}};w.__kv=1;V.ACT[name]=w};
const fromIds=ids=>[...ids].map(id=>Store.get(id));
function wrapApprovals(){
  wrap('approve1',el=>[Store.get(el.dataset.id)]);wrap('kwok',el=>[Store.get(el.dataset.id)]);
  wrap('approvesel',()=>fromIds(V.cur.sel||[]));
  wrap('approveqc',()=>V.items().filter(i=>i.status==='Quality checked'));
  wrap('kwokall',()=>{const b=V.brand();return V.camps(b).flatMap(c=>V.items(c)).filter(i=>['Generated','Quality checked'].includes(i.status)&&i.qa&&i.qa.allOk)})}
wrapApprovals();setTimeout(wrapApprovals,0);
/* edits after generation count against "approved without edits" (the Release 1 quality bar) */
const COPY=new Set(['headline','hook','brief','visual','caption','cta','hashtags']);
document.addEventListener('change',e=>{const k=e.target?.dataset?.it;if(!k||!COPY.has(k))return;const id=q('#vxDrawer [data-act=regen1]')?.dataset.id;const it=id&&Store.get(id);if(it&&!it.edited&&it.status!=='Draft'){it.edited=true;Store.put(it);ev('asset_edited',{field:k})}},true);

/* ---------- Teach Kathavi (brand memory) ---------- */
const FACETS=[['copy','Wording'],['tone','Tone'],['colour','Colours'],['imagery','Imagery'],['layout','Layout'],['claim','Claims'],['language','Language'],['music','Music']];
function teachBox(){return`<details class="kv-box"><summary><b>Teach Kathavi</b> <span class="vx-small vx-muted">rules every future post follows</span></summary>
  <form data-form="kvteach" class="vx-row" style="margin-top:8px"><select name="kind" aria-label="Rule" style="width:auto"><option value="prefer">Always</option><option value="avoid">Never</option></select>
  <select name="facet" aria-label="About" style="width:auto">${FACETS.map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select>
  <input name="value" type="text" required maxlength="300" placeholder="e.g. say 'handwoven', not 'handmade'" style="flex:1;min-width:180px"><button class="vx-btn sm" type="submit">Save rule</button></form>
  <p class="vx-small"><button class="vx-btn sm" data-act="kvmemory" type="button">What Kathavi has learned</button></p></details>`}
V.FORM.kvteach=async f=>{const b=V.brand();if(!b)return say('Pick a brand first.');const fd=new FormData(f);
  try{await X.api('/api/memory',{json:{brand:b.id,kind:fd.get('kind'),facet:fd.get('facet'),value:String(fd.get('value')).trim()}});f.reset();say('Saved. Kathavi will follow this from the next post.')}catch(e){say(err(e))}};
V.ACT.kvmemory=async()=>{const b=V.brand();if(!b)return;const d=dlg('What Kathavi has learned',`<p class="vx-status">${spin('Loading…')}</p>`);
  try{const r=await X.api('/api/memory?brand='+encodeURIComponent(b.id));const row=l=>`<li>${h(l.value)} <span class="vx-small vx-muted">${h(l.facet)}${l.explicit?' · your rule':` · seen ${l.count}×`}</span></li>`;
    d.querySelector('.kv-dlg-in').insertAdjacentHTML('beforeend','');d.querySelector('.vx-status').outerHTML=r.profile.prefer.length||r.profile.avoid.length?`<div class="vx-two"><div><h3>Keep doing</h3><ul>${r.profile.prefer.map(row).join('')||'<li class="vx-muted">Nothing yet</li>'}</ul></div><div><h3>Never do</h3><ul>${r.profile.avoid.map(row).join('')||'<li class="vx-muted">Nothing yet</li>'}</ul></div></div><p class="vx-small vx-muted">Learned from ${r.profile.signals} approvals, edits, rejections and rules. One approval is not a pattern; your own rules apply at once.</p>`:`<p>Nothing learned yet. Approve, edit or add a rule and Kathavi starts learning your brand.</p>`}
  catch(e){d.querySelector('.vx-status').textContent=err(e)}};

/* ================= R2 · Bharat Voice ================= */
const LANGS=[['hi-Latn','Hinglish','Hinglish'],['hi','Hindi','हिन्दी'],['mr','Marathi','मराठी'],['ta','Tamil','தமிழ்'],['te','Telugu','తెలుగు'],['bn','Bengali','বাংলা'],['or','Odia','ଓଡ଼ିଆ'],['kn','Kannada','ಕನ್ನಡ'],['gu','Gujarati','ગુજરાતી']];
const LN=Object.fromEntries(LANGS.map(([c,n,nat])=>[c,{n,nat}]));
function langDialog(it){const pref=(()=>{try{return JSON.parse(localStorage.getItem('kv_langs')||'[]')}catch(e){return[]}})();
  dlg('Your post in Indian languages',`<p class="vx-small">Transcreated, not translated: idiom and festival greetings your customers use, your brand and product names kept exactly as you write them. ${(ME?.rates?.transcreate)??3} credits a language; a language that cannot be made right is not charged.</p>
  <form data-form="kvlang"><input type="hidden" name="id" value="${h(it.id)}"><div class="kv-langs">${LANGS.map(([c,n,nat])=>`<label class="kv-lang"><input type="checkbox" name="to" value="${c}" ${pref.includes(c)?'checked':''}> <b>${h(nat)}</b> <span class="vx-small vx-muted">${h(n)}</span></label>`).join('')}</div>
  <div class="vx-row" style="margin-top:8px"><input name="keep" type="text" placeholder="Other names to keep exactly (comma separated): product names, collections" style="flex:1"><input name="occasion" type="text" placeholder="Occasion (optional), e.g. Diwali" style="width:220px"></div>
  <div class="vx-row" style="margin-top:10px"><button class="vx-btn pri" type="submit">Write in these languages</button></div></form><div id="kvLangOut"></div>`,{wide:1})}
V.FORM.kvlang=async f=>{const fd=new FormData(f),it=Store.get(fd.get('id')),to=fd.getAll('to'),out=q('#kvLangOut'),b=V.brand();if(!to.length)return say('Choose at least one language.');
  try{localStorage.setItem('kv_langs',JSON.stringify(to))}catch(e){}try{window.kvWarmIndicFonts&&window.kvWarmIndicFonts(to)}catch(e){}
  const btn=f.querySelector('[type=submit]');btn.disabled=true;out.innerHTML=`<p class="vx-status">${spin(`Writing in ${to.length} language${to.length>1?'s':''}…`)}</p>`;
  try{const r=await X.api('/api/lang/transcreate',{json:{to,from:'en',brand:b?.name||'',brandId:b?.id,keep:String(fd.get('keep')||'').split(',').map(s=>s.trim()).filter(Boolean),occasion:String(fd.get('occasion')||''),
      source:{headline:it.headline,caption:it.caption,cta:it.cta,hashtags:(it.hashtags||[]).map(t=>'#'+String(t).replace(/^#/,''))}}});X.refresh();
    V.Session.kvLang=V.Session.kvLang||{};V.Session.kvLang[it.id]=r.results;
    out.innerHTML=(r.note?`<p class="vx-small">${h(r.note)}</p>`:'')+r.results.map(x=>`<div class="kv-box" lang="${h(x.language)}"><div class="vx-row" style="justify-content:space-between"><b>${h(x.native)} <span class="vx-small vx-muted">${h(x.name)}</span></b>${x.ok?chip('Ready','ok'):chip('Needs a look','warn')}</div>
      ${x.copy?`<p style="margin:6px 0"><b>${h(x.copy.headline||'')}</b></p><p class="kv-pre">${h(x.copy.caption||'')}</p><p class="vx-small">${h(x.copy.cta||'')} ${h((x.copy.hashtags||[]).join(' '))}</p>`:''}
      ${x.problems.length?`<ul class="vx-checks">${x.problems.map(p=>`<li class="f">${h(p.field)}: ${h(p.issue)}</li>`).join('')}</ul>`:''}
      ${x.copy?`<div class="vx-row"><button class="vx-btn sm pri" data-act="kvlangpost" data-id="${h(it.id)}" data-l="${h(x.language)}" type="button">Add as ${/^[AEIOU]/.test(x.name)?'an':'a'} ${h(x.name)} post</button><button class="vx-btn sm" data-act="kvlangcopy" data-id="${h(it.id)}" data-l="${h(x.language)}" type="button">Copy caption</button></div>`:''}</div>`).join('')}
  catch(e){out.innerHTML=`<p class="vx-status">${h(err(e))}</p>`}finally{btn.disabled=false}};
const langRes=(id,l)=>(V.Session.kvLang?.[id]||[]).find(x=>x.language===l);
V.ACT.kvlangcopy=el=>{const x=langRes(el.dataset.id,el.dataset.l);if(x?.copy)V.copyText([x.copy.caption,(x.copy.hashtags||[]).join(' ')].filter(Boolean).join('\n\n'))};
V.ACT.kvlangpost=el=>{const it=Store.get(el.dataset.id),x=langRes(it.id,el.dataset.l);if(!x?.copy)return;
  const n={...it,id:it.id+'_'+el.dataset.l.replace(/[^a-z]/gi,''),language:el.dataset.l,headline:x.copy.headline||it.headline,caption:x.copy.caption||it.caption,cta:x.copy.cta||it.cta,hashtags:(x.copy.hashtags||[]).map(t=>t.replace(/^#/,'')),status:'Generated',edited:false,qa:null,created:Date.now(),title:(it.title||it.headline||'')+' · '+LN[el.dataset.l].n};
  Store.put(n);ev('copy_generated',{language:el.dataset.l,added:true});el.disabled=true;el.textContent='Added';say(`${LN[el.dataset.l].n} post added beside the original. Render it like any other post.`);V.rerender()};

/* voiceover language beside the voice picker in the video view */
const prevVideo=V.AFTER.video;V.AFTER.video=(el,o)=>{if(prevVideo)prevVideo(el,o);const vo=q('#vxVo');if(!vo||q('#kvVoLang'))return;
  const it=Store.get(V.cur.vid);vo.insertAdjacentHTML('beforebegin',`<select id="kvVoLang" aria-label="Voice language" style="width:auto"><option value="en">English</option>${LANGS.map(([c,n,nat])=>`<option value="${c}" ${it?.language===c?'selected':''}>${h(nat)} · ${h(n)}</option>`).join('')}</select>`)};

/* ---------- festive & wedding calendar ---------- */
const CATS=[['saree','Sarees & handloom'],['ethnicwear','Ethnic wear'],['jewellery','Jewellery'],['home','Home & decor'],['craft','Craft & gifts'],['beauty','Beauty'],['food','Food'],['general','Other products']];
const STATES=[['OD','Odisha'],['WB','West Bengal'],['MH','Maharashtra'],['GJ','Gujarat'],['TN','Tamil Nadu'],['KA','Karnataka'],['AP','Andhra Pradesh'],['TG','Telangana'],['KL','Kerala'],['DL','Delhi'],['UP','Uttar Pradesh'],['RJ','Rajasthan'],['PB','Punjab'],['HR','Haryana'],['BR','Bihar'],['MP','Madhya Pradesh'],['JH','Jharkhand'],['AS','Assam'],['GA','Goa']];
const STAGE={tease:'Tease',launch:'Launch','push':'Styling push','last-order':'Last order date','day-of':'Greeting','thank-you':'Thank you','season-open':'Season opens','season-mid':'Mid-season'};
const FMT={reel:'reel',post:'post',carousel:'carousel',story:'story','whatsapp-status':'story'};
V.ICON.festive='M12 2l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 14.4 7.2 17l.9-5.4L4.2 7.7l5.4-.8z';
if(!V.NAV.some(n=>n[0]==='festive')){const at=V.NAV.findIndex(n=>n[0]==='account');V.NAV.splice(at<0?V.NAV.length:at,0,['festive','Festive calendar']);try{V.buildNav()}catch(e){}}
if(!q('#view-festive')){const s=document.createElement('section');s.className='vx-view';s.id='view-festive';s.hidden=true;q('.vx-main')?.append(s)}
V.VIEWS.festive=()=>{const b=V.brand(),saved=b?.kvFestive||{},today=new Date().toISOString().slice(0,10),to=new Date(Date.now()+150*864e5).toISOString().slice(0,10);
  return head('Festive calendar','Every festival, sale and wedding season that matters to your products and your customers\' states, with lead-in posts and a last-order date.')+`<div class="vx-wrap">
  <form data-form="kvfest" class="vx-card"><div class="vx-two"><div><h3 style="margin-top:0">What you sell</h3><div class="kv-checks">${CATS.map(([k,l])=>`<label><input type="checkbox" name="cat" value="${k}" ${(saved.categories||['saree']).includes(k)?'checked':''}> ${l}</label>`).join('')}</div></div>
   <div><h3 style="margin-top:0">Where your customers are</h3><div class="kv-checks">${STATES.map(([k,l])=>`<label><input type="checkbox" name="reg" value="${k}" ${(saved.regions||[]).includes(k)?'checked':''}> ${l}</label>`).join('')}</div></div></div>
   <div class="vx-row" style="margin-top:10px"><label class="vx-small">From <input type="date" name="from" value="${h(saved.from&&saved.from>today?saved.from:today)}" style="width:auto"></label><label class="vx-small">To <input type="date" name="to" value="${h(saved.to&&saved.to>today?saved.to:to)}" style="width:auto"></label>
   <label class="vx-small">Delivery takes <input type="number" name="ship" min="1" max="20" value="${saved.ship||5}" style="width:64px"> days</label><label class="vx-small">At most <input type="number" name="per" min="1" max="3" value="${saved.per||2}" style="width:56px"> posts a day</label>
   <label class="vx-small"><input type="checkbox" name="wed" ${saved.weddings===false?'':'checked'}> Wedding seasons</label><button class="vx-btn pri" type="submit">Plan my festive calendar (free)</button></div></form>
  <div id="kvFestOut">${V.Session.kvFest?festList(V.Session.kvFest):''}</div></div>`};
function festList(p){if(!p.entries.length)return`<div class="vx-card"><p>No moments for these products and states in this window. Try a wider date range or more states.</p></div>`;
  const by=new Map();p.entries.forEach(e=>{const k=e.date.slice(0,7);by.set(k,[...(by.get(k)||[]),e])});
  return`<div class="vx-card"><div class="vx-row" style="justify-content:space-between"><h2 style="margin:0">${p.entries.length} posts across ${p.moments.length} moments</h2>${V.camp()?`<button class="vx-btn pri sm" data-act="kvfestadd" type="button">Add all to “${h(V.camp().name)}”</button>`:'<span class="vx-small vx-muted">Create a campaign to add these posts to it.</span>'}</div>
   <p class="vx-small vx-muted">Dates marked ≈ follow the panchang and can move a day by region: confirm locally. Eid dates depend on the moon.${p.dropped?` ${p.dropped} lower-priority posts were left out to keep to your daily limit.`:''}</p>
   ${[...by].map(([m,list])=>`<h3>${new Date(m+'-01T00:00:00').toLocaleDateString('en-IN',{month:'long',year:'numeric'})}</h3><ul class="vx-list">${list.map(e=>`<li><span class="when">${V.fmtD(e.date)}${e.approx?' ≈':''}</span><span style="flex:1"><b>${h(e.moment)}</b> · ${h(STAGE[e.stage]||e.stage)}<br><span class="vx-small vx-muted">${h(e.brief)}</span><br><span class="vx-small">${e.languages.map(l=>LN[l]?.nat||'English').join(' · ')}</span></span>${chip(e.format.replace('-',' '))}</li>`).join('')}</ul>`).join('')}</div>`}
V.FORM.kvfest=async f=>{const fd=new FormData(f),b=V.brand(),o={categories:fd.getAll('cat'),regions:fd.getAll('reg'),from:fd.get('from'),to:fd.get('to'),ship:+fd.get('ship'),per:+fd.get('per'),weddings:!!fd.get('wed')};
  if(!o.categories.length)return say('Choose what you sell.');if(b){b.kvFestive=o;Store.put(b)}
  const out=q('#kvFestOut');out.innerHTML=`<p class="vx-status">${spin('Planning…')}</p>`;
  try{const qs=new URLSearchParams({categories:o.categories.join(','),regions:o.regions.join(','),from:o.from,to:o.to,shipDays:o.ship,perDay:o.per,weddings:o.weddings?'1':'0'});
    V.Session.kvFest=await X.api('/api/festive?'+qs);out.innerHTML=festList(V.Session.kvFest);try{window.kvWarmIndicFonts&&window.kvWarmIndicFonts([...new Set(V.Session.kvFest.entries.flatMap(e=>e.languages))])}catch(e){}}
  catch(e){out.innerHTML=`<p class="vx-status">${h(err(e))}</p>`}};
V.ACT.kvfestadd=()=>{const c=V.camp(),p=V.Session.kvFest;if(!c||!p)return;const have=new Set(V.items(c).map(i=>i.festKey));let n=Math.max(0,...V.items(c).map(i=>i.n||0)),added=0;
  for(const e of p.entries){const key=e.momentId+':'+e.stage;if(have.has(key))continue;n++;
    const it=V.mkItem(c,{n,format:FMT[e.format]||'post',date:e.date,platform:e.format==='whatsapp-status'?'WhatsApp':'Instagram',duration:e.format==='reel'?15:0},{title:e.moment+' · '+(STAGE[e.stage]||e.stage),headline:e.moment,brief:e.brief,objective:e.stage==='last-order'?'Conversion':'Engagement',pillar:'Festive',hashtags:[]});
    it.festKey=key;it.languages=e.languages;it.approxDate=e.approx;Store.put(it);added++}
  say(added?`${added} festive posts added to ${c.name}. Generate their copy from the campaign view.`:'These posts are already in the campaign.');V.rerender()};

/* ---------- WhatsApp ---------- */
async function waState(){try{return(await X.api('/api/whatsapp')).whatsapp}catch(e){return null}}
const products=()=>{const b=V.brand();return(b?.products_list||[]).map(p=>({sku:p.sku||p.ref,ref:p.ref,name:p.name,price:p.price,status:p.status,facts:p.facts,image:p.image,url:p.url||p.link||'',collection:p.collection}))};
function waCard(w){return`<div class="vx-card" id="kvWa"><h2>WhatsApp Business</h2>
  <form data-form="kvwa" class="vx-row"><input name="number" type="tel" required placeholder="+91 98765 43210" value="${h(w?.number?'+'+w.number:'')}" aria-label="WhatsApp number" style="width:200px"><input name="catalogId" type="text" inputmode="numeric" placeholder="Commerce catalogue ID (optional)" value="${h(w?.catalogId||'')}" aria-label="Catalogue ID" style="flex:1;min-width:180px"><button class="vx-btn sm" type="submit">Save</button></form>
  <p class="vx-small vx-muted">Your number powers “Order on WhatsApp” links. The catalogue ID (Commerce Manager → your catalogue → Settings) lets Kathavi keep the products in your WhatsApp catalogue up to date.</p>
  <div class="vx-row"><button class="vx-btn sm" data-act="kvwacsv" type="button">Download catalogue file</button>${w?.catalogId?`<button class="vx-btn sm pri" data-act="kvwasync" type="button">Sync products to WhatsApp</button>`:''}</div><span class="vx-status" id="kvWaSt"></span></div>`}
V.FORM.kvwa=async f=>{const fd=new FormData(f),st=q('#kvWaSt');try{await X.api('/api/whatsapp',{json:{action:'connect',number:fd.get('number'),catalogId:fd.get('catalogId')}});st.textContent='Saved.'}catch(e){st.textContent=err(e)}};
V.ACT.kvwacsv=async el=>{const st=q('#kvWaSt');el.disabled=true;try{const r=await X.api('/api/whatsapp',{json:{action:'csv',products:products(),brand:V.brand()?.name}});
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([r.csv],{type:'text/csv'}));a.download='whatsapp-catalogue.csv';a.click();st.textContent=`${r.items} products in the file.${r.problems.length?' Left out: '+r.problems.slice(0,3).join(' '):''} Upload it in Commerce Manager → Data sources.`}catch(e){st.textContent=err(e)}finally{el.disabled=false}};
V.ACT.kvwasync=async el=>{const st=q('#kvWaSt');el.disabled=true;st.innerHTML=spin('Sending your products…');try{const r=await X.api('/api/whatsapp',{json:{action:'sync',products:products(),brand:V.brand()?.name}});
  st.textContent=`${r.sent} products sent to your WhatsApp catalogue.${r.errors.length?` ${r.errors.length} need fixing in Commerce Manager.`:''}${r.skipped.length?` ${r.skipped.length} skipped (missing price, image or link).`:''}`}catch(e){st.textContent=err(e)}finally{el.disabled=false}};
V.ACT.kvwalink=async el=>{const it=Store.get(el.dataset.id);try{const r=await X.api('/api/whatsapp',{json:{action:'link',text:`Hi! I'd like to know more about: ${it.headline||it.title||''}`}});V.copyText(r.url);say('“Order on WhatsApp” link copied. Paste it in your bio or caption.')}catch(e){say(err(e))}};
/* Status: a 9:16 still of the post's template at 1080×1920, ready to share to WhatsApp Status */
V.ACT.kvwastatus=async el=>{const it=Store.get(el.dataset.id);try{const tpl=typeof tplById==='function'&&it.template?tplById(it.template):null;const vert=tpl&&tpl.size&&tpl.size[1]/tpl.size[0]>1.7?tpl:V.tplList('reel').find(t=>t.curated!==false)||V.tplList('reel')[0];
  const blob=await V.renderStill(vert,V.copyFor?V.copyFor(it):{headline:it.headline,sub:it.hook,cta:it.cta});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`status-${it.id}.png`;a.click();ev('whatsapp_exported',{kind:'status'});
  say('Status image saved (9:16). Share it from your phone to WhatsApp Status; videos can run up to 90 seconds.')}catch(e){say(err(e))}};

/* ---------- inject into the item drawer ---------- */
function repaintDrawer(it){const d=q('#vxDrawer');const box=d&&d.querySelector('#kvItemBox');if(box&&it)box.outerHTML=itemBox(it)}
const itemBox=it=>`<div id="kvItemBox">${fidPanel(it)}<div class="vx-row" style="margin:8px 0"><button class="vx-btn sm" data-act="kvlangopen" data-id="${h(it.id)}" type="button">Indian languages${it.language?` · ${h(LN[it.language]?.n||'')}`:''}</button>
  <button class="vx-btn sm" data-act="kvwastatus" data-id="${h(it.id)}" type="button">WhatsApp Status</button><button class="vx-btn sm" data-act="kvwalink" data-id="${h(it.id)}" type="button">Order-on-WhatsApp link</button></div>${teachBox()}</div>`;
V.ACT.kvlangopen=el=>langDialog(Store.get(el.dataset.id));
const drawer=q('#vxDrawer');if(drawer)new MutationObserver(()=>{if(q('#kvItemBox'))return;const id=drawer.querySelector('[data-act=regen1]')?.dataset.id,st=drawer.querySelector('#itSt');const it=id&&Store.get(id);if(it&&st)st.insertAdjacentHTML('afterend',itemBox(it))}).observe(drawer,{childList:true});

/* ---------- Settings: partner code, WhatsApp, Shopify billing ---------- */
const prevAcc=V.AFTER.account;V.AFTER.account=(el,o)=>{if(prevAcc)prevAcc(el,o);if(!ME||q('#kvAcc'))return;const wrap=el.querySelector('.vx-wrap');if(!wrap)return;
  wrap.insertAdjacentHTML('beforeend',`<div id="kvAcc" class="vx-two"><div id="kvWaSlot"></div><div><div class="vx-card"><h2>Design partner</h2><div id="kvPartner"><p class="vx-small">${spin('Checking…')}</p></div></div>
   <div class="vx-card"><h2>Pay through Shopify</h2><p class="vx-small">If you installed Kathavi from the Shopify App Store, you can pay on your Shopify bill. Starter $29 · Growth $79 · Scale $199 · Agency $499 a month, 14-day trial.</p>
   <div class="vx-row">${['starter','growth','scale','agency'].map(p=>`<button class="vx-btn sm" data-act="kvshopbill" data-p="${p}" type="button">${p[0].toUpperCase()+p.slice(1)}</button>`).join('')}</div><span class="vx-status" id="kvShopSt"></span></div></div></div>`);
  waState().then(w=>{const s=q('#kvWaSlot');if(s)s.innerHTML=waCard(w)});
  X.api('/api/partner').then(r=>{const s=q('#kvPartner');if(!s)return;s.innerHTML=r.partner?`<p>${chip(r.partner.discountPct+'% off','ok')} until ${new Date(r.partner.until).toLocaleDateString('en-IN',{dateStyle:'medium'})}. Thank you for building Kathavi with us.</p>`
    :isManager()?`<form data-form="kvpartner" class="vx-row"><input name="code" type="text" required placeholder="Invite code" style="flex:1;text-transform:uppercase"><button class="vx-btn sm" type="submit">Redeem</button></form><p class="vx-small vx-muted">Design partners get a price lock for 12 months.</p>`:'<p class="vx-small vx-muted">An owner can redeem an invite code here.</p>'}).catch(()=>{})};
V.FORM.kvpartner=async f=>{try{const r=await X.api('/api/partner',{json:{code:new FormData(f).get('code')}});say(`Welcome, design partner: ${r.partner.discount_pct}% off until ${new Date(r.partner.until).toLocaleDateString('en-IN')}.`);q('#kvAcc')?.remove();V.AFTER.account(q('#view-account'))}catch(e){say(err(e))}};
V.ACT.kvshopbill=async el=>{const st=q('#kvShopSt');el.disabled=true;try{const r=await X.api('/api/shopify/billing',{json:{plan:el.dataset.p}});location.href=r.confirmationUrl}catch(e){st.textContent=err(e)}finally{el.disabled=false}};

/* ---------- Shopify App Store: link the store after install ---------- */
const m=location.hash.match(/shopify-link=([^&]+)/);
if(m){const link=decodeURIComponent(m[1]);history.replaceState(null,'',location.pathname+location.search+'#account');
  X.me().then(()=>X.api('/api/shopify/link',{json:{link}})).then(r=>{say(`${r.label} is connected. Your products are ready in the catalogue.`);ev('store_connected',{provider:'shopify',via:'app'})}).catch(e=>say(err(e)))}
})();
