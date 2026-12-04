"""Development-only exact cosine/RRF kernel. No model, gold or environment IO."""
from array import array
from hashlib import sha256
import math
import sys
import semantic_evaluation as ev


def decode_vector(raw):
    ev.require(isinstance(raw,bytes) and len(raw)==16384,'vector byte length differs')
    values=array('f');values.frombytes(raw)
    if sys.byteorder!='little':values.byteswap()
    ev.require(all(math.isfinite(v) for v in values),'nonfinite vector')
    norm=math.sqrt(math.fsum(v*v for v in values))
    ev.require(abs(norm-1)<0.0001,'vector norm differs')
    return values


def load_vectors(plan,proof,raw):
    items=[(batch['role'],item) for batch in plan['batches'] for item in batch['items']]
    ev.require(plan['cohort']=='development' and len(items)==358,'only complete development inputs allowed')
    ev.require(proof['success'] is True and proof['cohort']=='development' and len(proof['batches'])==90 and all(b['success'] is True for b in proof['batches']),'incomplete native development run')
    ev.require(len(raw)==len(items)*16384 and sha256(raw).hexdigest()==proof['vectors_sha256'],'native vectors digest differs')
    ev.require(len(proof['vectors'])==len(items),'native vector count differs')
    result={}
    for index,((role,item),reference) in enumerate(zip(items,proof['vectors'],strict=True)):
        key=item['key'];offset=index*16384
        ev.require(key not in result and reference['key']==key and reference['role']==role and reference['offset']==offset and reference['bytes']==16384,'native vector source differs')
        ev.require(item['input_sha256']==reference['input_sha256'],'native input digest differs')
        part=raw[offset:offset+16384]
        ev.require(sha256(part).hexdigest()==reference['vector_sha256'],'native vector digest differs')
        result[key]=decode_vector(part)
    return result


def rank(query,chunks,vectors,query_vector):
    ev.require(len(chunks)>=10 and len(query_vector)==4096,'insufficient development candidates')
    order={c['key']:number for number,c in enumerate(chunks)}
    ev.require(len(order)==len(chunks),'duplicate source reference')
    keyword=[c['key'] for c in chunks if query in c['quote']][:100]
    scores=[]
    for c in chunks:
        vector=vectors[c['key']]
        ev.require(len(vector)==4096,'vector dimensions differ')
        cosine=math.fsum(a*b for a,b in zip(vector,query_vector,strict=True))
        ev.require(math.isfinite(cosine),'cosine invalid')
        scores.append((c['key'],cosine))
    scores.sort(key=lambda item:(-item[1],order[item[0]]))
    return dict(keyword=keyword,vector=scores[:100],order=order)


def select_hits(ranking,mode,cosine,gap):
    ev.require(mode in ('keyword','vector','hybrid'),'ranking mode invalid')
    ev.require(type(cosine) in (float,int) and math.isfinite(cosine) and type(gap) in (float,int) and math.isfinite(gap),'threshold invalid')
    keyword=ranking['keyword'];vector=ranking['vector']
    eligible=vector[0][1]>=cosine and vector[0][1]-vector[9][1]>=gap
    if mode=='keyword':return keyword[:10]
    if mode=='vector':return [key for key,_ in vector[:10]] if eligible else []
    merged={key:1/(60+number) for number,key in enumerate(keyword,1)}
    if eligible:
        for number,(key,_) in enumerate(vector,1):merged[key]=merged.get(key,0)+1/(60+number)
    return sorted(merged,key=lambda key:(-merged[key],ranking['order'][key]))[:10]


def ranking_result(bundle,corpus,rankings,mode,cosine,gap):
    ev.require(bundle['cohort']=='development','formal questions cannot select thresholds')
    rows=[]
    for question in bundle['questions']:
        keys=select_hits(rankings[question['id']],mode,cosine,gap)
        rows.append(dict(question_id=question['id'],status='ok' if keys else 'no_sources',
                         hits=[dict(chunk_key=key,quote=corpus['chunks'][key]['quote']) for key in keys]))
    return dict(format_version=1,question_set_id=bundle['id'],question_set_sha256=ev.validate_questions(bundle,corpus),
                corpus_archive_sha256=corpus['archive_sha256'],mode=mode,rows=rows)
