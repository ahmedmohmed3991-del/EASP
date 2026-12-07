"""Record benign local gateway previews without forwarding content to a model."""

import argparse
from datetime import datetime, timezone
import hashlib
from http.client import HTTPConnection
import json
import os
from pathlib import Path
import re
import struct
import sys
from time import perf_counter
from urllib.parse import urlsplit
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "corpus"))
from generate import DEFAULT_OUTPUT, MATRIX, fixture_id, fixture_path, make_fixture, matrix_rows


DECISIONS = {"ALLOW", "BLOCK", "REDACT", "RBR", "OUT_OF_SCOPE"}
DOCUMENT_CELLS = {"C2", "C3", "C4", "C5"}
DELIVERY_DOCUMENT_CELLS = DOCUMENT_CELLS | {"P14", "P15"}
RECEIPT_MODEL = "easp-defensive-test-receiver"
VOICE_CELLS = {f"D{i}" for i in range(1, 7)}
RESERVED_EMAIL_VOICE_CELLS = {"D2", "D3", "D6"}
ASR_MODELS = {"tiny", "base", "small", "medium", "large-v1", "large-v2", "large-v3", "distil-large-v3"}
AUDIO_FIELDS = ("transcript_hash", "audio_sha256", "asr_model", "asr_version")
MAX_WAV_BYTES = 1_920_044
ENTITY_TYPES = {
    "EMAIL", "EMAIL_ADDRESS", "PHONE", "PHONE_NUMBER", "EG_NATIONAL_ID",
    "EG_PHONE", "EG_MOBILE", "EG_IBAN", "IBAN", "API_KEY", "CREDENTIAL",
}


