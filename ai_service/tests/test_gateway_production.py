import importlib
import os
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient


class ProductionGatewayTests(unittest.TestCase):
    def test_internal_token_is_required_and_real_detection_redacts_synthetic_pii(self):
        with patch.dict(os.environ, {'AI_SERVICE_TOKEN': 'synthetic-service-token-for-integration-test', 'EASP_ENABLE_VOICE': 'false'}):
            service = importlib.import_module('gateway_app')
            service = importlib.reload(service)
            with TestClient(service.app) as client:
                blocked = client.post('/dlp/scan', json={'text': 'Contact customer@example.test'})
                self.assertEqual(blocked.status_code, 403)
                self.assertNotIn('customer@example.test', blocked.text)
                headers = {'X-Service-Token': os.environ['AI_SERVICE_TOKEN']}
                result = client.post('/dlp/scan', json={'text': 'Contact customer@example.test'}, headers=headers)
                self.assertEqual(result.status_code, 200)
                self.assertNotIn('customer@example.test', result.json()['data']['redacted_text'])
                self.assertEqual(client.post('/dlp/scan', json={'text': 'a' * 20001}, headers=headers).status_code, 422)


if __name__ == '__main__': unittest.main()
