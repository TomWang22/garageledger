"""Inspect public HTML resource references only, no recursive scraping."""
import argparse, urllib.request, urllib.parse, urllib.robotparser, json
from html.parser import HTMLParser
class Links(HTMLParser):
 def __init__(self): super().__init__(); self.resources=[]
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if tag=='script' and a.get('src'): self.resources.append(a['src'])
  if tag=='link' and a.get('rel') in ('modulepreload','preload') and a.get('href'): self.resources.append(a['href'])
def main():
 p=argparse.ArgumentParser();p.add_argument('url',choices=['https://a9garage.pages.dev/','https://a9garage.pages.dev/cars','https://a9garage.pages.dev/evo','https://a9garage.pages.dev/calc']);p.add_argument('--authorized',action='store_true');a=p.parse_args()
 if not a.authorized: p.error('Confirm permission and applicable terms first with --authorized')
 ua='GarageLedgerResearch/0.2'; robot=urllib.robotparser.RobotFileParser('https://a9garage.pages.dev/robots.txt');robot.read()
 if not robot.can_fetch(ua,a.url): raise SystemExit('Robots policy does not allow this request')
 with urllib.request.urlopen(urllib.request.Request(a.url,headers={'User-Agent':ua}),timeout=20) as r:
  if urllib.parse.urlparse(r.url).hostname!='a9garage.pages.dev': raise SystemExit('Unexpected redirect')
  raw=r.read(5_000_001)
 if len(raw)>5_000_000: raise SystemExit('Response too large')
 parser=Links();parser.feed(raw.decode('utf-8',errors='replace'));print(json.dumps({'page':a.url,'resources':sorted(set(urllib.parse.urljoin(a.url,x) for x in parser.resources))},indent=2))
if __name__=='__main__': main()
