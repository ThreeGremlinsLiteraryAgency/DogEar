const json=(value,status=200,origin="")=>new Response(JSON.stringify(value),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"public, max-age=120","access-control-allow-origin":origin,"vary":"Origin"}});
function cors(request,env){const origin=request.headers.get("Origin")||"";return origin===env.ALLOWED_ORIGIN||origin==="https://paper-gremlin.threegremlinsliteraryagency.workers.dev"?origin:"";}
function cleanQuery(q){return String(q||"").normalize("NFKC").trim().slice(0,120);}
export default {
  async fetch(request,env){
    const origin=cors(request,env);
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{"access-control-allow-origin":origin,"access-control-allow-methods":"GET, OPTIONS","access-control-allow-headers":"content-type","vary":"Origin"}});
    if(request.method!=="GET")return json({error:"Method not allowed"},405,origin);
    const url=new URL(request.url);
    if(url.pathname==="/health")return json({ok:true,service:"paper-gremlin-catalog"},200,origin);
    try{

      if(url.pathname.startsWith("/ol-compat/")){
        const path=url.pathname.slice("/ol-compat".length);
        const db=env.CATALOG_DB;
        const fts=(q)=>"author_names : ("+q.split(/\s+/).filter(Boolean).map(t=>'"'+t.replace(/"/g,'""')+'"*').join(" AND ")+")";
        const coverId=(url)=>Number(String(url||"").match(/^https:\/\/covers\.openlibrary\.org\/b\/id\/(\d+)-[SML]\.jpg/)?.[1]||0);
        const authorRoute=path==="/search/authors.json";
        if(authorRoute){
          const q=cleanQuery(url.searchParams.get("q"));
          if(q.length<2||!/[\p{L}\p{N}]/u.test(q))return json({docs:[]},200,origin);
          const result=await db.prepare("WITH candidates AS (SELECT work_key FROM works_fts WHERE works_fts MATCH ? LIMIT 100) SELECT DISTINCT a.author_key AS key,a.name FROM candidates f JOIN work_authors wa ON wa.work_key=f.work_key JOIN authors a ON a.author_key=wa.author_key LIMIT 200").bind(fts(q)).all();
          const tokens=q.toLowerCase().split(/\s+/);
          return json({docs:(result.results||[]).filter(a=>tokens.every(t=>a.name.toLowerCase().includes(t))).slice(0,20)},200,origin);
        }
        if(path==="/search.json"){
          const id=String(url.searchParams.get("q")||"").match(/^author_key:(OL\d+A)$/)?.[1];
          if(!id)return json({docs:[]},200,origin);
          const a=await db.prepare("SELECT name FROM authors WHERE author_key=?").bind(id).first();
          if(!a?.name)return json({docs:[]},200,origin);
          const result=await db.prepare("SELECT w.work_key,w.title,w.cover_url FROM works_fts f JOIN works w ON w.work_key=f.work_key JOIN work_authors wa ON wa.work_key=w.work_key WHERE works_fts MATCH ? AND wa.author_key=? LIMIT 40").bind(fts(a.name),id).all();
          return json({docs:(result.results||[]).map(w=>({key:"/works/"+w.work_key,title:w.title,author_key:[id],cover_i:coverId(w.cover_url)}))},200,origin);
        }
        const work=path.match(/^\/works\/(OL\d+W)\.json$/)?.[1];
        if(work){
          const row=await db.prepare("SELECT w.title,w.cover_url,w.subjects_json,d.description FROM works w LEFT JOIN work_descriptions d ON d.work_key=w.work_key WHERE w.work_key=?").bind(work).first();
          return row?json({key:"/works/"+work,title:row.title,covers:coverId(row.cover_url)?[coverId(row.cover_url)]:[],subjects:JSON.parse(row.subjects_json||"[]"),description:row.description||""},200,origin):json({error:"Not in Paper Gremlin catalog"},404,origin);
        }
        if(/^\/works\/OL\d+W\/editions\.json$/.test(path))return json({entries:[]},200,origin);
        const isbn=path.match(/^\/isbn\/(97[89]\d{10}|\d{9}[\dX])\.json$/)?.[1];
        if(isbn){
          const row=await db.prepare("SELECT work_key,title,publisher,publish_date,isbn_13,isbn_10 FROM editions WHERE isbn_13=? OR isbn_10=? LIMIT 1").bind(isbn,isbn).first();
          return row?json({title:row.title,works:[{key:"/works/"+row.work_key}],isbn_13:row.isbn_13?[row.isbn_13]:[],isbn_10:row.isbn_10?[row.isbn_10]:[],publishers:row.publisher?[row.publisher]:[],publish_date:row.publish_date},200,origin):json({error:"Edition not in Paper Gremlin catalog"},404,origin);
        }
        return json({error:"Offline catalog endpoint unavailable"},404,origin);
      }
      if(url.pathname==="/search"){
        const q=cleanQuery(url.searchParams.get("q"));
        if(q.length<2)return json({books:[],total:0},200,origin);
        const limit=Math.min(40,Math.max(1,Number.parseInt(url.searchParams.get("limit")||"20",10)||20));
        const offset=Math.min(1000,Math.max(0,Number.parseInt(url.searchParams.get("offset")||"0",10)||0));
        const terms=q.split(/\s+/).filter(Boolean).map(t=>'"'+t.replace(/"/g,'""')+'"*').join(" AND ");
        const stmt=env.CATALOG_DB.prepare(`SELECT w.work_key,w.title,w.subtitle,w.first_publish_year,w.cover_url,w.subjects_json,d.description,
          (SELECT group_concat(a.name, ', ') FROM work_authors wa JOIN authors a ON a.author_key=wa.author_key WHERE wa.work_key=w.work_key) author_names
          FROM works_fts f JOIN works w ON w.work_key=f.work_key LEFT JOIN work_descriptions d ON d.work_key=w.work_key WHERE works_fts MATCH ? LIMIT ? OFFSET ?`);
        const result=await stmt.bind(terms,limit,offset).all();
        return json({books:(result.results||[]).map(r=>({...r,author_names:r.author_names?r.author_names.split(", "):[],subjects:JSON.parse(r.subjects_json||"[]"),subjects_json:undefined})),limit,offset},200,origin);
      }
      // Permanent PG numbers are independent of source-specific work keys.
      if(url.pathname.startsWith("/pg/")){
        const value=url.pathname.slice(4);
        if(!/^[1-9][0-9]{0,14}$/.test(value))return json({error:"Invalid PG number"},400,origin);
        const pgNumber=Number(value);
        if(!Number.isSafeInteger(pgNumber))return json({error:"Invalid PG number"},400,origin);
        const row=await env.CATALOG_DB.prepare(
          `SELECT w.work_key,w.pg_number,w.title,w.subtitle,w.first_publish_year,w.cover_url,w.subjects_json,
          (SELECT json_group_array(a.name) FROM work_authors wa JOIN authors a ON a.author_key=wa.author_key WHERE wa.work_key=w.work_key) AS author_names_json
          FROM works w WHERE w.pg_number=?`).bind(pgNumber).first();
        if(!row)return json({error:"Not found"},404,origin);
        return json({...row,author_names:JSON.parse(row.author_names_json||"[]"),author_names_json:undefined,subjects:JSON.parse(row.subjects_json||"[]"),subjects_json:undefined},200,origin);
      }
      if(url.pathname.startsWith("/works/")){
        const key=decodeURIComponent(url.pathname.slice(7));
        if(!/^OL\d+W$/.test(key))return json({error:"Invalid work ID"},400,origin);
        const row=await env.CATALOG_DB.prepare("SELECT w.*,d.description,(SELECT group_concat(a.name, ', ') FROM work_authors wa JOIN authors a ON a.author_key=wa.author_key WHERE wa.work_key=w.work_key) author_names FROM works w LEFT JOIN work_descriptions d ON d.work_key=w.work_key WHERE w.work_key=?").bind(key).first();
        if(!row)return json({error:"Not found"},404,origin);
        const ed=await env.CATALOG_DB.prepare("SELECT isbn_13,isbn_10 FROM editions WHERE work_key=? LIMIT 100").bind(key).all();
        const isbn=[...new Set((ed.results||[]).flatMap(e=>[e.isbn_13,e.isbn_10]).filter(Boolean))];
        return json({...row,author_names:row.author_names?row.author_names.split(", "):[],subjects:JSON.parse(row.subjects_json||"[]"),isbn,raw:{description:row.description||""}},200,origin);
      }
      return json({error:"Not found"},404,origin);
    }catch(e){console.error("catalog error",e);return json({error:"Catalog temporarily unavailable"},503,origin);}
  }
};

