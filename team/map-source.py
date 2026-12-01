"""Regenerate a navigable onboarding inventory from the current source tree."""
from pathlib import Path
import re
ROOT = Path(__file__).resolve().parents[1]

def main():
    lines = ['# Screen and function map', '', 'Generated from current source. Read the linked source for field validation and permissions. Relative links open actual implementation.', '',
             '| Screen | API groups used directly | Components / imported helpers |', '|---|---|---|']
    for file in sorted((ROOT/'frontend/src/pages').glob('*.jsx')):
        source = file.read_text(encoding='utf-8')
        apis = sorted(set(re.findall(r'\b(\w+Api)\.', source)))
        components = sorted(set(re.findall(r"from ['\"]([^'\"]+)['\"]", source)))
        components = [item for item in components if item.startswith('.')]
        lines.append(f'| [{file.stem}](../{file.relative_to(ROOT).as_posix()}) | {", ".join(apis) or "See child components"} | {", ".join(components)} |')
    lines += ['', '## Entry points', '', '- [App, navigation and roles](../frontend/src/App.jsx)',
              '- [All API methods and request bodies](../frontend/src/services/apiClient.js)',
              '- [Security response validation](../frontend/src/services/securityContract.js)',
              '- [Theme variables and layout](../frontend/src/styles.css)',
              '- [Backend route mounts](../backend/src/server.js)',
              '- [AI response contract](../backend/src/services/aiContract.js)',
              '- [DLP gateway endpoints](../ai_service/gateway_app.py)', '',
              '## Main workflows', '',
              'Chat: NuvoraAiPage → conversation/gateway API → gatewayService → DLP + policy + provider → output DLP → UI.',
              'Prompt scan: PromptScannerPage → securityApi → routes/security.js → AI transport + policy → validated security response.',
              'Voice: VoiceDeepfakePage → securityApi.analyzeCall → Python /audio/analyze → detector + transcript + DLP/social → AudioAnalysisResults.',
              'Documents: NuvoraAiPage/DocumentDlpPage → gateway document endpoint → extraction + DLP; PDF export uses pdfApi/PdfRedaction.',
              'Incidents: IncidentDeskPage/IncidentTimeline → incidentApi → owner/role checks + models + incidentOperations.',
              '', 'Child components may make additional API calls. This inventory is navigation assistance, not a replacement for reading handlers.']
    (ROOT/'team/feature-map.md').write_text('\n'.join(lines)+'\n', encoding='utf-8')
    routes = ['# API source inventory', '', 'Paths below are router-relative. Prefixes are mounted in [server.js](../backend/src/server.js). Arrays and dynamically generated routes must be read in source. Request/response examples and validations are in each handler and apiClient.js.', '', '| Method | Router path | Source |', '|---|---|---|']
    for file in sorted((ROOT/'backend/src/routes').glob('*.js')):
        for line_no, line in enumerate(file.read_text(encoding='utf-8').splitlines(),1):
            match = re.search(r"router\.(get|post|put|patch|delete)\((\[[^\]]+\]|'[^']+'|\"[^\"]+\")",line)
            if match:
                routes.append(f'| {match[1].upper()} | `{match[2]}` | [{file.name}:{line_no}](../{file.relative_to(ROOT).as_posix()}#L{line_no}) |')
    routes += ['', '## Contract ownership', '',
               'Frontend/Backend: frontend/src/services/apiClient.js and securityContract.js.',
               'Backend/AI: backend/src/services/aiContract.js and aiServiceClient.js.',
               'DLP spans refer to original Python code-point offsets; preserve the Node conversion/validation logic for emoji and Arabic.',
               'Audio scores are probabilities in [0,1]; voice_deepfake.success and model_loaded must be true for a real successful pipeline response. Missing model is an error, never a fabricated score.']
    (ROOT/'team/api-routes.md').write_text('\n'.join(routes)+'\n', encoding='utf-8')

if __name__ == '__main__': main()
