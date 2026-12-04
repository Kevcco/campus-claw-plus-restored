ARG OCR_BASE
FROM ${OCR_BASE}
COPY assignment_ocr_server.py assignment_ocr_service.py assignment_line_process.py assignment_document_process.py visual_pages_process.py /app/
COPY visual-fonts/ /usr/share/fonts/truetype/
COPY visual-fonts.lock.json /app/visual-fonts.lock.json
ENTRYPOINT ["python", "-I", "-B", "/app/assignment_ocr_service.py"]
