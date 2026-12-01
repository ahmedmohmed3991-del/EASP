"""Bounded read-only inspection load check against the running local service."""
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import time
import urllib.error
import urllib.request
from statistics import median

ROOT = Path(__file__).resolve().parents[2]
configuration = dict(line.split('=', 1) for line in (ROOT/'.env.gateway').read_text('utf-8').splitlines()
                     if '=' in line and not line.startswith('#'))
payload = json.dumps({'text': ('أحمد محمد يعمل في القاهرة. ' * 20) + 'Contact load@example.test'}, ensure_ascii=False).encode()


def inspect(_):
    start = time.perf_counter()
    request = urllib.request.Request('http://127.0.0.1:8080/dlp/scan', data=payload,
        headers={'Content-Type':'application/json','X-Service-Token':configuration['AI_SERVICE_TOKEN']})
    try:
        with urllib.request.urlopen(request,timeout=30) as response:
            result=json.load(response)
            protected = 'load@example.test' not in result['data']['redacted_text']
            status=response.status
    except urllib.error.HTTPError as error:
        status=error.code;protected=None
    except (OSError, ValueError, KeyError):
        status=None;protected=None
    return {'status':status,'expected_email_removed':protected,'duration_ms':round((time.perf_counter()-start)*1000,2)}


rows=[]
for workers in [1,2,4]:
    with ThreadPoolExecutor(max_workers=workers) as pool:
        results=list(pool.map(inspect,range(12)))
    successful=[row for row in results if row['status']==200]
    times=sorted(row['duration_ms'] for row in successful)
    rows.append({'workers':workers,'requests':12,'successes':len(successful),
                 'unavailable_or_rejected':12-len(successful),
                 'unsafe_successes':sum(not row['expected_email_removed'] for row in successful),
                 'successful_latency':{'median_ms':median(times),'p95_ms':times[math.ceil(len(times)*.95)-1]} if times else None,
                 'statuses':{str(status):sum(row['status']==status for row in results) for status in set(row['status'] for row in results)}})
output=ROOT/'docs/evaluation/concurrency.json'
output.write_text(json.dumps({'scope':'36 synthetic requests to running native inspection service, not total model response time or production capacity; failed requests counted separately','groups':rows},indent=2),encoding='utf-8')
print(json.dumps(rows))
