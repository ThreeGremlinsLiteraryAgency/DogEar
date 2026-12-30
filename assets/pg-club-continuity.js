/* Paper Gremlin club continuity controls */
(()=>{ "use strict";
 const page=location.pathname.split('/').pop();
 if(!['club.html','club-settings.html','clubs.html'].includes(page)||document.getElementById('pg-continuity'))return;
 if(typeof supabaseClient==='undefined'||window.__pgContinuityStarted)return;
 window.__pgContinuityStarted=true;
 const client=supabaseClient, cid=Number(new URLSearchParams(location.search).get('id'));
 const make=(tag,txt,cls)=>{const el=document.createElement(tag);if(txt!==undefined)el.textContent=txt;if(cls)el.className=cls;return el};
 const panel=make('section',undefined,'pgc-panel');panel.id='pg-continuity';panel.setAttribute('aria-label','Club continuity');
 const style=make('style');style.textContent='.pgc-panel{box-sizing:border-box;max-width:100%;margin:0 0 18px;padding:20px;border:1px solid #ba9b68;border-radius:16px;background:#fff7e9;color:#372b22;box-shadow:0 3px 10px #0002;font:inherit}.pgc-panel h2{font-size:1.25rem;margin:0 0 12px;color:inherit}.pgc-panel p{margin:8px 0;line-height:1.5}.pgc-panel .pgc-actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.pgc-panel button,.pgc-panel a.pgc-link{border:1px solid #806749;background:#fff;color:#372b22;font:inherit;font-weight:600;padding:8px 12px;border-radius:9px;cursor:pointer;text-decoration:none;display:inline-block}.pgc-panel button:hover,.pgc-panel a.pgc-link:hover{background:#e8d4b7}.pgc-panel button:disabled{opacity:.6;cursor:wait}.pgc-panel button.pgc-danger{color:#fff;background:#963f36;border-color:#963f36}.pgc-panel input{width:min(100%,400px);box-sizing:border-box;padding:9px;border:1px solid #806749;border-radius:8px;font:inherit;background:white;color:#372b22}.pgc-panel .pgc-notice{background:#f1e1c5;padding:10px;border-radius:8px}.pgc-panel .pgc-error{color:#8e1c1c;font-weight:600}.pgc-panel ul{padding-left:22px}.pgc-panel li{margin:8px 0}.pgc-panel .pgc-title{font-weight:700}';
 document.head.append(style);
 const date=d=>new Date(d).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
 const msg=(s,bad=false)=>{const el=make('p',s,bad?'pgc-error':'');el.setAttribute('role',bad?'alert':'status');panel.append(el)};
 function addLink(parent,id,name){const a=make('a',name,'pgc-link');a.href='club.html?id='+encodeURIComponent(id);parent.append(a);}
 function addButton(parent,label,action,danger=false){const b=make('button',label,danger?'pgc-danger':'');b.type='button';b.addEventListener('click',action);parent.append(b);return b;}
 let busy=false;
 async function call(action,confirmation,candidate){
  if(busy)return;busy=true;panel.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{const {data,error}=await client.rpc('pg_club_continuity_action',{p_club_id:cid,p_action:action,p_confirmation:confirmation??null,p_candidate:candidate??null});if(error)throw error;
   if(data?.status==='deleted'){location.href='clubs.html';return;}
   if(action==='archive'||action==='transfer'){location.href='club.html?id='+cid;return;}
   draw(data);msg('Change saved.');
  }catch(e){msg(e.message||'Unable to save change',true);}
  finally{busy=false;panel.querySelectorAll('button').forEach(b=>b.disabled=false);}
 }
 function draw(data){
  panel.replaceChildren(make('h2','Club continuity'));
  const privileged=data.is_president||data.is_admin;
  if(data.status==='deleted'){msg('This club has been deleted. Site administrators can recover it to read-only history from the Clubs page.');return;}
  if(data.status==='archived'){msg('Archived club · read-only history. Discussions and reading records are preserved.');return;}
  if(data.notice_kind){
   const notice=make('div',undefined,'pgc-notice');
   notice.append(make('p',data.notice_kind==='deletion'?'Deletion notice':'Inactive president review','pgc-title'));
   notice.append(make('p','Response deadline: '+date(data.due_at)));
   notice.append(make('p',data.notice_kind==='deletion'?'Members can volunteer to take over. If nobody volunteers, the club is deleted after the deadline. A volunteer places deletion on hold.':'The president has 14 days to respond. After the deadline, a site administrator can review an eligible volunteer.'));
   panel.append(notice);
  }
  const actions=make('div',undefined,'pgc-actions');
  if(['member','administrator'].includes(data.role)&&data.status==='active')addButton(actions,data.volunteered?'Withdraw my offer':'Volunteer to become president',()=>call(data.volunteered?'withdraw':'volunteer'));
  if(data.notice_kind&&privileged)addButton(actions,'Cancel notice',()=>{if(confirm('Cancel the open notice?'))call('cancel')});
  if(!data.notice_kind&&data.inactive_eligible&&(data.role==='administrator'||data.is_admin))addButton(actions,'Request inactive president review',()=>{if(confirm('Open the 14-day response period?'))call('inactivity')});
  if(data.is_admin&&data.notice_kind==='deletion'&&new Date(data.due_at)<=new Date()&&!(data.volunteers||[]).length)addButton(actions,'Finalize expired deletion',()=>{if(confirm('Finalize this expired deletion notice?'))call('finalize')},true);
  if(actions.children.length)panel.append(actions);
  if((data.volunteers||[]).length){panel.append(make('p','Volunteers','pgc-title'));const list=make('ul');for(const person of data.volunteers){const li=make('li',person.name+' ');if(privileged&&data.status==='active'&&!(data.notice_kind==='inactivity'&&!data.is_president&&new Date(data.due_at)>new Date()))addButton(li,'Transfer presidency',()=>{if(confirm('Transfer the presidency to '+person.name+'? The club and all history will remain intact.'))call('transfer',null,person.id)});list.append(li);}panel.append(list);}
  if(privileged){panel.append(make('p','Close or archive club','pgc-title'));msg(data.notice_days===0?'This club has one member or fewer and may be deleted immediately.':'Deletion requires '+data.notice_days+' days’ notice for '+data.members+' active or paused members.');
   const label=make('label','Type the exact club name to confirm: '+data.name);label.htmlFor='pgc-confirm';panel.append(label);
   const input=make('input');input.id='pgc-confirm';input.placeholder='Club name';panel.append(input);
   const group=make('div',undefined,'pgc-actions');
   addButton(group,'Archive club',()=>{if(input.value!==data.name){msg('Enter the exact club name.',true);return;}if(confirm('Archive this club as read-only history?'))call('archive',input.value)},true);
   if(!data.notice_kind)addButton(group,data.notice_days===0?'Delete club':'Schedule deletion',()=>{if(input.value!==data.name){msg('Enter the exact club name.',true);return;}if(confirm(data.notice_days===0?'Delete this club?':'Start the '+data.notice_days+'-day deletion notice?'))call('delete',input.value)},true);
   panel.append(group);
  }
 }
 async function start(){
  const {data:{session}}=await client.auth.getSession();if(!session)return;
  const main=document.querySelector('main');if(!main)return;
  if(page==='clubs.html'){
   const {data,error}=await client.rpc('pg_club_continuity_overview');if(error||!data)return;
   const {data:deleted}=await client.rpc('pg_deleted_club_overview');
   if(!data.notices?.length&&!data.archived?.length&&!deleted?.length)return;
   main.prepend(panel);panel.append(make('h2','Club notices & archives'));
   for(const n of data.notices||[]){const row=make('div',undefined,'pgc-notice');row.append(make('p',(n.kind==='deletion'?'Deletion notice: ':'Inactive president review: ')+n.name+' · '+date(n.due_at)));addLink(row,n.id,'View club notice');panel.append(row)}
   if(data.archived?.length){panel.append(make('p','Archived clubs','pgc-title'));const group=make('div',undefined,'pgc-actions');for(const c of data.archived)addLink(group,c.id,c.name);panel.append(group);}
   if(deleted?.length){panel.append(make('p','Deleted clubs · site administrator recovery','pgc-title'));for(const c of deleted){const row=make('div',undefined,'pgc-actions');row.append(make('span',c.name+' · '+date(c.archived_at)));addButton(row,'Recover to archive',async()=>{if(!confirm('Recover '+c.name+' as read-only history?'))return;const {error}=await client.rpc('pg_recover_deleted_club',{p_club_id:c.id});if(error){msg(error.message,true);return;}row.replaceChildren(make('span','Recovered: '+c.name));addLink(row,c.id,'View archive');});panel.append(row);}}
   return;
  }
  if(!Number.isInteger(cid)||cid<=0)return;
  const {data,error}=await client.rpc('pg_club_continuity',{p_club_id:cid});if(error||!data)return;
  main.prepend(panel);draw(data);
  if(data.status==='archived'){for(const el of main.querySelectorAll('button,input,textarea,select'))if(!panel.contains(el))el.disabled=true;}
  const deleteButton=document.getElementById('deleteClubButton');
  if(deleteButton){deleteButton.addEventListener('click',e=>{e.preventDefault();e.stopImmediatePropagation();panel.scrollIntoView({behavior:'smooth',block:'start'});document.getElementById('pgc-confirm')?.focus();},true);}
 }
 start().catch(e=>console.warn('Club continuity:',e.message));
})();