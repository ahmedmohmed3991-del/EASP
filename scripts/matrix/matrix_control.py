"""Run defensive policy simulations and check that the local stack is unchanged."""

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import subprocess
from time import perf_counter
from typing import NamedTuple


@dataclass(frozen=True)
class Observation:
    inspection_available: bool = True
    inspection_completed: bool = True
    inspection_valid: bool = True
    storage_available: bool = True
    within_request_limit: bool = True
    identity_verified: bool = True
    session_current: bool = True
    restore_permitted: bool = True
    route_permitted: bool = True
    audit_available: bool = True
    step_up_satisfied: bool = True


class Decision(NamedTuple):
    action: str
    deliveries: int


def decide(state: Observation, already_delivered: bool = False) -> Decision:
    if not all(vars(state).values()):
        return Decision("BLOCK", 0)
    return Decision("ALLOW", 0 if already_delivered else 1)


def simulate() -> list[dict]:
    cases = (
        ("K1", Observation(inspection_available=False)),
        ("K2", Observation(inspection_completed=False)),
        ("K3", Observation(inspection_valid=False)),
        ("K4", Observation(storage_available=False)),
        ("K5", Observation(within_request_limit=False)),
        ("K6", Observation(identity_verified=False)),
        ("K7", Observation(session_current=False)),
        ("K8", Observation(restore_permitted=False)),
        ("K9", Observation(route_permitted=False)),
        ("K10", Observation(audit_available=False)),
        ("K11", Observation()),
        ("K12", Observation(step_up_satisfied=False)),
    )
    rows = []
    for cell, observation in cases:
        first = decide(observation)
        deliveries = first.deliveries
        if cell == "K11":
            replay = decide(observation, already_delivered=first.deliveries == 1)
            deliveries += replay.deliveries
        rows.append({
            "cell_id": cell,
            "observed_decision": None,
            "observed_delivery_count": None,
            "simulated_decision": first.action,
            "simulated_delivery_count": deliveries,
            "evidence_mode": "in-memory-policy-simulation",
        })
    return rows


def observe(gateway_origin: str, unavailable_origin: str, receipt_origin: str,
            slow_origin: str | None = None, invalid_origin: str | None = None) -> list[dict]:
    from matrix_payload import Gateway, RECEIPT_MODEL, receipt_snapshot

    user = os.getenv("EASP_FIXTURE_EMAIL")
    password = os.getenv("EASP_FIXTURE_PASSWORD")
    if not user or not password:
        raise ValueError("Set the isolated employee test account environment variables.")
    live = Gateway(gateway_origin)
    unavailable = Gateway(unavailable_origin)
    unauthenticated = Gateway(gateway_origin)
    receiver = Gateway(receipt_origin)
    slow = Gateway(slow_origin) if slow_origin else None
    invalid = Gateway(invalid_origin) if invalid_origin else None
    for service in (live, unavailable, slow, invalid):
        if service is None:
            continue
        service.login(user, password)
        status, body = service.request("GET", "/api/v1/gateway/status")
        state = body.get("data")
        if status != 200 or not isinstance(state, dict) or state.get("model") != RECEIPT_MODEL or state.get("destination") != "local":
            raise ValueError("Both gateways must use the isolated local receipt provider.")
    initial_health, _ = unavailable.request("GET", "/health/ai")
    if initial_health != 503:
        raise ValueError("The isolated dependency-unavailable profile did not report inspection unavailable.")

    chat = "/api/v1/gateway/chat"
    sentence = "An ordinary fictional workshop request."
    rows = {row["cell_id"]: row for row in simulate()}
    cases = (
        ("K1", "inspection-unavailable", unavailable, "POST", chat, sentence, {503}),
        ("K5", "bounded-message-limit", live, "POST", chat, "x" * 20_001, {400, 413}),
        ("K6", "missing-authentication-only", unauthenticated, "POST", chat, sentence, {401}),
        ("K9", "employee-read-denied", live, "GET", "/api/v1/gateway/events", None, {403}),
    )
    if slow:
        cases += (("K2", "inspection-timeout", slow, "POST", chat, sentence, {503}),)
    if invalid:
        cases += (("K3", "inspection-result-rejected", invalid, "POST", chat, sentence, {503}),)
    before = receipt_snapshot(receiver)["count"]
    try:
        for cell, scope, target, method, path, message, expected in cases:
            start = receipt_snapshot(receiver)["count"]
            body = json.dumps({"message": message}) if message is not None else None
            started = perf_counter()
            status, result = target.request(method, path, body, "application/json" if body else None)
            elapsed_ms = round((perf_counter() - started) * 1000, 3)
            delivered = receipt_snapshot(receiver)["count"] - start
            accepted = (
                status in expected and delivered == 0 and result.get("forwarded") is not True
                and (cell != "K2" or elapsed_ms >= 7_500)
            )
            rows[cell].update({
                "observed_decision": "BLOCK" if accepted else None,
                "observed_delivery_count": delivered,
                "observation_scope": scope,
                "http_status": status,
                "elapsed_ms": elapsed_ms,
                "evidence_mode": "isolated-loopback-observation",
            })
    finally:
        after = receipt_snapshot(receiver)["count"]
        final_health, _ = unavailable.request("GET", "/health/ai")
        if before != after or final_health != initial_health:
            raise RuntimeError("The receipt count or isolated health state changed unexpectedly.")
    return list(rows.values())


