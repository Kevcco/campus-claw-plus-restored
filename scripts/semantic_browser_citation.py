"""Validate the public flat DOCX citation, before any browser presentation checks."""


def document_citation(item, document_id, source):
    assert isinstance(item, dict) and set(item) == {
        'document_id', 'chunk_id', 'document_version', 'title', 'location', 'quote', 'url'}
    assert item['document_id'] == document_id and item['quote'] == source
    assert isinstance(item['chunk_id'], str) and item['chunk_id'].isdigit()
    assert isinstance(item['title'], str) and item['title'].strip()
    assert item['location'] == {'kind': 'docx_paragraph', 'unit': 1,
                                'char_start': 0, 'char_end': len(source)}
    assert item['document_version'] == 1
    assert item['url'] == '/api/v1/documents/' + document_id
    return item
