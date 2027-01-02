import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const root=new URL("../../../",import.meta.url);
const file=path=>fs.readFileSync(new URL(path,root),"utf8");
const contextSource=file("assets/dogear-context.js");
const bookSource=file("book-detail.html"),dogSource=file("dogears.html");
function context(){
  const c=vm.createContext({URLSearchParams,window:{}});
  vm.runInContext(contextSource,c);
  return c.window.PGDogEarContext;
}
test("book actions appear before the description; preserve foreground cards",()=>{
  assert.ok(bookSource.indexOf('id="addDogEarBtn"')<bookSource.indexOf('id="bookDescription"'));
  assert.ok(bookSource.indexOf('id="viewDogEarsBtn"')<bookSource.indexOf('id="bookDescription"'));
  assert.ok(bookSource.includes('View My DogEars'));
  assert.ok(bookSource.includes('id="bookshopBtn"'));
});
test("campfire background reuses actual approved PNG",()=>{
  const css=file("assets/paper-gremlin-app.css");
  assert.match(css,/body\.pg-has-global-nav\.pg-campfire-background\{[^}]*url\("home\/Paper-Gremlin-Hero-v2\.png"\)/);
  const art=fs.readFileSync(new URL("assets/home/Paper-Gremlin-Hero-v2.png",root));
  assert.equal(art.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
});
test("catalog and local book links preserve exact book identity and encode titles",()=>{
  const c=context(), href=c.dogearsHref({bookId:92345,workKey:"/works/OL77W",title:"A & B"});
  assert.equal(href,"dogears.html?book_id=92345&work_key=OL77W&title=A+%26+B");
  const x=c.parse(href.split("?")[1]);
  assert.equal(x.bookId,"92345");assert.equal(x.workKey,"OL77W");assert.equal(x.title,"A & B");
  assert.equal(c.bookHref({workKey:"OL77W"},true),"book-detail.html?work_key=OL77W#add-dogear");
  assert.equal(c.bookHref({bookId:92345,workKey:"OL77W"}),"book-detail.html?id=92345");
});
test("book-scoped DogEars include only local book or exact catalog work, invalid scope stays empty",()=>{
  const c=context(),calls=[],q={eq:(...x)=>(calls.push(["eq",...x]),q),or:(...x)=>(calls.push(["or",...x]),q)};
  const id="11111111-2222-3333-4444-555555555555";
  c.applyScope(q,{bookId:431,catalogId:id});
  c.applyScope(q,{bookId:431});c.applyScope(q,{catalogId:id});c.applyScope(q,{bookId:"431,work_id.neq.null"});
  assert.deepEqual(calls,[["or","book_id.eq.431,work_id.eq."+id],["eq","book_id",431],["eq","work_id",id],["eq","id",-1]]);
});
test("all browser scripts parse",()=>{
  for(const [name,source] of [["book",bookSource],["DogEars",dogSource]])
    for (const m of source.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))if(m[1].trim())new vm.Script(m[1],{filename:name});
});
test("opening a DogEar does not create a book; saving creates exact local identity and note",async()=>{
  const block=bookSource.slice(bookSource.indexOf("function updateDogEarActions()"),bookSource.indexOf("async function initialize(){"));
  const els=new Map(),$=id=>{if(!els.has(id))els.set(id,{value:"",hidden:false,disabled:false,style:{},setAttribute(){},focus(){},textContent:""});return els.get(id)};
  const calls=[],inserted=[],catalogId="11111111-2222-3333-4444-555555555555";
  const ctx=vm.createContext({$,PGDogEarContext:context(),currentUser:{id:"reader"},currentBook:{title:"Book",workKey:"OL42W"},currentBookId:null,window:{location:{}},escapeHtml:x=>x,setMessage:()=>{},
    ensureLocalBook:async()=>{calls.push("ensure");ctx.currentBookId=42;return 42},
    supabaseClient:{from(table){
      if(table==="dogears")return {insert:async row=>{inserted.push(row);return {error:null}}};
      if(table==="books")return {select(){return this},eq(){return this},maybeSingle:async()=>({data:{catalog_work_id:catalogId}})};
      if(table==="club_members")return {select(){return this},eq(){return this},is:async()=>({data:[]})};
      throw Error("unexpected table "+table);
    }}});
  vm.runInContext(block,ctx);
  await ctx.openDogEarModal();assert.equal(calls.length,0);assert.equal($("dogearModal").hidden,false);
  $("dogearChapter").value="Chapter 7";$("dogearProgress").value="42";$("dogearNote").value="Saved line";
  await ctx.saveInlineDogEar();
  assert.deepEqual(calls,["ensure"]);assert.equal(inserted.length,1);
  assert.equal(inserted[0].book_id,42);assert.equal(inserted[0].work_id,catalogId);
  assert.equal(inserted[0].chapter_label,"Chapter 7");assert.equal(inserted[0].progress_percent,42);
  assert.equal($("dogearModal").hidden,true);
});
test("a direct book link resolves the exact book even outside the initial dropdown and does not fall back to currently reading",async()=>{
  const source=dogSource.match(/<script>\s*(const S=[\s\S]*?)<\/script>/)[1].replace(/;init\(\);\s*$/,";");
  const dom=new Map(),$=id=>{if(!dom.has(id))dom.set(id,{classList:{add(){},remove(){}},innerHTML:"",value:""});return dom.get(id)};
  const rows=[],selected={id:92557,title:"Specific book",catalog_work_id:"11111111-2222-3333-4444-555555555555",google_books_id:"OL-OL77W"};
  const mock={from(table){
    assert.equal(table,"books");return{select(){return this},eq(col,value){rows.push([col,value]);return this},maybeSingle:async()=>({data:selected})}
  },rpc(){throw Error("Current-reading fallback must not run for a book link")}};
  const c=vm.createContext({window:{},PGDogEarContext:context(),location:{search:"?book_id=92557"},supabase:{createClient:()=>mock},document:{getElementById:$,querySelectorAll:()=>[]},URLSearchParams});
  vm.runInContext(source,c);
  const resolved=await c.resolveScope();
  assert.equal(resolved.bookId,"92557");assert.equal(resolved.title,"Specific book");
  assert.equal(resolved.catalogId,selected.catalog_work_id);assert.deepEqual(rows,[["id",92557]]);
  assert.equal(vm.runInContext("books[0].id",c),92557);
});
function pickerHarness(fetch, mock, search=""){
  const source=dogSource.match(/<script>\s*(const S=[\s\S]*?)<\/script>/)[1].replace(/;init\(\);\s*$/,";");
  const nodes=new Map(),saveButton={disabled:false},$=id=>{
    if(!nodes.has(id))nodes.set(id,{value:"",hidden:false,disabled:false,style:{},innerHTML:"",textContent:"",classList:{add(){},remove(){}},focus(){},reset(){},querySelector:()=>saveButton});
    return nodes.get(id)
  };
  const ctx=vm.createContext({window:{},PGDogEarContext:context(),location:{search},history:{replaceState(){}},supabase:{createClient:()=>mock},document:{getElementById:$,querySelectorAll:()=>[]},URLSearchParams,AbortSignal,fetch});
  vm.runInContext(source,ctx);
  vm.runInContext('user={id:"reader"};load=async()=>{}',ctx);
  $("visibility").value="private";
  return {ctx,$};
}
test("Add DogEar searches the internal catalog without navigating or writing until Save",async()=>{
  const requests=[],writes=[],id="11111111-2222-3333-4444-555555555555";
  const work={work_key:"OL77W",title:"The Book",author_names:["An Author"],isbn:["9781234567897"],first_publish_year:1990};
  const mock={from(table){
    if(table==="books")return {select(){return this},eq(col,val){this.col=col;this.val=val;return this},limit(){return this},async maybeSingle(){return {data:this.col==="id"?{id:811,title:work.title,google_books_id:"OL-OL77W",catalog_work_id:id}:null}}};
    if(table==="dogears")return {insert:async row=>{writes.push(["note",row]);return {error:null}}};
    throw Error("Unexpected table "+table)
  },async rpc(name,args){writes.push([name,args]);return {data:811}}};
  const {ctx,$}=pickerHarness(async url=>{requests.push(url);return {ok:true,json:async()=>url.includes("/search?")?{books:[work]}:work}},mock);
  vm.runInContext('scope={bookId:"10",workKey:"OL10W",title:"Current",explicit:false};books=[{id:10,title:"Current",google_books_id:"OL-OL10W"}]',ctx);
  ctx.openForm();
  assert.equal($("book").disabled,false);
  assert.equal($("catalogPicker").hidden,false);
  assert.equal($("book").value,"10");
  $("catalogQuery").value="The Book";await ctx.searchCatalog();
  assert.match(requests[0],/^https:\/\/paper-gremlin-catalog\.threegremlinsliteraryagency\.workers\.dev\/search\?q=The\+Book&limit=20$/);
  assert.equal($("book").value,"catalog:OL77W");assert.equal(writes.length,0);
  await ctx.save({preventDefault(){}});assert.equal(writes.length,0);
  $("note").value="My note";await ctx.save({preventDefault(){}});
  assert.equal(writes.length,2);assert.equal(writes[0][0],"get_or_create_book");assert.equal(writes[0][1].new_google_books_id,"OL-OL77W");
  assert.equal(writes[1][1].book_id,811);assert.equal(writes[1][1].work_id,id);
  assert.equal(writes[1][1].note_text,"My note");
  assert.equal(vm.runInContext("scope",ctx),null);
});
test("A catalog-only scoped book opens the DogEars form directly and stays locked to that work",()=>{
  const {ctx,$}=pickerHarness(()=>{throw Error("Opening must not fetch")},{});
  vm.runInContext('scope={bookId:"",workKey:"OL432W",title:"Catalog title",explicit:true}',ctx);
  ctx.openForm();assert.equal($("book").value,"catalog:OL432W");assert.equal($("book").disabled,true);assert.equal($("catalogPicker").hidden,true);
});
test("foreground panel gradients are opaque while the campfire art is unchanged",()=>{
  const css=file("assets/paper-gremlin-app.css");
  assert.match(css,/linear-gradient\(145deg,rgb\(7,24,21\),rgb\(4,16,15\)\)/);
  assert.match(css,/\.search-panel,\.stat,\.reading-context,\.empty,\.empty-state\)\{background-color:#071812!important\}/);
});
