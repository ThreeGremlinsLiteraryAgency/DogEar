(() => {
  'use strict';
  const P = window.PGReadingProgress = {};
  const columns = 'id,book_id,started_on,finished_on,progress_mode,progress_value,progress_total';
  P.columns = columns;
  P.percent = r => {
    if (!r) return null;
    if (r.progress_mode === 'finished' || (!r.progress_mode && r.finished_on)) return 100;
    if (r.progress_mode === 'percent' && r.progress_value != null) return Number(r.progress_value);
    if (r.progress_mode === 'page' && r.progress_total > 0 && r.progress_value != null) return Math.floor(1000*Number(r.progress_value)/Number(r.progress_total))/10;
    return null;
  };
  P.finished = r => !!r && (r.progress_mode === 'finished' || (!r.progress_mode && !!r.finished_on) || (r.progress_mode === 'percent' && Number(r.progress_value)===100) || (r.progress_mode==='page' && r.progress_total>0 && Number(r.progress_value)===Number(r.progress_total)));
  P.chapter = text => {
    const m = /^(?:chapter\s+)?(\d{1,5})$/i.exec(String(text || '').trim());
    return m ? Number(m[1]) : null;
  };
  P.canRead = (r,note,own=false) => {
    if(own || P.finished(r)) return true;
    if(!r) return false;
    // Page-derived percentages are estimates. Do not auto-unlock against
    // a different edition's percentage. Reader can explicitly reveal.
    if(r.progress_mode==='percent' && note.progress_percent!=null)
      return Number.isFinite(Number(note.progress_percent)) && Number(note.progress_percent)<=P.percent(r);
    if(r.progress_mode==='chapter'){
      const chapter=P.chapter(note.chapter_label);
      return chapter!==null && chapter<=Number(r.progress_value);
    }
    return false;
  };
  P.label = r => {
    if(P.finished(r)) return 'Finished';
    if(!r || !r.progress_mode) return 'Not set';
    if(r.progress_mode==='page') return 'Page '+Number(r.progress_value)+' of '+r.progress_total+' (about '+P.percent(r)+'%)';
    if(r.progress_mode==='chapter') return 'Chapter '+Number(r.progress_value)+' completed';
    if(r.progress_mode==='percent') return Number(r.progress_value)+'% complete';
    return 'Not set';
  };
  P.read = async (sb,userId,bookId) => {
    if(!bookId) return null;
    const {data,error}=await sb.from('user_reading_history').select(columns).eq('user_id',userId).eq('book_id',bookId).maybeSingle();
    if(error) throw error;
    return data;
  };
  P.save = async (sb,userId,bookId,record) => {
    const patch={...record,updated_at:new Date().toISOString()};
    const existing=await P.read(sb,userId,bookId);
    const update=()=>sb.from('user_reading_history').update(patch).eq('user_id',userId).eq('book_id',bookId).select(columns).single();
    let result=existing?await update():await sb.from('user_reading_history').insert({user_id:userId,book_id:bookId,...patch}).select(columns).single();
    if(!existing && result.error?.code==='23505') result=await update();
    if(result.error) throw result.error;
    return result.data;
  };
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
  P.edit = async ({sb,userId,bookId,title,row,resolveBook,onSaved}) => {
    if(document.getElementById('pg-progress-dialog')) return;
    const dialog=node('dialog',undefined,'pg-progress-dialog');dialog.id='pg-progress-dialog';
    dialog.innerHTML='<form class="pg-progress-form"><div class="pg-progress-head"><h2>My reading progress</h2><button type="button" data-close aria-label="Close">×</button></div><p data-title></p><p class="pg-progress-muted">Your progress is private. Shared DogEars only unlock when their location can be safely compared.</p><label for="pg-progress-mode">Track by</label><select id="pg-progress-mode"><option value="percent">Percentage</option><option value="page">Page number</option><option value="chapter">Chapter completed</option><option value="finished">Finished book</option><option value="">Not set</option></select><div data-number><label for="pg-progress-value" data-label></label><input id="pg-progress-value" type="number" min="0" inputmode="decimal"></div><div data-total hidden><label for="pg-progress-total">Total pages in your edition</label><input id="pg-progress-total" type="number" min="1" max="100000" step="1" inputmode="numeric"></div><p data-help class="pg-progress-muted"></p><p data-status role="status" aria-live="polite"></p><div class="pg-progress-actions"><button type="submit" class="pg-progress-primary">Save progress</button><button type="button" data-cancel>Cancel</button></div></form>';
    document.body.append(dialog);
    const q=s=>dialog.querySelector(s),mode=q('#pg-progress-mode'),value=q('#pg-progress-value'),total=q('#pg-progress-total'),status=q('[data-status]'),save=q('[type=submit]');
    let busy=false;
    q('[data-title]').textContent=title||'Selected book';
    const close=()=>{if(!busy)dialog.close()};
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
    q('[data-close]').onclick=q('[data-cancel]').onclick=close;
    const sync=()=>{
      const v=mode.value,number=v==='page'||v==='chapter'||v==='percent';
      q('[data-number]').hidden=!number;value.required=number;
      q('[data-total]').hidden=v!=='page';total.required=v==='page';
      value.step=v==='percent'?'0.1':'1';value.max=v==='percent'?'100':v==='page'?(total.value||'100000'):'100000';
      q('[data-label]').textContent=v==='chapter'?'Last chapter fully read':v==='page'?'Last page fully read':'Percent completed';
      q('[data-help]').textContent=v==='page'?'Page counts vary by edition, so page-based progress is shown as an estimate. Shared notes remain protected until you record comparable progress or reveal them yourself.':v==='chapter'?'Only clearly numbered chapters you have completed will unlock.':v==='finished'?'All shared DogEars for this book will unlock.':v===''?'Clear your progress and hide unrevealed shared DogEars.':'Use the percentage displayed in your book or audiobook.';
    };
    mode.onchange=()=>{value.value='';total.value='';sync()};total.oninput=sync;
    dialog.showModal();
    try{
      if(row===undefined && bookId){save.disabled=true;row=await P.read(sb,userId,bookId)}
      if(!dialog.isConnected)return;
      mode.value=row?.progress_mode|| (row?.finished_on?'finished':'percent');
      value.value=row?.progress_value??'';total.value=row?.progress_total??'';sync();
    }catch(error){status.textContent='Could not load your progress. Close and try again.';q('form').onsubmit=e=>e.preventDefault();return}
    finally{if(dialog.isConnected)save.disabled=false}
    q('form').onsubmit=async e=>{
      e.preventDefault();if(busy)return;
      const m=mode.value, v=value.value===''?null:Number(value.value),t=total.value===''?null:Number(total.value);
      if((m==='percent'&&(v===null||!Number.isFinite(v)||v<0||v>100))||(m==='page'&&(!Number.isInteger(v)||v<0||!Number.isInteger(t)||t<1||t>100000||v>t))||(m==='chapter'&&(!Number.isInteger(v)||v<0||v>100000))){status.textContent='Enter a valid reading position.';return}
      busy=true;save.disabled=true;status.textContent='Saving…';
      try{
        const id=bookId||await resolveBook?.();if(!id)throw Error('Could not identify this book.');
        // Clearing is explicit 0% when a finished date exists so it can protect a reread.
        const record={progress_mode:m||(row?.finished_on?'percent':null),progress_value:m==='percent'||m==='page'||m==='chapter'?v:(!m&&row?.finished_on?0:null),progress_total:m==='page'?t:null};
        const saved=await P.save(sb,userId,id,record);
        busy=false;dialog.close();await onSaved?.(saved,id);
      }catch(error){status.textContent=error.message||'Could not save progress.'}
      finally{busy=false;save.disabled=false}
    };
  };
})();