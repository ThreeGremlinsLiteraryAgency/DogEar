import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const root=new URL('../../../',import.meta.url);
const source=fs.readFileSync(new URL('assets/reading-progress.js',root),'utf8');
const dog=fs.readFileSync(new URL('dogears.html',root),'utf8');
const tracker=fs.readFileSync(new URL('reading-tracker.html',root),'utf8');
function progress(){const c=vm.createContext({window:{}});vm.runInContext(source,c);return c.window.PGReadingProgress}
test('unknown or incomparable positions are hidden; finished and own notes unlock',()=>{
  const P=progress(), note=(percent,chapter)=>({progress_percent:percent,chapter_label:chapter}), r=(mode,value,total)=>({progress_mode:mode,progress_value:value,progress_total:total});
  assert(P.canRead(null,note(100),true));
  assert(!P.canRead(null,note(0)));
  assert(P.canRead(r('percent',39),note(39)));
  assert(!P.canRead(r('percent',39),note(40)));
  assert(!P.canRead(r('percent',39),note(null,'Chapter 2')));
  assert(P.canRead(r('chapter',7),note(null,'Chapter 7')));
  assert(!P.canRead(r('chapter',7),note(null,'Chapter 8')));
  assert(!P.canRead(r('chapter',7),note(null,'The End')));
  assert(!P.canRead(r('page',120,310),note(30)));
  assert.equal(P.percent(r('page',120,310)),38.7);
  assert(P.canRead(r('finished',null),note(null)));
  assert(P.canRead({finished_on:'2026-12-30'},note(null)));
  assert(!P.canRead({finished_on:'2026-12-30',...r('percent',0)},note(5)));
  assert(P.canRead(r('page',310,310),note(null)));
});
test('shared note contents are absent from rendered markup until reached or revealed',()=>{
  const list={innerHTML:''}, c=vm.createContext({window:{},console,document:{querySelectorAll:()=>[]},$:()=>list,user:{id:'reader'},items:[],scope:null,profileMap:new Map(),books:[],esc:s=>String(s??'').replace(/</g,'&lt;'),filter:'shared'});
  vm.runInContext(source,c);
  vm.runInContext(dog.slice(dog.indexOf('const pgProgress=window.PGReadingProgress;'),dog.indexOf('function openForm(){'))+'\npgPanel=()=>{};',c);
  const note={id:1,user_id:'other',visibility:'club',book_id:42,books:{title:'Test book'},progress_percent:60,section_label:'SECRET SECTION',anchor_text:'SECRET ANCHOR',note_text:'SECRET NOTE'};
  c.items=[note];
  vm.runInContext('render()',c);assert(!list.innerHTML.includes('SECRET'));
  vm.runInContext("pgRecords.set(42,{progress_mode:'percent',progress_value:40});render()",c);assert(!list.innerHTML.includes('SECRET'));
  vm.runInContext("pgRecords.set(42,{progress_mode:'percent',progress_value:60});render()",c);assert(list.innerHTML.includes('SECRET NOTE'));
  vm.runInContext("pgRecords.set(42,{progress_mode:'percent',progress_value:40});pgRevealed.add('1');render()",c);assert(list.innerHTML.includes('SECRET NOTE'));
  vm.runInContext("pgRevealed.delete('1');render()",c);assert(!list.innerHTML.includes('SECRET'));
  c.items=[{...note,user_id:'reader'}];vm.runInContext('render()',c);assert(list.innerHTML.includes('SECRET NOTE'));
});
test('both interfaces use the shared progress library; every inline script parses',()=>{
  for(const html of [dog,tracker]){
    assert(html.includes('assets/reading-progress.js'));
    for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1]);
  }
});
