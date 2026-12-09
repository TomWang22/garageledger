"""Audit a user-supplied export, without guessing performance."""
import json, sys
from collections import Counter

def audit(doc):
    cars=doc['cars']; active=[c for c in cars if not c['locked']]
    return {'total':len(cars),'unlocked':len(active),'locked':len(cars)-len(active),'unique_ids':len({c['carId'] for c in cars}), 'field_sets':{' '.join(k):v for k,v in Counter(tuple(sorted(c)) for c in cars).items()},'manual_rank':sum(c['manualRank'] is not None for c in active),'evo':sum(c['evo'] for c in active),'no_eip':sum(c['noEip'] for c in active),'zero_upgrade_setting':sum(c['upgStar']==0 for c in active),'equal_star_settings':sum(c['star']==c['upgStar'] for c in active),'review_queue':[{'carId':c['carId'],'name':c['car'],'reasons':[r for r,flag in [('EVO',c['evo']),('manual rank',c['manualRank'] is not None),('no EIP',c['noEip']),('partial setting',c['upgStar']<c['star']),('OC',c['oc'])] if flag]} for c in active]}
if __name__=='__main__': print(json.dumps(audit(json.load(open(sys.argv[1]))),indent=2))
