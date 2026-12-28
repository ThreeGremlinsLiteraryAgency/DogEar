// Retain the existing static site; route metadata reads to PG's own catalog.
const guard = `<script id="pg-local-catalog-guard">
(()=>{const originalFetch=window.fetch.bind(window);
const catalog="https://paper-gremlin-catalog.threegremlinsliteraryagency.workers.dev/ol-compat";
window.fetch=function(input,init){
  let url;
  try{url=new URL(input instanceof Request?input.url:input,location.href);}catch{return originalFetch(input,init);}
  if(url.hostname==="openlibrary.org"||url.hostname==="www.openlibrary.org"){
    const method=(init?.method||(input instanceof Request?input.method:"GET")).toUpperCase();
    if(method!=="GET"||!["/search.json","/search/authors.json"].includes(url.pathname)&&!/^\\/works\\/OL\\d+W(?:\\.json|\\/editions\\.json)$/.test(url.pathname)&&!/^\\/isbn\\/(?:97[89]\\d{10}|\\d{9}[\\dX])\\.json$/.test(url.pathname))
      return Promise.resolve(new Response(JSON.stringify({error:"External metadata calls disabled"}),{status:404,headers:{"content-type":"application/json"}}));
    return originalFetch(catalog+url.pathname+url.search,init);
  }
  return originalFetch(input,init);
};})();
</script>`;
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(url.pathname==="/"){url.pathname="/index.html";return Response.redirect(url.toString(),302);}
 const response=await env.ASSETS.fetch(request);
 if(!response.ok||!response.headers.get("content-type")?.includes("text/html"))return response;
 const transformed=new HTMLRewriter().on("head",{element(head){head.prepend(guard,{html:true});}}).transform(response);
 const headers=new Headers(transformed.headers);
 headers.set("cache-control","no-cache, must-revalidate");
 headers.delete("etag");headers.delete("content-length");
 headers.set("x-pg-local-catalog","enabled");
 return new Response(transformed.body,{status:transformed.status,statusText:transformed.statusText,headers});
}};