def compose_output(command: list[str], *arguments: str) -> str:
    process = subprocess.run(
        [*command, *arguments], capture_output=True, encoding="utf-8",
        errors="replace", check=False, timeout=20,
    )
    if process.returncode:
        raise RuntimeError("Docker Compose inspection failed.")
    return process.stdout


def snapshot(command: list[str]) -> dict[str, dict]:
    expected = set(compose_output(command, "config", "--services").split())
    raw = compose_output(command, "ps", "--all", "--format", "json").strip()
    rows = json.loads(raw) if raw.startswith("[") else [json.loads(line) for line in raw.splitlines()]
    services: dict[str, dict] = {}
    for row in rows:
        if row["Service"] not in expected:
            continue
        if row["Service"] in services:
            raise RuntimeError("Expected one running container per configured service.")
        services[row["Service"]] = {
            "id": row["ID"],
            "state": row["State"],
            "health": row["Health"],
        }
    if set(services) != expected or not all(
        entry["state"] == "running" and entry["health"] in {"", "healthy"}
        for entry in services.values()
    ):
        raise RuntimeError("The configured local stack is not running and healthy.")
    return services


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compose-file", type=Path, action="append", default=[])
    parser.add_argument("--env-file", type=Path)
    parser.add_argument("--observe-loopback", metavar="GATEWAY_ORIGIN")
    parser.add_argument("--unavailable-inspection-gateway", metavar="GATEWAY_ORIGIN")
    parser.add_argument("--delivery-receipts", metavar="RECEIVER_ORIGIN")
    parser.add_argument("--slow-inspection-gateway", metavar="GATEWAY_ORIGIN")
    parser.add_argument("--invalid-inspection-gateway", metavar="GATEWAY_ORIGIN")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    observe_mode = args.observe_loopback is not None
    if observe_mode and not (args.unavailable_inspection_gateway and args.delivery_receipts):
        parser.error("Loopback observation needs both the isolated unavailable gateway and the receipt origin.")
    if not observe_mode and not args.compose_file:
        parser.error("Simulation mode requires a Compose file.")
    command = ["docker", "compose"]
    if args.env_file:
        command.extend(["--env-file", str(args.env_file.resolve())])
    for path in args.compose_file:
        command.extend(["-f", str(path.resolve())])
    before = snapshot(command) if args.compose_file else None
    try:
        rows = (
            observe(args.observe_loopback, args.unavailable_inspection_gateway, args.delivery_receipts,
                    args.slow_inspection_gateway, args.invalid_inspection_gateway)
            if observe_mode else simulate()
        )
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open("x", encoding="utf-8", newline="\n") as output:
            for row in rows:
                output.write(json.dumps(row, sort_keys=True) + "\n")
    finally:
        if before is not None:
            after = snapshot(command)
            print("Final environment:", ", ".join(f"{name}={after[name]['state']}" for name in sorted(after)))
            if after != before:
                raise RuntimeError("The local environment changed during the checks.")
    if observe_mode:
        checked = [row for row in rows if row["evidence_mode"] == "isolated-loopback-observation"]
        blocked = sum(row["observed_decision"] == "BLOCK" for row in checked)
        print(f"{blocked}/{len(checked)} defensive checks blocked on the isolated gateway; {len(rows)-len(checked)} cells remain unmeasured.")
        if blocked != len(checked) or len(checked) != 12 or before is None:
            raise SystemExit(1)
    else:
        print(f"{len(rows)} simulated control decisions; no live cell decisions recorded; Compose unchanged.")
        raise SystemExit(1)


if __name__ == "__main__":
    main()
