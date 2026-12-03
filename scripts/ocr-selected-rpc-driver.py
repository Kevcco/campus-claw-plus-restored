"""Owned integration fixture only; not a production configuration consumer."""
import os
from ocr_v2_server import SelectedOCRServer

with SelectedOCRServer(('0.0.0.0', 8092), os.environ.get('DOCUMENT_PARSER_TOKEN')) as server:
    server.serve_forever(poll_interval=.2)
