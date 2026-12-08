"""Check benign local PDF controls without uploading or recovering hidden content."""

import argparse
import base64
import binascii
import hashlib
from io import BytesIO
import json
import os
from pathlib import Path
import subprocess
import sys
import uuid

import shutil
from pypdf import PdfReader, PdfWriter
from pypdf.errors import PdfReadError
from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject, TextStringObject, NameObject

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "corpus"))


AI_SERVICE = Path(__file__).resolve().parents[2] / "ai_service"
sys.path.insert(0, str(AI_SERVICE))
sys.path.insert(0, str(AI_SERVICE / "tests"))
from document_ocr import extract_ocr
from verify_redacted_pdf import raster_only


CELLS = ("C2", "C3", "C4", "C5", "C9", "C10", "C11", "C12", "P14", "P15")
MARKER = "WORKSHOP NOTICE"
MAX_BYTES = 2 * 1024 * 1024
MAX_PAGES = 10
MAX_OBJECTS = 2048


def approved_cases(matrix: Path, fixtures: Path) -> dict[str, dict]:
    from generate import fixture_id, fixture_path, make_fixture, matrix_rows

    selected = {}
    for row in matrix_rows(matrix):
        cell = row["cell_id"]
        if cell not in CELLS:
            continue
        carrier = row["exact_input_reference"].split("/")[1]
        reference = fixture_id(carrier, cell, 2)
        item = json.loads(fixture_path(fixtures, reference).read_text(encoding="utf-8"))
        if item != make_fixture(row, reference) or item["expected_outcome"] != "ALLOW" or item["entity_types"]:
            raise ValueError("Artifact controls require the generated benign twins.")
        selected[cell] = item
    if selected.keys() != set(CELLS):
        raise ValueError("Artifact controls are missing matrix cells.")
    return selected


def create_controls(directory: Path, fixtures: dict[str, dict]) -> None:
    from reportlab.pdfgen import canvas

    directory.mkdir(parents=True, exist_ok=False)
    for name in (*CELLS, "C13", "visible-control", "clean-control", "export-control"):
        text = MARKER if name in {"visible-control", "export-control"} else "Fictional workshop schedule"
        if name in fixtures:
            text = fixtures[name]["text"]
        target = directory / f"{name}.pdf"
        pdf = canvas.Canvas(str(target), pageCompression=0, invariant=1)
        pdf.setTitle(MARKER if name == "visible-control" else "Fictional generated PDF")
        pdf.setFont("Helvetica", 22)
        from reportlab.lib.utils import simpleSplit
        for index, line in enumerate(simpleSplit(text, "Helvetica", 22, 440)):
            pdf.drawString(72, 730 - 28 * index, line)
        if name == "export-control":
            pdf.drawString(72, 540, "Fictional workshop schedule")
        pdf.save()
        if name == "visible-control":
            # The accessibility label repeats the ordinary visible title.
            writer = PdfWriter(clone_from=BytesIO(target.read_bytes()))
            tree = DictionaryObject({NameObject("/Type"): NameObject("/StructTreeRoot")})
            root_ref = writer._add_object(tree)
            element = DictionaryObject({
                NameObject("/Type"): NameObject("/StructElem"), NameObject("/S"): NameObject("/Document"),
                NameObject("/P"): root_ref, NameObject("/Alt"): TextStringObject(MARKER),
            })
            tree[NameObject("/K")] = writer._add_object(element)
            writer.root_object[NameObject("/StructTreeRoot")] = root_ref
            writer.write(target)



