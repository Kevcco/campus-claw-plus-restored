"""Read-only unit conversion service for the isolated classroom MCP network."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math

UNITS = {"mm": 0.001, "cm": 0.01, "m": 1, "km": 1000}
TOOL = {"name": "convert_length", "description": "换算长度：毫米、厘米、米、千米。把数值从原单位换到目标单位。",
        "annotations": {"readOnlyHint": True}, "inputSchema": {
            "type": "object", "additionalProperties": False, "required": ["value", "from", "to"],
            "properties": {"value": {"type": "number"}, "from": {"type": "string", "enum": list(UNITS)},
                           "to": {"type": "string", "enum": list(UNITS)}}}}


class Service(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        if self.path != "/mcp":
            self.send_error(404)
            return
        self.connection.settimeout(4)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 16384:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            method = data["method"]
            if method == "notifications/initialized":
                self.send_response(202)
                self.end_headers()
                return
            if method == "initialize":
                result = {"protocolVersion": "2025-11-25", "capabilities": {"tools": {}},
                          "serverInfo": {"name": "classroom-units", "version": "1.0"}}
            elif method == "tools/list":
                result = {"tools": [TOOL]}
            elif method == "tools/call" and data["params"]["name"] == TOOL["name"]:
                args = data["params"]["arguments"]
                value = args["value"]
                if type(value) not in (int, float) or not math.isfinite(value):
                    raise ValueError
                converted = value * UNITS[args["from"]] / UNITS[args["to"]]
                print("classroom_mcp_call convert_length", flush=True)
                result = {"content": [{"type": "text", "text": f"{value:g} {args['from']} = {converted:g} {args['to']}"}], "isError": False}
            else:
                raise ValueError
            raw = json.dumps({"jsonrpc": "2.0", "id": data["id"], "result": result}, ensure_ascii=False).encode()
        except (ValueError, KeyError, TypeError, OverflowError):
            self.send_error(400)
            return
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8090), Service).serve_forever()
