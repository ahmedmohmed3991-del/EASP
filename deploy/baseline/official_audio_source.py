"""Restrict downloaded demonstration audio and every redirect to its publisher."""
import urllib.request
from urllib.parse import urlsplit


def validate_audio_url(url):
    parts = urlsplit(url)
    if (parts.scheme != 'https' or parts.hostname != 'nii-yamagishilab.github.io'
            or parts.username or parts.password or parts.port not in (None, 443)
            or not parts.path.startswith('/samples-xin/samples-asvspoof2019/')
            or not parts.path.endswith('.wav') or parts.query or parts.fragment
            or any(character in url for character in ('\\', '\r', '\n', '\t'))):
        raise ValueError('Audio URL must belong to the official sample collection')
    return url


class OfficialAudioRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        validate_audio_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def open_audio(url):
    return urllib.request.build_opener(OfficialAudioRedirect()).open(validate_audio_url(url), timeout=30)
