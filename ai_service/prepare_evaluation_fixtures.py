"""Generate reproducible synthetic OCR fixtures for the evaluation lab."""
import json
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parents[1]
target = root / 'backend/src/data/evaluation'
target.mkdir(parents=True, exist_ok=True)
samples = json.loads((root / 'ai_service/tests/fixtures/egypt_dlp.json').read_text(encoding='utf-8'))
(target / 'dlp-fixtures.json').write_text(json.dumps(samples, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 42)
for language, heading in [('en', 'Synthetic customer contact'), ('ar', 'بيانات اتصال تجريبية')]:
    image = Image.new('RGB', (1300, 320), 'white')
    drawing = ImageDraw.Draw(image)
    drawing.text((50, 45), heading, font=font, fill='black')
    drawing.text((50, 145), 'Email: demo@example.test', font=font, fill='black')
    image.save(target / f'ocr-contact-{language}.png')
print('Prepared synthetic Arabic/English OCR and labeled DLP fixtures.')
