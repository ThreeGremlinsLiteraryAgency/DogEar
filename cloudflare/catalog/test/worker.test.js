import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const env = {
  ALLOWED_ORIGIN: "https://threegremlinsliteraryagency.github.io",
  CATALOG_DB: {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async all() { return { results: [{work_key:"OL1W",title:"Sample",subjects_json:"[]",author_names:"Example Author"}] }; },
            async first() { return {work_key:args[0],title:"Sample"}; }
          };
        }
      };
    }
  }
};

function request(path, options = {}) {
  return new Request("https://catalog.example" + path, options);
}

test("health responds without exposing private data", async () => {
  const response = await worker.fetch(request("/health"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {ok:true,service:"paper-gremlin-catalog"});
});

test("search returns normalized book results", async () => {
  const response = await worker.fetch(request("/search?q=sample"), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.books[0].title, "Sample");
  assert.deepEqual(body.books[0].author_names, ["Example Author"]);
  assert.deepEqual(body.books[0].subjects, []);
});

test("search ignores too-short queries", async () => {
  const response = await worker.fetch(request("/search?q=a"), env);
  assert.deepEqual(await response.json(), {books:[],total:0});
});

test("rejects unsupported methods and malformed work identifiers", async () => {
  assert.equal((await worker.fetch(request("/search", {method:"POST"}), env)).status, 405);
  assert.equal((await worker.fetch(request("/works/not-a-work"), env)).status, 400);
  assert.equal((await worker.fetch(request("/unknown"), env)).status, 404);
});

test("allows the configured website origin", async () => {
  const response = await worker.fetch(request("/health", {headers:{Origin: env.ALLOWED_ORIGIN}}), env);
  assert.equal(response.headers.get("access-control-allow-origin"), env.ALLOWED_ORIGIN);
});

test("does not allow arbitrary browser origins", async () => {
  const response = await worker.fetch(request("/health", {headers:{Origin:"https://other.example"}}), env);
  assert.notEqual(response.headers.get("access-control-allow-origin"), "https://other.example");
});

test("allows CORS preflight from the website", async () => {
  const response = await worker.fetch(request("/search", {method:"OPTIONS", headers:{Origin:env.ALLOWED_ORIGIN}}), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), env.ALLOWED_ORIGIN);
});

test("allows the Cloudflare-hosted website origin and preflight", async () => {
  const origin = "https://paper-gremlin.threegremlinsliteraryagency.workers.dev";
  for (const method of ["GET", "OPTIONS"]) {
    const response = await worker.fetch(request("/health", {method, headers:{Origin:origin}}), env);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
  }
});

test("permanent PG number resolves a native catalog work using a bound value", async () => {
  const native = {work_key:"PG-11111111-1111-4111-8111-111111111111",pg_number:92558,title:"Sample submission",subjects_json:"[]",author_names_json:'["Example, Author"]'};
  const mock = {ALLOWED_ORIGIN:env.ALLOWED_ORIGIN,CATALOG_DB:{prepare(sql){
    assert.match(sql,/WHERE w\.pg_number=\?/);
    return {bind(value){assert.equal(value,92558);return {async first(){return native;}};}};
  }}};
  const response=await worker.fetch(request("/pg/92558"),mock);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{work_key:native.work_key,pg_number:92558,title:native.title,author_names:["Example, Author"],subjects:[]});
});
test("PG number lookup rejects invalid numbers and handles missing records", async () => {
  for (const value of ["0","-1","1.5","abc","1%20OR%201=1","0001","99999999999999999"]) {
    assert.equal((await worker.fetch(request("/pg/"+value),env)).status,400);
  }
  const missing={CATALOG_DB:{prepare(){return{bind(){return{async first(){return null;}};}};}}};
  assert.equal((await worker.fetch(request("/pg/123"),missing)).status,404);
});
