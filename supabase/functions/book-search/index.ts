// Search only the private Paper Gremlin catalog; no external metadata fallback.
const CORS = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json"};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:CORS});
const BASE="https://paper-gremlin-catalog.threegremlinsliteraryagency.workers.dev";
const get=async(path:string)=>{const r=await fetch(BASE+path,{signal:AbortSignal.timeout(10000)});if(r.status===404)return null;if(!r.ok)throw Error("Local catalog unavailable");return r.json();};
Deno.serve(async(req:Request)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:CORS});
  if(req.method!=="POST")return json({error:"POST required"},405);
  try{
    const body=await req.json().catch(()=>({})),q=String(body.q??"").trim().replace(/\s+/g," ").slice(0,120);
    const page=Math.max(1,Math.min(100,Math.trunc(Number(body.page)||1)));
    const pageSize=Math.max(1,Math.min(40,Math.trunc(Number(body.page_size)||30)));
    if(q.length<2)return json({error:"Search query must be at least 2 characters."},400);
    const offset=(page-1)*pageSize;
    let rows:any[]=[];
    const isbn=q.replace(/[\s-]/g,"").toUpperCase();
    if(/^(97[89]\d{10}|\d{9}[\dX])$/.test(isbn)){
      if(page===1){const ed=await get("/ol-compat/isbn/"+isbn+".json");const key=ed?.works?.[0]?.key?.split("/").pop();if(key){const work=await get("/works/"+key);if(work)rows=[work];}}
    }else if(offset<=1000){
      const payload=await get("/search?"+new URLSearchParams({q,limit:String(pageSize),offset:String(offset)}));
      rows=payload?.books??[];
    }
    const hasMore=rows.length===pageSize&&offset+pageSize<=1000&&!/^(97[89]\d{10}|\d{9}[\dX])$/.test(isbn);
    const results=rows.map((r:any)=>({source_work_key:r.work_key,title:r.title,subtitle:r.subtitle,author_names:r.author_names??[],first_publish_year:r.first_publish_year,cover_id:Number(String(r.cover_url??"").match(/\/b\/id\/(\d+)-/)?.[1])||null,cover_url:r.cover_url??null,edition_count:0,isbn:r.isbn??[],language:[],subjects:r.subjects??[],description:r.description??""}));
    const total=offset+results.length+(hasMore?1:0);
    return json({query:q,page,page_size:pageSize,total_results:total,total_pages:Math.max(1,Math.ceil(total/pageSize)),total_is_estimate:hasMore,has_more:hasMore,source:"paper-gremlin-catalog",cached:false,results});
  }catch(error){console.error("local book-search",error);return json({error:"Paper Gremlin catalog temporarily unavailable."},502);}
});