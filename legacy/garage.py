"""Local-only garage manager. Python 3.10+, no third-party dependencies."""
import json, sqlite3, pathlib, datetime, math, argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
ROOT=pathlib.Path(__file__).resolve().parent
STATS=('top_speed_mph','acceleration','handling','nitro')
MODES=('Normal','EVO','Overclock','EVO + Overclock')
def now(): return datetime.datetime.now(datetime.timezone.utc).isoformat()
def signature(c): return json.dumps({k:c.get(k) for k in ['star','upgStar','manualRank','oc','evo','noEip']},sort_keys=True)
def parse(d):
    if not isinstance(d,dict) or d.get('a9garage_export')!=1 or not isinstance(d.get('cars'),list): raise ValueError('Unsupported A9Garage export')
    ids=set()
    for c in d['cars']:
        if not isinstance(c,dict) or not isinstance(c.get('carId'),str) or not c['carId'] or c['carId'] in ids or not isinstance(c.get('car'),str) or type(c.get('locked')) is not bool: raise ValueError('Invalid or duplicate car record')
        ids.add(c['carId'])
    return d['cars']
class Garage:
    def __init__(self,path):
        self.path=path
        with self.connect() as c:
            c.executescript('''CREATE TABLE IF NOT EXISTS cars(id TEXT PRIMARY KEY,raw TEXT NOT NULL,active INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS observations(id INTEGER PRIMARY KEY,car_id TEXT NOT NULL,config TEXT NOT NULL,data TEXT NOT NULL,recorded TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS revisions(car_id TEXT PRIMARY KEY, revision INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS imports(id INTEGER PRIMARY KEY, recorded TEXT, raw TEXT);
            CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT);''')
            c.execute('INSERT OR IGNORE INTO revisions SELECT id,0 FROM cars')
    def connect(self):
        c=sqlite3.connect(self.path);c.row_factory=sqlite3.Row;return c
    def ingest(self,d):
        cars=parse(d)
        with self.connect() as c:
            c.execute('BEGIN IMMEDIATE')
            old={r['id']:(json.loads(r['raw']),r['active']) for r in c.execute('SELECT * FROM cars')}
            incoming={r['carId']:r for r in cars}
            for id,(r,active) in old.items():
                if id not in incoming and active: c.execute('UPDATE revisions SET revision=revision+1 WHERE car_id=?',(id,))
            c.execute('UPDATE cars SET active=0')
            for r in cars:
                id=r['carId']; active=int(not r['locked']); prev=old.get(id)
                c.execute('INSERT OR IGNORE INTO revisions VALUES (?,0)',(id,))
                if prev and (signature(prev[0])!=signature(r) or prev[1]!=active): c.execute('UPDATE revisions SET revision=revision+1 WHERE car_id=?',(id,))
                c.execute('INSERT INTO cars VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET raw=excluded.raw,active=excluded.active',(id,json.dumps(r),active))
            c.execute('INSERT INTO imports(recorded,raw) VALUES (?,?)',(now(),json.dumps(d)))
        return self.state()
    def state(self):
        with self.connect() as c:
            rows=c.execute('SELECT cars.*, revisions.revision FROM cars JOIN revisions ON car_id=id ORDER BY json_extract(raw,\'$.car\') COLLATE NOCASE').fetchall()
            allobs={}
            for r in c.execute('SELECT * FROM observations ORDER BY id DESC'):
                d=json.loads(r['data']); mode=d.get('mode','Normal'); allobs.setdefault(r['car_id'],{}).setdefault(mode,dict(data=d,recorded=r['recorded'],config=r['config'],id=r['id']))
            out=[]
            for r in rows:
                if not r['active']:continue
                raw=json.loads(r['raw']); modes={}
                for mode,o in allobs.get(r['id'],{}).items():
                    d=o['data']; fresh=o['config']==signature(raw) and d.get('revision',0)==r['revision']
                    modes[mode]=dict(data=d,recorded=o['recorded'],status=('verified' if d.get('verified',True) else 'draft') if fresh else 'stale',id=o['id'])
                out.append(dict(imported=raw,revision=r['revision'],modes=modes))
            last=c.execute('SELECT recorded,raw FROM imports ORDER BY id DESC LIMIT 1').fetchone()
            return dict(local_schema=2,exported_at=now(),source_exported_at=json.loads(last['raw']).get('exported_at') if last else None,locked_count=sum(json.loads(r['raw']).get('locked',False) for r in rows) if not last else sum(x['locked'] for x in json.loads(last['raw'])['cars']),cars=out)
    def save(self,p):
        mode=p.get('mode'); id=p.get('carId')
        if mode not in MODES: raise ValueError('Invalid mode')
        data={}
        for k in (*STATS,'rank'):
            v=p.get(k)
            if v is None or v=='': data[k]=None;continue
            if isinstance(v,bool):raise ValueError('Invalid number')
            v=float(v)
            if not math.isfinite(v) or v<=0 or (k=='rank' and not v.is_integer()):raise ValueError('Enter positive finite stats and whole rank')
            data[k]=int(v) if k=='rank' else v
        verified=p.get('verified') is True
        if verified and any(v is None for v in data.values()):raise ValueError('All five values required for verification')
        with self.connect() as c:
            c.execute('BEGIN IMMEDIATE')
            r=c.execute('SELECT raw,revision FROM cars JOIN revisions ON car_id=id WHERE id=? AND active=1',(id,)).fetchone()
            if not r or p.get('revision')!=r['revision']:raise ValueError('Car changed; reload before saving')
            data.update(mode=mode,revision=r['revision'],verified=verified,source='manual in-game observation' if verified else 'manual draft',notes=str(p.get('notes',''))[:4000],car_class=p.get('car_class') if p.get('car_class') in ('D','C','B','A','S') else None,build=p.get('build') if p.get('build') in ('Stock','Partial','Max regular','Gold max','Unknown') else 'Unknown')
            c.execute('INSERT INTO observations(car_id,config,data,recorded) VALUES (?,?,?,?)',(id,signature(json.loads(r['raw'])),json.dumps(data),now()))
        return self.state()
    def invalidate(self,p):
        with self.connect() as c:
            c.execute('UPDATE revisions SET revision=revision+1 WHERE car_id=?',(p['carId'],))
        return self.state()
    def history(self,id):
        with self.connect() as c:return [dict(recorded=r['recorded'],data=json.loads(r['data'])) for r in c.execute('SELECT * FROM observations WHERE car_id=? ORDER BY id DESC',(id,))]
    def export(self):
        s=self.state()
        for r in s['cars']:
            r['actual']={m:o['data'] for m,o in r['modes'].items() if o['status']=='verified'}
        return s

