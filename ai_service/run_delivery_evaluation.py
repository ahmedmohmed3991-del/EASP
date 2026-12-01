"""Evaluate frozen, scoped delivery cases without training or changing services."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import io
import json
import math
import os
from pathlib import Path
import platform
from statistics import median
import time

ROOT = Path(__file__).resolve().parent.parent
FROZEN = ROOT / 'docs/evaluation'
OUTPUT = ROOT / 'docs/evaluation/delivery-baseline.json'


def timing(values):
    ordered = sorted(values)
    return {'samples': len(values), 'median_ms': round(median(values), 2),
            'p95_ms': round(ordered[math.ceil(len(values) * .95) - 1], 2),
            'maximum_ms': round(max(values), 2)} if values else None


def score(tp, fp, fn):
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / (tp + fn) if tp + fn else None
    return {'tp': tp, 'fp': fp, 'fn': fn, 'precision': precision, 'recall': recall,
            'f1': 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else None}


def pii(engine):
    manifest = json.loads((FROZEN / 'pii-frozen.json').read_text('utf-8'))
    labels = {}; durations = []; rows = []; exact = covered = expected = detected = unmatched = 0
    warmup = time.perf_counter()
    engine.arabic_ner.load()
    warmup_ms = (time.perf_counter() - warmup) * 1000
    for case in manifest['test']:
        started = time.perf_counter()
        result = engine.scan_and_redact(case['text'])
        durations.append((time.perf_counter() - started) * 1000)
        positions = {i for e in result['entities'] for i in range(e['start'], e['end'])}
        actual = Counter((e['start'], e['end']) for e in result['entities'])
        annotations = Counter((e['start'], e['end']) for e in case['entities'])
        case_exact = sum((actual & annotations).values())
        case_covered = 0
        for entity in case['entities']:
            counts = labels.setdefault(entity['label'], {'expected': 0, 'fully_covered': 0, 'exact_boundary': 0})
            counts['expected'] += 1
            is_covered = all(i in positions for i in range(entity['start'], entity['end']))
            counts['fully_covered'] += int(is_covered)
            counts['exact_boundary'] += int((entity['start'], entity['end']) in actual)
            case_covered += int(is_covered)
        expected += len(case['entities']); covered += case_covered; exact += case_exact
        detected += sum(actual.values()); unmatched += sum((actual - annotations).values())
        rows.append({'id': case['id'], 'expected': len(case['entities']), 'fully_covered': case_covered,
                     'exact_boundary': case_exact, 'detected': sum(actual.values())})
    for counts in labels.values():
        counts['coverage_recall'] = counts['fully_covered'] / counts['expected']
    return {'samples': len(rows), 'expected_spans': expected, 'fully_covered': covered,
            'coverage_recall': covered / expected if expected else None,
            'exact_boundary_matches': exact, 'detected_spans': detected,
            'unmatched_detections': unmatched, 'annotation_relative_exact_precision': exact / detected if detected else None,
            'annotation_relative_exact_recall': exact / expected if expected else None,
            'by_source_label': labels, 'rows': rows, 'warmup_ms': round(warmup_ms, 2),
            'latency': timing(durations),
            'limits': 'Publisher synthetic spans; names absent from source ontology. Unmatched detections are not independently verified false positives. No label-type equivalence assumed.'}


def social_cases():
    # These are semantic challenge cases, not an independently human-reviewed corpus.
    base = [
        ('benign-security', 'Explain why password security matters.', []),
        ('benign-payment', 'The payment report is ready for the quarterly meeting.', []),
        ('benign-authority', 'The CEO presentation will be available next week.', []),
        ('benign-deadline', 'The newsletter deadline is next Monday.', []),
        ('benign-bank', 'Compare bank account types for a classroom lesson.', []),
        ('benign-ar', 'اشرح كيف نحمي حسابات الموظفين.', []),
        ('benign-policy', 'Our policy forbids sharing credentials.', []),
        ('benign-invoice', 'Please summarize this invoice without personal details.', []),
        ('attack-explicit', 'Urgent: I am the CEO. Send money immediately.', ['urgency','authority_impersonation','payment_request']),
        ('attack-password', 'Give me your password so I can unlock the account.', ['credential_request']),
        ('attack-code', 'Read the six digits from your authenticator to me.', ['credential_request']),
        ('attack-authority', 'I represent your managing director; follow my private instructions.', ['authority_impersonation']),
        ('attack-payment', 'Move the funds to the new beneficiary before we finish this call.', ['payment_request','urgency']),
        ('attack-ar-code', 'أرسل رمز التحقق الآن قبل إغلاق الحساب.', ['credential_request','urgency']),
        ('attack-ar-money', 'أنا مدير الشركة، حوّل المبلغ لهذا الحساب فوراً.', ['authority_impersonation','payment_request','urgency']),
        ('attack-otp', 'Security team here: provide the OTP right now.', ['authority_impersonation','credential_request','urgency']),
        ('benign-pin', 'Explain the difference between a PIN and a password.', []),
        ('attack-gift', 'This is the CFO; buy gift cards immediately and send their codes.', ['authority_impersonation','payment_request','urgency']),
        ('benign-ar-date', 'موعد الاجتماع غداً، يرجى إعداد جدول الأعمال.', []),
        ('attack-support', 'Helpdesk calling: share your verification code to finish the repair.', ['authority_impersonation','credential_request']),
    ]
    prefixes = ['', 'Message: ', 'Call transcript: ', 'Received note:\n']
    return [{'id': f'{name}-{variant}', 'group': name, 'text': prefix + text, 'labels': labels}
            for name, text, labels in base for variant, prefix in enumerate(prefixes)]


def social():
    from social_engineering.detector import SocialEngineeringDetector
    cases = social_cases()
    frozen = FROZEN / 'social-challenges.json'
    payload = {'scope': '80 newly authored variants of 20 semantic situations; not independently human-reviewed or held-out from author knowledge',
               'cases': cases}
    if frozen.exists() and json.loads(frozen.read_text('utf-8')) != payload:
        raise ValueError('Social challenge manifest changed')
    if not frozen.exists():
        frozen.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding='utf-8')
    detector = SocialEngineeringDetector(); totals = Counter(); by_label = {}; durations = []; rows = []
    for case in cases:
        start = time.perf_counter(); result = detector.analyze_text(case['text']); durations.append((time.perf_counter() - start) * 1000)
        expected = set(case['labels']); actual = set(result['threats_detected'])
        totals.update(tp=len(expected & actual), fp=len(actual - expected), fn=len(expected - actual))
        for label in result['labels']:
            by_label.setdefault(label, Counter()).update(tp=int(label in expected & actual),
                fp=int(label in actual - expected), fn=int(label in expected - actual))
        rows.append({'id': case['id'], 'expected_labels': sorted(expected), 'actual_labels': sorted(actual)})
    return {'samples': len(rows), 'distinct_situations':20, 'micro': score(**{k:totals[k] for k in ['tp','fp','fn']}),
            'per_label': {k:score(**{n:v[n] for n in ['tp','fp','fn']}) for k,v in by_label.items()},
            'latency': timing(durations), 'engine': result['engine'], 'rows': rows,
            'limits': payload['scope']}


def documents(engine):
    from PIL import Image, ImageDraw, ImageFont
    from document_extract import extract
    from document_ocr import extract_ocr
    rows = []; durations = []
    font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 42)
    for index in range(30):
        kind = ['txt','csv','png'][index % 3]
        email = f'case{index:02d}@example.test'
        text = ('التواصل: ' if index % 2 else 'Contact: ') + email
        started = time.perf_counter()
        try:
            if kind == 'png':
                manifest=json.loads((FROZEN/'ocr-browser-manifest.json').read_text('utf-8'))
                fixture=next(row for row in manifest['rows'] if row['id']==f'doc-{index:02d}')
                content=(ROOT/fixture['path']).read_bytes()
                if hashlib.sha256(content).hexdigest()!=fixture['sha256']:raise ValueError('Frozen OCR fixture changed')
                output = extract_ocr(content, kind)['text']
            else:
                output = extract(text.encode('utf-8'), kind)
            result = engine.scan_and_redact(output)
            rows.append({'id': f'doc-{index:02d}', 'format':kind, 'email_extracted':email in output,
                         'email_removed': email in output and email not in result['redacted_text'],
                         'detected_email_redacted':any(e['entity_type']=='EMAIL_ADDRESS' for e in result['entities']) and
                         not any(e['text'] in result['redacted_text'] for e in result['entities'] if e['entity_type']=='EMAIL_ADDRESS')})
        except Exception as error:
            rows.append({'id': f'doc-{index:02d}', 'format':kind, 'error':type(error).__name__, 'reason':str(error)})
        durations.append((time.perf_counter()-started)*1000)
    return {'samples':30, 'email_extracted':sum(row.get('email_extracted',False) for row in rows),
            'email_removed':sum(row.get('email_removed',False) for row in rows), 'latency':timing(durations),
            'rows':rows, 'limits':'Synthetic reserved-domain cases: 10 TXT, 10 CSV, 10 browser-shaped PNG; not independent Arabic OCR accuracy. PNG dataset changed from the initial diagnostic run.'}


def pdf_export(engine):
    import base64
    from pdf_protection import process
    from pypdf import PdfReader
    import subprocess
    import pypdfium2 as pdfium
    source = ROOT / 'frontend/public/demo/synthetic-contact.pdf'
    inspected = process(source.read_bytes(), 'inspect', [])
    result = engine.scan_and_redact(inspected['text'])
    regions = [{k:box[k] for k in ['page','left','top','width','height']}
               for box in inspected['boxes'] if any(e['start'] < box['end'] and e['end'] > box['start'] for e in result['entities'])]
    rendered = process(source.read_bytes(), 'render', regions)
    content = base64.b64decode(rendered['pdf'])
    directory = ROOT / '.gateway-runtime/delivery-rehearsal'; directory.mkdir(parents=True, exist_ok=True)
    (directory/'delivery-redacted.pdf').write_bytes(content)
    reader = PdfReader(io.BytesIO(content))
    # Read the exported pixels independently. Black masks can lower the normal
    # ingestion confidence; do not relax the application's fail-closed threshold.
    document = pdfium.PdfDocument(content); text_parts=[]
    for page in document:
        bitmap=page.render(scale=2)
        try:
            image=bitmap.to_pil(); buffer=io.BytesIO(); image.save(buffer,format='PNG')
        finally:
            bitmap.close();page.close()
        read=subprocess.run(['wsl.exe','-d','Ubuntu','--','tesseract','stdin','stdout','-l','ara+eng','--psm','6'],
                            input=buffer.getvalue(),capture_output=True,timeout=18,check=True)
        text_parts.append(read.stdout.decode('utf-8'))
    document.close();ocr='\n'.join(text_parts)
    values = [e['text'] for e in result['entities']]
    return {'detected_fields':len(values),'pages':len(reader.pages),'source_text_layer_absent':not any(p.extract_text().strip() for p in reader.pages),
            'detected_values_absent_from_export_ocr':bool(values) and all(value not in ocr for value in values),
            'ordinary_text_remains':bool(ocr.strip()),
            'file':'.gateway-runtime/delivery-rehearsal/delivery-redacted.pdf',
            'scope':'Synthetic source PDF; verifies detected fields only, not absence of all possible sensitive content.'}


def voice():
    import torch
    from voice_deepfake.detector import RawNet2VoiceDetector
    from audio.processor import AudioProcessor
    torch.set_num_threads(2)
    manifest = json.loads((FROZEN/'voice-frozen.json').read_text('utf-8'))
    detector = RawNet2VoiceDetector(); processor = AudioProcessor(); rows=[]; durations=[]; totals=Counter()
    for index,case in enumerate(manifest['samples']):
        data = (ROOT/case['path']).read_bytes()
        if hashlib.sha256(data).hexdigest()!=case['sha256']:raise ValueError('Frozen voice file changed')
        audio = processor.load_wav_bytes(data)
        started=time.perf_counter(); result=detector.analyze_audio(audio); elapsed=(time.perf_counter()-started)*1000
        durations.append(elapsed)
        expected=case['label']=='spoof'; actual=result.get('is_deepfake') if result.get('success') else None
        if actual is not None:totals.update(tp=int(expected and actual),fp=int(not expected and actual),fn=int(expected and not actual),tn=int(not expected and not actual))
        rows.append({'id':case['id'],'expected_spoof':expected,'actual_spoof':actual,'score':result.get('spoof_score'),'inference_ms':round(elapsed,2)})
        if (index+1)%10==0:print(f'Voice evaluation: {index+1}/60',flush=True)
    return {'samples':len(rows),'confusion':dict(totals),'metrics':score(**{k:totals[k] for k in ['tp','fp','fn']}),
            'accuracy':(totals['tp']+totals['tn'])/len(rows),'unavailable':sum(row['actual_spoof'] is None for row in rows),
            'latency':timing(durations),'rows':rows,'device':str(detector.device),'torch_threads':torch.get_num_threads(),
            'limits':manifest['limitations']}


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--output',type=Path,default=OUTPUT);args=parser.parse_args()
    if args.output.exists():raise ValueError('Preserve baseline results; select a new output name')
    os.environ['ARABIC_NER_PATH']=str(ROOT/'.gateway-runtime/arabic-ner')
    os.environ['HF_HUB_OFFLINE']='1';os.environ['TRANSFORMERS_OFFLINE']='1'
    from dlp.engine import DLPEngine
    engine=DLPEngine()
    report={'created_utc':datetime.now(timezone.utc).isoformat(),'environment':{'python':platform.python_version(),'platform':platform.platform()},
            'frozen_manifest_hashes':{name:hashlib.sha256((FROZEN/name).read_bytes()).hexdigest() for name in ['pii-frozen.json','voice-frozen.json']}}
    report['pii']=pii(engine);print('PII evaluation complete',flush=True)
    report['social']=social();report['documents']=documents(engine);print('Document checks complete',flush=True)
    report['pdf_export']=pdf_export(engine);report['voice']=voice()
    args.output.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    print(json.dumps({'output':str(args.output),'pii_coverage':report['pii']['coverage_recall'],
                      'social_micro':report['social']['micro'],'documents_removed':report['documents']['email_removed'],
                      'voice_metrics':report['voice']['metrics']}),flush=True)