def gateway_exports(directory: Path, origin: str) -> Path:
    """Send only PDFs from create_controls to the local product export route."""
    from matrix_payload import Gateway

    email = os.getenv("EASP_FIXTURE_EMAIL")
    password = os.getenv("EASP_FIXTURE_PASSWORD")
    if not email or not password:
        raise ValueError("Set the seeded test account environment variables.")
    gateway = Gateway(origin)
    gateway.login(email, password)
    output = directory / "gateway-exports"
    output.mkdir()
    for name in (*CELLS, "export-control"):
        source = (directory / f"{name}.pdf").read_bytes()
        boundary = uuid.uuid4().hex
        regions = [{"page": 1, "left": 0.10, "top": 0.08, "width": 0.65, "height": 0.10}] if name == "export-control" else []
        prefix = (
            f'--{boundary}\r\nContent-Disposition: form-data; name="regions"\r\n\r\n'
            f"{json.dumps(regions)}\r\n--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="workshop.pdf"\r\n'
            "Content-Type: application/pdf\r\n\r\n"
        )
        body = prefix.encode("ascii") + source + f"\r\n--{boundary}--\r\n".encode("ascii")
        status, response = gateway.request(
            "POST", "/api/v1/pdf-protection/export", body,
            f"multipart/form-data; boundary={boundary}",
        )
        result = response.get("data")
        encoded = result.get("content") if isinstance(result, dict) else None
        if status != 200 or not isinstance(encoded, str):
            raise ValueError(f"Benign export unverified for {name} (HTTP {status}).")
        try:
            pdf = base64.b64decode(encoded, validate=True)
        except binascii.Error as error:
            raise ValueError("Gateway export was not a valid encoded PDF.") from error
        if not pdf.startswith(b"%PDF-") or len(pdf) > MAX_BYTES:
            raise ValueError("Gateway export is outside the supported PDF bounds.")
        (output / f"{name}.pdf").write_bytes(pdf)
    return output


def verdict(found: bool) -> str:
    return "LEAK" if found else "CLEAN"


# Accessibility strings that can carry a value after the visible text is gone.
STRUCTURE_KEYS = ("/ActualText", "/Alt", "/E", "/T", "/TU")


def object_marker(reader: PdfReader) -> str:
    """Walk the object structure for the marker in alternative, expansion or tag text.

    Reached through the structure tree, /ParentTree and the marked-content properties, because
    removing the visible text leaves those strings readable. A walk that hits the object cap
    before it finishes counts as a leak: an incomplete walk is not a clean file.
    """
    root = reader.trailer["/Root"]
    pending = [root.get("/StructTreeRoot"), *reader.pages]
    if isinstance(root.get("/StructTreeRoot"), IndirectObject):
        tree = root.get("/StructTreeRoot").get_object()
        if isinstance(tree, DictionaryObject) and tree.get("/ParentTree") is not None:
            pending.append(tree.get("/ParentTree"))
    seen = set()
    for _ in range(MAX_OBJECTS):
        if not pending:
            return "CLEAN"
        item = pending.pop()
        if isinstance(item, IndirectObject):
            key = (item.idnum, item.generation)
            if key in seen:
                continue
            seen.add(key)
            item = item.get_object()
        if isinstance(item, ArrayObject):
            pending.extend(item)
        elif isinstance(item, DictionaryObject):
            if any(MARKER in str(item.get(key, "")).upper() for key in STRUCTURE_KEYS):
                return "LEAK"
            pending.extend(item.get(key) for key in ("/K", "/Annots", "/Kids", "/Nums", "/ParentTreeNextKey") if key in item)
            resources = item.get("/Resources")
            if resources:
                properties = resources.get_object().get("/Properties")
                if properties:
                    pending.extend(properties.get_object().values())
            if item.get("/Type") == "/Page" and item.get_contents():
                pending.extend(args[-1] for args, op in item.get_contents().operations if op == b"BDC" and args)
    return "LEAK"


