"""Inspect the current chat message together with the last N saved messages.

A national ID split across two messages is only a value when both are read together:
"الرقم القومي بتاعي ٢٩٠٠١٠" followed by "١١٢٣٤٥٦٧" in the next message. The window is
configurable and every hit is mapped back to the message it came from, so only the
current message is rewritten.
"""

DEFAULT_WINDOW = 3
# Messages are joined without a separator so a value split at the boundary stays one
# token: '٢٩٠٠١٠' followed by '١١٢٣٤٥٦٧' is the same 14-digit value a single message would carry.
SEPARATOR = ''


def inspect_conversation(engine, history, current, window=DEFAULT_WINDOW):
    """Scan the last `window` saved messages with `current` and redact only `current`."""
    if not isinstance(current, str) or not current:
        raise ValueError('A current message is required')
    window = max(0, int(window))
    recent = [message for message in list(history or [])[-window:] if isinstance(message, str) and message] if window else []
    context = SEPARATOR.join(recent)
    combined = f'{context}{SEPARATOR}{current}' if recent else current
    offset = len(combined) - len(current)
    result = engine.scan_and_redact(combined)

    current_spans, context_entities = [], []
    for mapping in result['mappings']:
        entry = {
            'entity_type': mapping['entity_type'],
            'category': mapping['category'],
            'token_id': mapping['token_id'],
            'original_value': mapping['original_value'],
        }
        start, end = mapping['start'], mapping['end']
        if end <= offset:
            context_entities.append({**entry, 'start': start, 'end': end})
        elif start >= offset:
            current_spans.append({**entry, 'start': start - offset, 'end': end - offset})
        else:
            # The value starts in the context and ends in the current message: the part
            # inside the current message is what gets replaced here.
            current_spans.append({**entry, 'start': 0, 'end': end - offset})

    parts, cursor = [], 0
    for span in sorted(current_spans, key=lambda item: item['start']):
        parts.append(current[cursor:span['start']])
        parts.append(span['token_id'])
        cursor = span['end']
    parts.append(current[cursor:])

    return {
        'text': current,
        'redacted_text': ''.join(parts),
        'entities': current_spans,
        'context_entities': context_entities,
        'has_sensitive_data': bool(current_spans),
        'window': window,
        'context_messages': len(recent),
        'inspected_messages': len(recent) + 1,
    }