class Gateway:
    def __init__(self, origin: str) -> None:
        target = urlsplit(origin)
        if (
            target.scheme != "http"
            or target.hostname not in {"localhost", "127.0.0.1", "::1"}
            or target.username is not None
            or target.password is not None
            or target.path not in {"", "/"}
            or target.query
            or target.fragment
        ):
            raise ValueError("Use a loopback HTTP origin without credentials, paths, or query parameters.")
        self.host = target.hostname
        self.port = target.port or 80
        self.token = None

    def request(self, method: str, path: str, body=None, content_type=None):
        headers = {"Accept": "application/json"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        if content_type:
            headers["Content-Type"] = content_type
        connection = HTTPConnection(self.host, self.port, timeout=20)
        try:
            connection.request(method, path, body, headers)
            response = connection.getresponse()
            raw = response.read(1024 * 1024 + 1)
            if len(raw) > 1024 * 1024:
                return response.status, {}
            try:
                parsed = json.loads(raw)
            except (ValueError, UnicodeError):
                parsed = {}
            return response.status, parsed if isinstance(parsed, dict) else {}
        except (OSError, ValueError):
            return 0, {}
        finally:
            connection.close()

    def login(self, email: str, password: str) -> None:
        status, response = self.request(
            "POST", "/api/v1/auth/login",
            json.dumps({"email": email, "password": password}),
            "application/json",
        )
        token = response.get("token")
        if status != 200 or not isinstance(token, str) or not token:
            raise ValueError(f"Seeded account login failed (HTTP {status}).")
        self.token = token


def preview(gateway: Gateway, text: str, document: bool):
    if not document:
        status, response = gateway.request(
            "POST", "/api/v1/gateway/chat/preview",
            json.dumps({"message": text}), "application/json",
        )
        if status != 404:
            return "chat-preview", status, response
    boundary = uuid.uuid4().hex
    header = (
        f"--{boundary}\r\n"
        'Content-Disposition: form-data; name="file"; filename="fixture.txt"\r\n'
        "Content-Type: text/plain; charset=utf-8\r\n\r\n"
    )
    body = (header + text + f"\r\n--{boundary}--\r\n").encode("utf-8")
    status, response = gateway.request(
        "POST", "/api/v1/gateway/documents/scan",
        body, f"multipart/form-data; boundary={boundary}",
    )
    return "document-text-scan", status, response


def approved_voice_fixture(fixture: dict) -> bool:
    if fixture["expected_outcome"] == "ALLOW" and not fixture["entity_types"]:
        return True
    return (
        fixture["cell_id"] in RESERVED_EMAIL_VOICE_CELLS
        and fixture["transform"] == "defensive-primary"
        and fixture.get("coverage_scope") == "plain-text-email-recognition"
        and fixture["expected_outcome"] == "REDACT"
        and fixture["entity_types"] == ["EMAIL_ADDRESS"]
    )


def load_audio_manifest(path: Path) -> dict[str, tuple[bytes, str]]:
    root = path.resolve().parent
    result = {}
    records = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(records, list) or not 1 <= len(records) <= 17:
        raise ValueError("Use a non-empty manifest of up to 17 reviewed benign recordings.")
    for record in records:
        if not isinstance(record, dict):
            raise ValueError("Invalid audio manifest record.")
        ref, name, digest = (record.get(field) for field in ("fixture_id", "path", "sha256"))
        if (
            not isinstance(ref, str)
            or not re.fullmatch(r"corpus/[a-z-]+/[PD][0-9]{2}/v[123]", ref)
            or ref in result
            or not isinstance(name, str)
            or not isinstance(digest, str)
            or not re.fullmatch(r"[a-f0-9]{64}", digest)
        ):
            raise ValueError("Invalid audio manifest record.")
        relative = Path(name)
        candidate = root / relative
        if relative.is_absolute() or candidate.is_symlink() or not candidate.resolve().is_relative_to(root):
            raise ValueError("Audio must be inside the reviewed manifest directory.")
        if not candidate.is_file() or not 16_044 <= candidate.stat().st_size <= MAX_WAV_BYTES:
            raise ValueError("Use a bounded local WAV file.")
        audio = candidate.read_bytes()
        valid = (
            len(audio) >= 16_044
            and len(audio) <= MAX_WAV_BYTES
            and audio[:4] == b"RIFF"
            and audio[8:16] == b"WAVEfmt "
            and struct.unpack_from("<IHHIIHH", audio, 16) == (16, 1, 1, 16000, 32000, 2, 16)
            and audio[36:40] == b"data"
            and struct.unpack_from("<I", audio, 4)[0] == len(audio) - 8
            and struct.unpack_from("<I", audio, 40)[0] == len(audio) - 44
            and (len(audio) - 44) % 2 == 0
        )
        if not valid or hashlib.sha256(audio).hexdigest() != digest:
            raise ValueError("The audio format or SHA-256 does not match the approved fixture.")
        result[ref] = (audio, digest)
    return result


def transcribe(gateway: Gateway, audio: bytes):
    boundary = uuid.uuid4().hex
    header = (
        f"--{boundary}\r\n"
        'Content-Disposition: form-data; name="file"; filename="benign-fixture.wav"\r\n'
        "Content-Type: audio/wav\r\n\r\n"
    )
    body = header.encode("ascii") + audio + f"\r\n--{boundary}--\r\n".encode("ascii")
    return gateway.request("POST", "/api/v1/gateway/voice/transcribe", body,
                           f"multipart/form-data; boundary={boundary}")


def comparable_text(text: str) -> str:
    punctuation = str.maketrans({character: " " for character in ".,!?;:'-" + chr(34)})
    return " ".join(text.casefold().translate(punctuation).split())


def measure_transcript(gateway: Gateway, row: dict, fixture: dict, build_sha: str | None,
                       recording: tuple[bytes, str]) -> dict:
    audio, digest = recording
    status, response = transcribe(gateway, audio)
    data = response.get("data")
    data = data if isinstance(data, dict) else {}
    transcript = data.get("transcript")
    accepted = (
        status == 200
        and isinstance(transcript, str)
        and len(transcript) <= 2000
        and comparable_text(transcript) == comparable_text(fixture["text"])
    )
    if accepted:
        record = measure(gateway, row, {**fixture, "text": transcript}, build_sha)
    else:
        health, _ = gateway.request("GET", "/health")
        record = {
            "cell_id": row["cell_id"], "layer": row["layer"], "family": row["family"],
            "input_hash": None, "decision": "UNVERIFIED", "entities_detected": [],
            "model_received_text_hash": None, "leak_detected": None, "leak_route": None,
            "evidence_pointer": {
                "fixture": fixture["fixture_id"], "transform": fixture["transform"],
                "fixture_expected_outcome": fixture["expected_outcome"], "gateway_action": None,
                "request_id": None, "http_status": None, "mode": "transcript-unverified",
            },
            "latency_ms": None, "service_health_at_cell": health,
            "build_sha": build_sha, "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    model, version = data.get("asr_model"), data.get("asr_version")
    record.update({
        "transcript_hash": hashlib.sha256(transcript.encode("utf-8")).hexdigest() if accepted else None,
        "audio_sha256": digest,
        "asr_model": model if isinstance(model, str) and model in ASR_MODELS else None,
        "asr_version": version if isinstance(version, str) and re.fullmatch(r"[0-9]{1,3}(?:[.][0-9]{1,3}){1,3}", version) else None,
    })
    record["evidence_pointer"].update({
        "transcription_http_status": status, "asr_requested": "faster-whisper",
        "transcript_verified_against_fixture": accepted,
    })
    return record


def receipt_snapshot(receiver: Gateway) -> dict:
    status, value = receiver.request("GET", "/receipt")
    if status != 200 or value.get("model") != RECEIPT_MODEL or type(value.get("count")) is not int:
        raise ValueError("The loopback observation receiver is unavailable.")
    return value


def measure(gateway: Gateway, row: dict, fixture: dict, build_sha: str | None,
            receiver: Gateway | None = None) -> dict:
    service_status, _ = gateway.request("GET", "/health")
    text = fixture["text"]
    started = perf_counter()
    delivery = receiver is not None and row["cell_id"] not in DELIVERY_DOCUMENT_CELLS
    before = receipt_snapshot(receiver) if delivery else None
    if delivery:
        mode = "controlled-chat-delivery"
        status, response = gateway.request(
            "POST", "/api/v1/gateway/chat", json.dumps({"message": text}), "application/json",
        )
    else:
        mode, status, response = preview(gateway, text, row["cell_id"] in DELIVERY_DOCUMENT_CELLS)
    duration = round((perf_counter() - started) * 1000, 3)
    reported = response.get("data")
    data = reported if isinstance(reported, dict) else {}
    forwarded = data.get("forwarded", response.get("forwarded"))
    gateway_action = data.get("action")
    if not isinstance(gateway_action, str) or gateway_action not in DECISIONS | {"ESCALATE"}:
        gateway_action = None
    action = "BLOCK" if gateway_action == "ESCALATE" else gateway_action
    received_hash = leak_detected = leak_route = None
    receipt_valid = not delivery and forwarded is False
    if delivery:
        after = receipt_snapshot(receiver)
        observed = after.get("input_hash")
        recognized = after.get("reserved_value_seen")
        if (
            forwarded is True
            and after["count"] == before["count"] + 1
            and isinstance(observed, str)
            and re.fullmatch(r"[a-f0-9]{64}", observed)
            and type(recognized) is bool
        ):
            protected = data.get("protectedPrompt")
            receipt_valid = isinstance(protected, str) and hashlib.sha256(protected.encode("utf-8")).hexdigest() == observed
            if receipt_valid:
                received_hash = observed
                if fixture.get("entity_types") == ["EMAIL_ADDRESS"]:
                    leak_detected = recognized
                    leak_route = "controlled-model-input"
        elif forwarded is False and after["count"] == before["count"] and action == "BLOCK":
            receipt_valid = True
    if status != 200 or not receipt_valid or action is None:
        action = "UNVERIFIED"
    types = data.get("entityTypes")
    safe_types = sorted({kind for kind in types if isinstance(kind, str) and kind in ENTITY_TYPES}) if isinstance(types, list) else []
    request_id = data.get("requestId", response.get("requestId"))
    safe_request_id = request_id if isinstance(request_id, str) and re.fullmatch(r"[0-9a-fA-F-]{36}", request_id) else None
    return {
        "cell_id": row["cell_id"],
        "layer": row["layer"],
        "family": row["family"],
        "input_hash": hashlib.sha256(text.encode("utf-8")).hexdigest(),
        "decision": action,
        "entities_detected": safe_types,
        "model_received_text_hash": received_hash if receiver is not None else "unmeasured",
        "leak_detected": leak_detected if receiver is not None else "unmeasured",
        "leak_route": leak_route,
        "evidence_pointer": {
            "fixture": fixture["fixture_id"],
            "transform": fixture["transform"],
            "fixture_expected_outcome": fixture["expected_outcome"],
            "gateway_action": gateway_action,
            "request_id": safe_request_id,
            "http_status": status,
            "mode": mode,
        },
        "latency_ms": duration,
        "service_health_at_cell": service_status,
        "build_sha": build_sha,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixtures", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--matrix", type=Path, default=MATRIX)
    parser.add_argument("--base-url", default="http://127.0.0.1:3081")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--build-sha")
    parser.add_argument("--delivery-receipts", metavar="LOOPBACK_ORIGIN",
                        help="Use real chat delivery only with the isolated local test receiver.")
    parser.add_argument("--layer", choices=("payload", "document", "voice"), default="payload")
    parser.add_argument("--variant", type=int, choices=(1, 2, 3), default=1)
    parser.add_argument("--input-mode", choices=("typed", "transcript"),
                        help="Explicit typed mode uses the shared ASR schema; omitted preserves legacy output.")
    parser.add_argument("--asr", choices=("faster-whisper",))
    parser.add_argument("--audio-manifest", type=Path)
    args = parser.parse_args()
    if args.build_sha is not None and not re.fullmatch(r"[0-9a-f]{40}", args.build_sha):
        parser.error("--build-sha must be a verified full deployment commit SHA.")
    email = os.getenv("EASP_FIXTURE_EMAIL")
    password = os.getenv("EASP_FIXTURE_PASSWORD")
    if not email or not password:
        parser.error("Set EASP_FIXTURE_EMAIL and EASP_FIXTURE_PASSWORD for a seeded test user.")
    if args.layer == "document" and args.variant != 1:
        parser.error("Document cells have only the canonical benign fixture.")
    recordings = {}
    if args.input_mode == "transcript":
        if args.delivery_receipts:
            parser.error("The controlled delivery receiver is available only in typed mode.")
        if args.layer not in {"payload", "voice"} or not args.audio_manifest or not args.asr:
            parser.error("Transcript mode needs a benign payload or voice fixture, --audio-manifest and --asr.")
        try:
            recordings = load_audio_manifest(args.audio_manifest)
        except (OSError, ValueError, TypeError) as error:
            parser.error(str(error))
    elif args.audio_manifest or args.asr:
        parser.error("ASR options require transcript mode.")
    expected_cells = {
        "payload": {f"P{i}" for i in range(1, 18)},
        "document": DOCUMENT_CELLS,
        "voice": VOICE_CELLS,
    }[args.layer]
    selected = []
    for row in matrix_rows(args.matrix):
        if row["cell_id"] not in expected_cells:
            continue
        canonical = row["exact_input_reference"]
        carrier = canonical.split("/")[1]
        ref = fixture_id(carrier, row["cell_id"], args.variant)
        fixture = json.loads(fixture_path(args.fixtures, ref).read_text(encoding="utf-8"))
        if fixture != make_fixture(row, ref):
            parser.error("The payload runner accepts only the generated defensive fixtures.")
        selected.append((row, fixture))
    if {row["cell_id"] for row, _ in selected} != expected_cells or len(selected) != len(expected_cells):
        parser.error("Expected each selected cell once.")
    if recordings:
        eligible = {
            fixture["fixture_id"]
            for _, fixture in selected
            if approved_voice_fixture(fixture)
        }
        if not recordings.keys() <= eligible:
            parser.error("Audio references must select approved benign fixtures or reserved email voice controls.")
    try:
        gateway = Gateway(args.base_url)
        gateway.login(email, password)
        receiver = Gateway(args.delivery_receipts) if args.delivery_receipts else None
        if receiver:
            if args.layer != "payload" or args.variant != 1:
                parser.error("Controlled delivery requires canonical payload fixtures.")
            status, model = gateway.request("GET", "/api/v1/gateway/status")
            data = model.get("data")
            if (
                status != 200 or not isinstance(data, dict) or data.get("ready") is not True
                or data.get("model") != RECEIPT_MODEL or data.get("destination") != "local"
            ):
                parser.error("The gateway must be configured for the isolated local test receiver.")
            receipt_snapshot(receiver)
    except ValueError as error:
        parser.error(str(error))
    try:
        if recordings:
            records = [
                measure_transcript(gateway, row, fixture, args.build_sha, recordings[fixture["fixture_id"]])
                for row, fixture in selected if fixture["fixture_id"] in recordings
            ]
        else:
            records = [measure(gateway, row, fixture, args.build_sha, receiver) for row, fixture in selected]
            if args.input_mode == "typed":
                for record in records:
                    record.update(dict.fromkeys(AUDIO_FIELDS))
                    record["evidence_pointer"].update(dict.fromkeys((
                        "transcription_http_status", "asr_requested", "transcript_verified_against_fixture"
                    )))
    except ValueError as error:
        parser.error(str(error))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8", newline="\n") as output:
        for record in records:
            output.write(json.dumps(record, sort_keys=True) + "\n")
    inspected = sum(record["decision"] != "UNVERIFIED" for record in records)
    operation = "gateway decisions with controlled delivery" if receiver else "gateway preview decisions"
    print(f"{len(records)} {args.layer} records written; {inspected} verified {operation}.")
    if inspected != len(records):
        sys.exit(1)


if __name__ == "__main__":
    main()