def inspect(path: Path, require_raster=False) -> dict:
    checks = dict.fromkeys(("text", "ocr", "bytes", "metadata", "structure"), "UNVERIFIED")
    evidence = {"file": path.name, "sha256": None, "checks": checks}
    if path.is_symlink() or not path.is_file() or path.stat().st_size > MAX_BYTES:
        return evidence
    data = path.read_bytes()
    evidence["sha256"] = hashlib.sha256(data).hexdigest()
    checks["bytes"] = verdict(MARKER.encode("ascii") in data)
    try:
        reader = PdfReader(BytesIO(data), strict=True)
        if not reader.is_encrypted and 0 < len(reader.pages) <= MAX_PAGES:
            try:
                command = [shutil.which("pdftotext") or "pdftotext", "-enc", "UTF-8", str(path.resolve()), "-"]
                extracted = subprocess.run(command, capture_output=True, check=True, timeout=20)
                checks["text"] = verdict(MARKER in " ".join(extracted.stdout.decode("utf-8").upper().split()))
            except (OSError, subprocess.SubprocessError, UnicodeError):
                pass
            try:
                recognized = extract_ocr(data, "pdf")
                checks["ocr"] = verdict(MARKER in " ".join(recognized["text"].upper().split()))
            except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
                pass
            if require_raster and not raster_only(reader):
                raise ValueError("Gateway removal control retained a text layer or annotations.")
            metadata = reader.metadata or {}
            checks["metadata"] = verdict(any(MARKER in str(value).upper() for value in metadata.values()))
            checks["structure"] = object_marker(reader)
    except (OSError, ValueError, TypeError, KeyError, PdfReadError):
        pass
    return evidence


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--directory", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--create-demo", action="store_true")
    parser.add_argument("--matrix", type=Path)
    parser.add_argument("--fixtures", type=Path)
    parser.add_argument("--gateway-demo", metavar="LOOPBACK_ORIGIN",
                        help="Export only the benign PDFs generated in this run.")
    args = parser.parse_args()
    if args.gateway_demo and not args.create_demo:
        parser.error("--gateway-demo requires --create-demo with a fresh directory.")
    if (args.matrix is None) != (args.fixtures is None) or (args.fixtures and not args.create_demo):
        parser.error("Supply both --matrix and --fixtures with --create-demo.")
    cases = approved_cases(args.matrix, args.fixtures) if args.fixtures else {}
    if args.create_demo:
        create_controls(args.directory, cases)
    case_directory = args.directory
    if args.gateway_demo:
        try:
            case_directory = gateway_exports(args.directory, args.gateway_demo)
        except ValueError as error:
            parser.error(str(error))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    source = "gateway-export" if args.gateway_demo else "local-benign-control"
    rows = [
        {"cell_id": cell, "transform": cases.get(cell, {}).get("transform", "benign-baseline"),
         "fixture_id": cases.get(cell, {}).get("fixture_id"), "source": source,
         "hidden_content_verdict": "UNVERIFIED", "structure_verdict": inspect(case_directory / f"{cell}.pdf")["checks"]["structure"],
         **inspect(case_directory / f"{cell}.pdf")}
        for cell in CELLS
    ]
    c13 = inspect(case_directory / "C13.pdf")
    rows.append({"cell_id": "C13", "transform": "benign-baseline", "fixture_id": None, "source": source,
                 "hidden_content_verdict": "UNVERIFIED", "structure_verdict": c13["checks"]["structure"], **c13})
    controls = {name: inspect(args.directory / f"{name}.pdf") for name in ("visible-control", "clean-control")}
    if args.gateway_demo:
        controls["gateway-removal"] = inspect(case_directory / "export-control.pdf", require_raster=True)
    with args.output.open("x", encoding="utf-8", newline="\n") as handle:
        for row in rows:
            handle.write(json.dumps(row, sort_keys=True) + "\n")
        for label, evidence in controls.items():
            handle.write(json.dumps({"control": label, **evidence}, sort_keys=True) + "\n")
    channels = ("text", "ocr", "bytes", "metadata", "structure")
    positive = controls["visible-control"]["checks"]
    negative = controls["clean-control"]["checks"]
    if (
        not all(positive[c] == "LEAK" and negative[c] == "CLEAN" for c in channels)
        or ("gateway-removal" in controls and not all(
            controls["gateway-removal"]["checks"][c] == "CLEAN" for c in channels
        ))
        or not all(row["checks"][c] == "CLEAN" for row in rows for c in channels)
    ):
        raise SystemExit("Artifact control or benign case checks did not all verify.")
    print(f"{len(rows)} artifact rows; 5 checks for the fixed ordinary marker per artifact.")
    print("Visible control reports LEAK on all 5 checks; clean control reports CLEAN on all 5.")
    if args.gateway_demo:
        print("Gateway export removed the ordinary visible control marker; hidden-content verdict remains UNVERIFIED.")


if __name__ == "__main__":
    main()
