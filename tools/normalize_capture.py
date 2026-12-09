"""Convert captured public reference tables only. Never infer owned stats."""
import json,re,sys, pathlib, argparse
from urllib.parse import urlparse

def normalize(d):
    u=urlparse(d['source_url']); m=re.fullmatch(r'/car/([a-z0-9-]+)/?',u.path)
    if u.scheme!='https' or u.netloc!='a9garage.pages.dev' or not m: raise ValueError('Invalid source')
    identities=[re.fullmatch(r'([DCBAS])\s+(.+)',h) for h in d['headings']]; identities=[x for x in identities if x]
    if len(identities)!=1: raise ValueError('Unrecognized identity heading')
    cl,name=identities[0].groups(); pairs=[]
    for t in d['tables']:
        if t and [s.lower() for s in t[0]]==['stat','stock','max']: pairs.append(t)
    if len(pairs)!=1: raise ValueError('Expected exactly one stock/max table')
    keys={'top speed (km/h)':'top_speed_kmh','top speed (mph)':'top_speed_mph','acceleration':'acceleration','handling':'handling','nitro':'nitro'}
    stock={}; maximum={}
    for row in pairs[0][1:]:
        if len(row)!=3 or row[0].lower() not in keys: raise ValueError('Unexpected row')
        k=keys[row[0].lower()]
        if k in stock: raise ValueError('Duplicate metric')
        for target,val in [(stock,row[1]),(maximum,row[2])]:
            if not re.fullmatch(r'\d+(\.\d+)?',val) or float(val)<=0: raise ValueError('Invalid number')
            target[k]=float(val)
    if len(stock)!=4 or len(set(stock)&{'top_speed_kmh','top_speed_mph'})!=1 or not {'acceleration','handling','nitro'}<=set(stock): raise ValueError('Incomplete table')
    # Max stars/rank only when explicitly available in a captured heading.
    matches=[re.search(r'stock vs ([1-6])-star max \(rank (\d+)\s*→\s*(\d+)\)',h,re.I) for h in d['headings']]; matches=[x for x in matches if x]
    stars=None
    if len(matches)==1: stars=int(matches[0][1]);stock['rank']=int(matches[0][2]);maximum['rank']=int(matches[0][3])
    return {'car_id':m[1],'name':name,'class':cl,'max_stars':stars,'stock_stats':stock,'max_stats':maximum,'source_url':d['source_url'],'captured_at':d['captured_at'],'upgrade_costs':[],'evo_parts':[]}

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('folder');p.add_argument('--version',required=True);a=p.parse_args();cars=[normalize(json.loads(f.read_text())) for f in sorted(pathlib.Path(a.folder).glob('*-reference.json'))];
    if not cars or len({c['car_id'] for c in cars})!=len(cars): raise SystemExit('Empty or duplicate catalog')
    print(json.dumps({'provider':'a9garage','version':a.version,'source_url':'https://a9garage.pages.dev/cars','reuse_authorized':False,'cars':cars},indent=2))
