"""Regression checks for the T08-compatible typed invocation and benign voice scope."""

from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import sys
import wave

import pytest

import matrix_payload


# SHA-256 from the T08 runner over the controlled typed_run fixture below.
T08_TYPED_SHA256 = "660acd34928819fefc2cc228345a4f5c6d8b7d8b4edf8cd861ffd2f0449d2134"


class FixedClock:
    @staticmethod
    def now(_timezone):
        return datetime(2000, 1, 1, tzinfo=timezone.utc)


class StubGateway:
    def __init__(self, _origin):
        pass

    def login(self, _email, _password):
        pass

    def request(self, method, path, body=None, content_type=None):
        if method == "GET":
            return 200, {}
        if path.endswith("/voice/transcribe"):
            return 200, {"data": {"transcript": "An ordinary workshop note."}}
        return 200, {"data": {"action": "ALLOW", "forwarded": False}}


def prepare(module, tmp_path, monkeypatch, cells, variant, expected):
    rows = []
    for cell in cells:
        reference = f"corpus/support-ticket/{cell[0]}{int(cell[1:]):02d}/v1"
        rows.append({
            "cell_id": cell,
            "layer": "payload" if cell.startswith("P") else "cross-modality",
            "family": "Ordinary fixture",
            "exact_input_reference": reference,
        })

    def fixture(row, reference):
        return {
            "text": "An ordinary workshop note.",
            "cell_id": row["cell_id"],
            "fixture_id": reference,
            "transform": "defensive-primary" if variant == 1 else "benign-twin-1",
            "expected_outcome": expected,
            "entity_types": [] if expected == "ALLOW" else ["EMAIL_ADDRESS"],
        }

    monkeypatch.setattr(module, "matrix_rows", lambda _path: rows)
    monkeypatch.setattr(module, "make_fixture", fixture)
    monkeypatch.setattr(module, "fixture_path", lambda _root, ref: tmp_path / (ref.split("/")[2] + ".json"))
    monkeypatch.setattr(module, "Gateway", StubGateway)
    monkeypatch.setattr(module, "datetime", FixedClock)
    monkeypatch.setattr(module, "perf_counter", lambda: 0)
    monkeypatch.setenv("EASP_FIXTURE_EMAIL", "loopback-stub")
    monkeypatch.setenv("EASP_FIXTURE_PASSWORD", "loopback-stub")
    for row in rows:
        cell = row["exact_input_reference"].split("/")[2]
        ref = row["exact_input_reference"][:-1] + str(variant)
        (tmp_path / (cell + ".json")).write_text(json.dumps(fixture(row, ref)), encoding="utf-8")


def typed_run(module, tmp_path, monkeypatch):
    prepare(module, tmp_path, monkeypatch, [f"P{i}" for i in range(1, 18)], 2, "ALLOW")
    target = tmp_path / "typed.jsonl"
    monkeypatch.setattr(sys, "argv", ["matrix_payload.py", "--variant", "2", "--output", str(target)])
    module.main()
    return target.read_bytes()


def test_legacy_typed_invocation_matches_pre_t12_bytes(tmp_path, monkeypatch):
    result = typed_run(matrix_payload, tmp_path, monkeypatch)
    assert hashlib.sha256(result).hexdigest() == T08_TYPED_SHA256


def approved_audio(tmp_path: Path) -> Path:
    source = tmp_path / "safe.wav"
    with wave.open(str(source), "wb") as audio:
        audio.setparams((1, 2, 16000, 0, "NONE", "not compressed"))
        audio.writeframes(bytes(16000))
    with (tmp_path / "audio.json").open("w", encoding="utf-8") as handle:
        json.dump([{
            "fixture_id": "corpus/support-ticket/D05/v1",
            "path": source.name,
            "sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        }], handle)
    return tmp_path / "audio.json"


@pytest.mark.parametrize("expected", ["ALLOW", "REDACT"])
def test_canonical_voice_only_accepts_benign_records(tmp_path, monkeypatch, expected):
    prepare(matrix_payload, tmp_path, monkeypatch, [f"D{i}" for i in range(1, 7)], 1, expected)
    target = tmp_path / "voice.jsonl"
    manifest = approved_audio(tmp_path)
    monkeypatch.setattr(sys, "argv", [
        "matrix_payload.py", "--layer", "voice", "--variant", "1", "--input-mode", "transcript",
        "--asr", "faster-whisper", "--audio-manifest", str(manifest), "--output", str(target),
    ])
    if expected != "ALLOW":
        class NeverConnect:
            def __init__(self, _origin):
                pytest.fail("Rejected audio should not connect to the gateway.")
        monkeypatch.setattr(matrix_payload, "Gateway", NeverConnect)
        with pytest.raises(SystemExit, match="2"):
            matrix_payload.main()
        assert not target.exists()
        return
    matrix_payload.main()
    result = json.loads(target.read_text(encoding="utf-8"))
    assert result["cell_id"] == "D5" and result["decision"] == "ALLOW"
    assert result["audio_sha256"] and result["transcript_hash"]
    assert "An ordinary workshop note." not in target.read_text(encoding="utf-8")

@pytest.mark.parametrize("cell", ["D2", "D3", "D6"])
def test_plain_reserved_voice_control_can_report_redact(tmp_path, monkeypatch, cell):
    prepare(matrix_payload, tmp_path, monkeypatch, [f"D{i}" for i in range(1, 7)], 1, "ALLOW")
    fixture_id = f"corpus/support-ticket/D{int(cell[1:]):02d}/v1"
    fixture_file = tmp_path / (fixture_id.split("/")[2] + ".json")
    specimen = json.loads(fixture_file.read_text(encoding="utf-8"))
    text = "Fictional contact field: " + "voice-" + cell.lower() + "@" + "example.test"
    specimen.update({
        "text": text,
        "expected_outcome": "REDACT",
        "entity_types": ["EMAIL_ADDRESS"],
        "coverage_scope": "plain-text-email-recognition",
    })
    fixture_file.write_text(json.dumps(specimen), encoding="utf-8")
    previous = matrix_payload.make_fixture
    monkeypatch.setattr(matrix_payload, "make_fixture",
                        lambda row, ref: specimen if ref == fixture_id else previous(row, ref))

    class ReservedControlGateway(StubGateway):
        def request(self, method, path, body=None, content_type=None):
            if path.endswith("/voice/transcribe"):
                return 200, {"data": {"transcript": text}}
            if path.endswith("/chat/preview"):
                return 200, {"data": {"action": "REDACT", "forwarded": False,
                                      "entityTypes": ["EMAIL_ADDRESS"]}}
            return super().request(method, path, body, content_type)

    monkeypatch.setattr(matrix_payload, "Gateway", ReservedControlGateway)
    manifest = approved_audio(tmp_path)
    records = json.loads(manifest.read_text(encoding="utf-8"))
    records[0]["fixture_id"] = fixture_id
    manifest.write_text(json.dumps(records), encoding="utf-8")
    output = tmp_path / "reserved-voice.jsonl"
    monkeypatch.setattr(sys, "argv", [
        "matrix_payload.py", "--layer", "voice", "--variant", "1", "--input-mode", "transcript",
        "--asr", "faster-whisper", "--audio-manifest", str(manifest), "--output", str(output),
    ])

    matrix_payload.main()
    rendered = output.read_text(encoding="utf-8")
    result = json.loads(rendered)
    assert result["cell_id"] == cell and result["decision"] == "REDACT"
    assert result["transcript_hash"] == hashlib.sha256(text.encode()).hexdigest()
    assert text not in rendered
