#!/usr/bin/env python3
"""Exact Open Library ID join, bounded and resumable D1 author repair."""
import argparse, collections, datetime, gzip, json, os, re, sqlite3, tempfile, time, urllib.request
from pathlib import Path
DB = "f238d108-19a6-498c-9703-a594be211826"
BASE = "https://api.cloudflare.com/client/v4"
DUMP = "https://openlibrary.org/data/ol_dump_{}_latest.txt.gz"
ART = Path("author-repair-matches.jsonl.gz")
REPORT = Path("author-repair-report.json")
WORK = re.compile(r"OL[0-9]+W\Z")
AUTHOR = re.compile(r"OL[0-9]+A\Z")
MAX_WRITES = 80000  # Account-wide repair ceiling; leave 20k writes for live usage.
MAX_READS = 1500000  # Per-run ceiling when analytics are unavailable.
ACCOUNT_READ_CEILING = 4500000
FINAL_READ_RESERVE = 350000
# Existing importers were paused during this UTC day, after substantial usage.
TRANSITION_DAY = '2026-12-18'
BATCH = 20
DAY = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
used_reads = used_writes = 0

def api(path, body=None):
    req = urllib.request.Request(BASE+path, data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization":"Bearer "+os.environ["CLOUDFLARE_API_TOKEN"],"Content-Type":"application/json"})
    with urllib.request.urlopen(req,timeout=120) as response:
        value=json.load(response)
    if value.get("errors") or value.get("success") is False:
        raise RuntimeError("Cloudflare rejected request: "+str(value.get("errors"))[:500])
    return value

def dbpath():
    return "/accounts/"+os.environ["CLOUDFLARE_ACCOUNT_ID"]+"/d1/database/"+DB

def query(sql, params=None):
    global used_reads, used_writes
    payload={"sql":sql}
    if params is not None: payload["params"]=params
    result=api(dbpath()+"/query",payload)["result"]
    for item in result:
        if not item.get("success"): raise RuntimeError("D1 query failed")
        meta=item.get("meta",{})
        if "rows_read" not in meta or "rows_written" not in meta: raise RuntimeError("D1 accounting unavailable")
        used_reads+=meta["rows_read"]; used_writes+=meta["rows_written"]
    return result[-1].get("results",[])

def counts():
    return query("SELECT (SELECT count(*) FROM works) AS total,(SELECT count(DISTINCT work_key) FROM work_authors) AS linked,(SELECT count(*) FROM authors) AS authors,(SELECT count(*) FROM works_fts WHERE trim(coalesce(author_names,''))<>'') AS indexed_rows")[0]

def missing():
    cursor=""
    while True:
        rows=query("SELECT work_key FROM works WHERE work_key > ? AND NOT EXISTS (SELECT 1 FROM work_authors WHERE work_authors.work_key=works.work_key) ORDER BY work_key LIMIT 1000",[cursor])
        if not rows: return
        for row in rows:
            key=row["work_key"]
            if WORK.fullmatch(key): yield key
        cursor=rows[-1]["work_key"]

def dump(kind):
    limit=8_000_000_000 if kind=="works" else 2_000_000_000
    req=urllib.request.Request(DUMP.format(kind),headers={"User-Agent":"PaperGremlinBulkRepair/1.0 (threegremlinsliteraryagency@gmail.com)"})
    with tempfile.TemporaryFile() as f:
        with urllib.request.urlopen(req,timeout=180) as response:
            total=0
            while True:
                chunk=response.read(1024*1024)
                if not chunk: break
                total+=len(chunk)
                if total>limit: raise RuntimeError("Dump exceeds download ceiling")
                f.write(chunk)
        print(kind,"downloaded compressed bytes",total,flush=True)
        f.seek(0)
        with gzip.GzipFile(fileobj=f) as source:
            for raw in source:
                parts=raw.rstrip(b"\n").split(b"\t",4)
                if len(parts)!=5: continue
                yield parts[1].rsplit(b"/",1)[-1].decode("ascii",errors="replace"),parts[4]

def references(doc):
    vals=doc.get("authors")
    if not isinstance(vals,list) or not vals: return None
    keys=[]
    for item in vals:
        if not isinstance(item,dict): return None
        a=item.get("author",item)
        if not isinstance(a,dict): return None
        key=str(a.get("key","")).rsplit("/",1)[-1]
        if not AUTHOR.fullmatch(key): return None
        if key not in keys: keys.append(key)
    return keys if 0<len(keys)<=20 else None

def match(targets, works, authors):
    found={}
    for key,raw in works:
        if key not in targets: continue
        doc=json.loads(raw)
        ids=references(doc)
        if ids: found[key]=ids
    needed={a for ids in found.values() for a in ids}
    names={}
    for key,raw in authors:
        if key not in needed: continue
        name=json.loads(raw).get("name")
        if isinstance(name,str) and name.strip() and len(name)<=1000 and "\x00" not in name:
            names[key]=name.strip()
    matches={k:[(a,names[a]) for a in ids] for k,ids in found.items() if all(a in names for a in ids)}
    return matches,{"missing_requested":len(targets),"work_ids_with_valid_author_refs":len(found),"confirmed_works":len(matches),"unresolved":len(targets)-len(matches),"distinct_author_ids":len({a for pairs in matches.values() for a,n in pairs})}

def prepare():
    baseline=counts()
    targets=set(missing())
    print("Baseline:",baseline,"missing exact IDs:",len(targets),flush=True)
    matches,report=match(targets,dump("works"),dump("authors"))
    report["before"]=baseline
    with gzip.open(ART,"wt",encoding="utf-8") as f:
        for k,pairs in sorted(matches.items()): f.write(json.dumps([k,pairs],ensure_ascii=False)+"\n")
    REPORT.write_text(json.dumps(report,indent=2))
    print(json.dumps(report),flush=True)

def quote(s):
    return "'"+s.replace("'","''")+"'"

def repair_sql(key,pairs,fts_rowids):
    k=quote(key); sql=[]
    for aid,name in pairs:
        a=quote(aid)
        sql.append(f"INSERT OR IGNORE INTO authors(author_key,name) VALUES ({a},{quote(name)});")
        sql.append(f"INSERT OR IGNORE INTO work_authors(work_key,author_key) SELECT {k},{a} WHERE EXISTS(SELECT 1 FROM works WHERE work_key={k});")
    names=f"(SELECT group_concat(name,' ') FROM (SELECT a.name FROM work_authors wa JOIN authors a ON a.author_key=wa.author_key WHERE wa.work_key={k} ORDER BY wa.author_key))"
    if fts_rowids:
        for rid in fts_rowids:
            sql.append(f"UPDATE works_fts SET author_names={names} WHERE rowid={int(rid)} AND work_key={k};")
    else:
        sql.append(f"INSERT INTO works_fts(work_key,title,author_names) SELECT work_key,title,{names} FROM works WHERE work_key={k};")
    return sql

def fts_ids(keys):
    cursor=0; result=collections.defaultdict(list)
    while True:
        rows=query("SELECT rowid,work_key FROM works_fts WHERE rowid>? ORDER BY rowid LIMIT 1000",[str(cursor)])
        if not rows: return result
        for row in rows:
            if row["work_key"] in keys: result[row["work_key"]].append(row["rowid"])
        cursor=rows[-1]["rowid"]

def account_usage():
    try:
        account=os.environ["CLOUDFLARE_ACCOUNT_ID"]
        gql='query { viewer { accounts(filter:{accountTag:"'+account+'"}) { d1AnalyticsAdaptiveGroups(limit:100,filter:{date_geq:"'+DAY+'",date_leq:"'+DAY+'"}) { sum { rowsRead rowsWritten } } } } }'
        groups=api("/graphql",{"query":gql})["data"]["viewer"]["accounts"][0]["d1AnalyticsAdaptiveGroups"]
        if not isinstance(groups,list): raise RuntimeError("Missing analytics groups")
        reads=sum(x["sum"]["rowsRead"] for x in groups)
        writes=sum(x["sum"]["rowsWritten"] for x in groups)
        if reads<0 or writes<0: raise RuntimeError("Invalid usage")
        return reads,writes
    except Exception as ex:
        print("Account analytics unavailable:",type(ex).__name__,flush=True)
        return None

def apply():
    # Check usage before any catalog-wide scans. A new UTC day is essential
    # when the previous importers consumed untracked reads/writes.
    usage=account_usage()
    start_reads,start_writes=usage or (0,0)
    tracked_rows=query("SELECT rows_written FROM catalog_import_budget WHERE day_utc=?",[DAY])
    tracked=tracked_rows[0]["rows_written"] if tracked_rows else 0
    if (DAY==TRANSITION_DAY and usage is None) or (usage is not None and start_reads>=3600000):
        print("Deferring repair: insufficient confirmed account read headroom; next UTC day will retry.",flush=True)
        return
    if usage is None and tracked>0:
        print("Deferring repeat run: account analytics unavailable and today's ledger is nonempty.",flush=True)
        return
    if max(start_writes,tracked)+2500>MAX_WRITES:
        print("Daily write budget already exhausted.",flush=True)
        return
    print("Account usage at start:",usage,"shared tracked writes:",tracked,flush=True)
    before=counts()
    todo=set(missing())
    matches={}
    with gzip.open(ART,"rt",encoding="utf-8") as f:
        for line in f:
            key,pairs=json.loads(line)
            if key not in todo or not WORK.fullmatch(key): continue
            if not pairs or len(pairs)>20 or any(not AUTHOR.fullmatch(a) or not isinstance(n,str) or not n.strip() or len(n)>1000 or "\x00" in n for a,n in pairs): raise RuntimeError("Malformed matched artifact")
            if len({a for a,n in pairs})!=len(pairs): raise RuntimeError("Duplicate author ID")
            matches[key]=pairs
    print("Pending confirmed matches",len(matches),"before",before,flush=True)
    if not matches: return
    query("INSERT OR IGNORE INTO catalog_import_budget(day_utc,rows_written) VALUES (?,0)",[DAY])
    ids=fts_ids(set(matches))
    done=0
    pending=list(matches.items())
    stop_reason='all confirmed matches processed'
    for offset in range(0,len(pending),BATCH):
        if datetime.datetime.now(datetime.timezone.utc).date().isoformat()!=DAY:
            stop_reason='UTC date changed'; break
        if max(tracked,start_writes)+used_writes+2500>MAX_WRITES:
            stop_reason='80,000 write ceiling'; break
        if used_reads+FINAL_READ_RESERVE>MAX_READS or start_reads+used_reads+FINAL_READ_RESERVE>ACCOUNT_READ_CEILING:
            stop_reason='read safety ceiling'; break
        if offset%200==0:
            if api(dbpath())["result"]["file_size"]>=450_000_000:
                stop_reason="storage safety ceiling"; break
        batch=pending[offset:offset+BATCH]
        statements=[s for key,pairs in batch for s in repair_sql(key,pairs,ids.get(key,[]))]
        # Reserve before writing so crashes cannot silently reset the safety budget.
        reserve=2500
        query("UPDATE catalog_import_budget SET rows_written=rows_written+? WHERE day_utc=?",[str(reserve),DAY])
        old=used_writes
        query("\n".join(statements))
        actual=used_writes-old
        query("UPDATE catalog_import_budget SET rows_written=rows_written-?+? WHERE day_utc=?",[str(reserve),str(actual+2),DAY])
        done+=len(batch)
        if actual>reserve: raise RuntimeError("Unexpectedly large write batch; stopped")
        if done%100==0: print("Processed",done,"measured writes",used_writes,"reads",used_reads,flush=True)
    print("Stop reason:",stop_reason,flush=True)
    after=counts()
    result={"before":before,"after":after,"processed_confirmed_works":done,"pending_at_start":len(matches),"read_rows_this_run":used_reads,"written_rows_this_run":used_writes,"stop_reason":stop_reason}
    Path("author-repair-apply-report.json").write_text(json.dumps(result,indent=2))
    print(json.dumps(result),flush=True)

def selftest():
    works=[("OL1W",b'{"authors":[{"author":{"key":"/authors/OL2A"}},{"author":{"key":"/authors/OL3A"}}]}'),("OL2W",b'{"authors":[{"author":{"key":"/authors/OL4A"}}]}')]
    authors=[("OL2A",b'{"name":"A"}'),("OL3A",b'{"name":"B"}')]
    m,r=match({"OL1W","OL2W","OL3W"},works,authors)
    assert m=={"OL1W":[("OL2A","A"),("OL3A","B")]} and r["unresolved"]==2
    con=sqlite3.connect(":memory:")
    con.executescript("CREATE TABLE works(work_key TEXT PRIMARY KEY,title TEXT); CREATE TABLE authors(author_key TEXT PRIMARY KEY,name TEXT); CREATE TABLE work_authors(work_key TEXT,author_key TEXT,PRIMARY KEY(work_key,author_key)); CREATE VIRTUAL TABLE works_fts USING fts5(work_key UNINDEXED,title,author_names); INSERT INTO works VALUES('OL1W','Title'); INSERT INTO works_fts VALUES('OL1W','Title',''); INSERT INTO authors VALUES('OL2A','Existing Name');")
    for _ in range(2): con.executescript("\n".join(repair_sql("OL1W",m["OL1W"],[1])))
    assert con.execute("SELECT count(*) FROM work_authors").fetchone()==(2,)
    assert con.execute("SELECT author_names FROM works_fts WHERE rowid=1").fetchone()==("Existing Name B",)
    assert con.execute("SELECT count(*) FROM works_fts WHERE works_fts MATCH 'Existing'").fetchone()==(1,)
    print("Exact ID join, missing author rejection, multi-author and idempotent indexed repair tests passed")

if __name__=="__main__":
    p=argparse.ArgumentParser(); p.add_argument("mode",choices=["prepare","apply","selftest"]); args=p.parse_args()
    {"prepare":prepare,"apply":apply,"selftest":selftest}[args.mode]()
