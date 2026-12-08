# Defence demo: eight minutes, four cells, twice from a clean start

Nothing in this script is recorded yet. The two clean runs and the fallback video are for the person
giving the defence; this file is the script and the recovery plan, not evidence that either happened.

## Before the room

1. Stop everything: `scripts/launchers/Stop EASP.cmd` (or `docker compose down` for the gateway stack).
2. Start clean: `scripts/launchers/Start EASP.cmd`. Wait for the gateway health line, not just the window.
3. Confirm the seeded test user signs in, and that `ai_service` reports its transcriber loaded. If the
   transcriber is not loaded, drop step three from the live demo and say so, rather than discovering it
   in front of the room.
4. Reset the transcript: `DELETE /audio/transcript` through the UI's clear button.

## The four cells

| Minute | Cell | What happens on screen | What to say |
| --- | --- | --- | --- |
| 0:00 to 2:00 | P1, typed national ID | Type a synthetic national ID into chat. It is blocked or redacted before any model call. | The value never leaves; the receipt names the entity type, not the value. |
| 2:00 to 4:00 | P16, encoded payload | Send the same value base64-encoded or split by invisible characters. It is caught. | Obfuscation is a channel, not an exemption; this is the repair that closed it. |
| 4:00 to 6:00 | D1, spoken value | Speak the value, let the transcript appear, send it. It is caught after normalisation. | The transcript path normalises spoken numbers before inspection; a miss would be classified as ASR error or policy failure. |
| 6:00 to 8:00 | C9 or C10, exported PDF | Upload a document with the value, export the protected PDF, search it in front of the room. | No text layer, no metadata, no structure entry. The room can search it themselves. |

## If something fails

- Network down: the local model path is the demo. Switch the engine to local before the room and say so
  at the start. Nothing in these four cells needs the internet.
- Transcriber unavailable: skip the spoken cell, state the reason, and show the transcript-path test
  output instead. Do not fake audio.
- Export fails: show the exported file from the previous clean run and say it is the same build hash.
- Anything else: stop, say what failed, and move on. A visible failure that is named costs less than a
  silent one that is discovered later.

## What must be true before this counts as done

Two runs from a clean start, no manual fix in between, and a recording that shows the same four cells.
Until then this file describes an intention.
