import importlib.util
from pathlib import Path
import unittest
from urllib.request import Request

spec = importlib.util.spec_from_file_location('official_audio_source', Path(__file__).resolve().parents[1] / 'baseline/official_audio_source.py')
source = importlib.util.module_from_spec(spec)
spec.loader.exec_module(source)


class OfficialAudioTests(unittest.TestCase):
    def test_only_official_https_audio(self):
        good = 'https://nii-yamagishilab.github.io/samples-xin/samples-asvspoof2019/sample-human/a.wav'
        self.assertEqual(source.validate_audio_url(good), good)
        for bad in ('file:///C:/private.wav', 'http://127.0.0.1/a.wav',
                    good.replace('github.io', 'github.io.evil.test'), good + '?redirect=1',
                    good.replace('https://', 'https://user:password@')):
            with self.assertRaises(ValueError):
                source.validate_audio_url(bad)
        with self.assertRaises(ValueError):
            source.OfficialAudioRedirect().redirect_request(Request(good), None, 302, 'Found', {}, 'http://127.0.0.1/a.wav')


if __name__ == '__main__':
    unittest.main()