def serve(db,port):
    g=Garage(db)
    class Handler(BaseHTTPRequestHandler):
        def reply(self,obj,status=200):
            b=json.dumps(obj,allow_nan=False).encode();self.send_response(status);self.send_header('Content-Type','application/json');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(b)
        def do_GET(self):
            from urllib.parse import parse_qs
            u=urlparse(self.path)
            if u.path=='/':
                self.send_response(200);self.send_header('Content-Type','text/html; charset=utf-8');self.end_headers();self.wfile.write((ROOT/'index.html').read_bytes())
            elif u.path=='/api/state':self.reply(g.state())
            elif u.path=='/api/export':self.reply(g.export())
            elif u.path=='/api/history':self.reply(g.history(parse_qs(u.query).get('id',[''])[0]))
            else:self.reply({'error':'Not found'},404)
        def do_POST(self):
            try:
                if self.headers.get('Origin') not in (None,f'http://127.0.0.1:{port}',f'http://localhost:{port}') or self.headers.get('Content-Type')!='application/json':raise ValueError('Local JSON requests only')
                n=int(self.headers.get('Content-Length','0'))
                if not 0<n<=10_000_000:raise ValueError('Invalid payload size')
                p=json.loads(self.rfile.read(n));fn={'/api/import':g.ingest,'/api/save':g.save,'/api/invalidate':g.invalidate}.get(self.path)
                if not fn:raise ValueError('Unknown endpoint')
                self.reply(fn(p))
            except (ValueError,TypeError,KeyError,sqlite3.Error) as e:self.reply({'error':str(e)},400)
    print(f'Open http://127.0.0.1:{port} — database: {db}',flush=True);ThreadingHTTPServer(('127.0.0.1',port),Handler).serve_forever()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--db',type=pathlib.Path,default=ROOT/'garage.sqlite3');p.add_argument('--port',type=int,default=8765);a=p.parse_args();serve(a.db,a.port)
