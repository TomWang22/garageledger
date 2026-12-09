"""Offline inventory of public resource shapes. Never prints headers, query strings, bodies or cookies."""
import json, sys
from urllib.parse import urlsplit
from collections import Counter
from pathlib import Path

def inspect(doc):
    rows=Counter()
    for entry in doc['log']['entries']:
        u=urlsplit(entry['request']['url'])
        if u.scheme!='https' or u.hostname!='a9garage.pages.dev': continue
        # Report only resource classes, not potentially sensitive path parameters.
        mime=entry.get('response',{}).get('content',{}).get('mimeType','').split(';')[0]
        kind='javascript' if 'javascript' in mime or u.path.endswith('.js') else 'json' if 'json' in mime or u.path.endswith('.json') else 'html' if 'html' in mime else 'other'
        rows[(kind,entry.get('response',{}).get('status'))]+=1
    return [{'kind':k,'status':s,'count':n} for (k,s),n in sorted(rows.items(),key=str)]
if __name__=='__main__': print(json.dumps(inspect(json.loads(Path(sys.argv[1]).read_text())),indent=2))
