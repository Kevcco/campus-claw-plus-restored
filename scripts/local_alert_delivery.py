"""Bounded delivery to a loopback drill receiver, with durable operator receipts."""
import http.client
import json
import os
import secrets
import tempfile
import time
from pathlib import Path


def write_receipt(path, record):
    with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=path.parent, delete=False) as out:
        json.dump(record, out, ensure_ascii=False, indent=2)
        out.flush()
        os.fsync(out.fileno())
    os.replace(out.name, path)


def deliver(message, receiver_port, directory, *, sleep=time.sleep):
    """Return the receipt after acknowledgement or exhaustion of three retries."""
    directory = Path(directory)
    directory.mkdir(exist_ok=True, parents=True)
    event_id = secrets.token_hex(16)
    path = directory / (event_id + '.json')
    receipt = {'id': event_id, 'message': message, 'attempts': [], 'status': 'pending'}
    write_receipt(path, receipt)
    for delay in (0, 1, 2, 4):
        if delay:
            sleep(delay)
        port = receiver_port()
        attempt = {'delay_seconds': delay, 'time_utc_epoch': time.time()}
        if port is None:
            attempt['result'] = 'not_configured'
        else:
            connection = http.client.HTTPConnection('127.0.0.1', port, timeout=3)
            try:
                connection.request('POST', '/events', json.dumps(message),
                                   {'Content-Type': 'application/json', 'Idempotency-Key': event_id})
                status = connection.getresponse().status
                attempt.update(http_status=status, result='acknowledged' if status == 204 else 'rejected')
            except (OSError, http.client.HTTPException):
                attempt['result'] = 'unavailable'
            finally:
                connection.close()
        receipt['attempts'].append(attempt)
        if attempt['result'] == 'acknowledged':
            receipt['status'] = 'delivered'
        elif delay == 4:
            receipt.update(status='manual_action_required', handoff={
                'assigned_role': '当周值班负责人',
                'action': '核对本机接收端配置、监听状态和接收记录，按事件编号确认后人工处置。',
                'automatic_retries_remaining': 0})
        write_receipt(path, receipt)
        if receipt['status'] == 'delivered':
            break
    return receipt
