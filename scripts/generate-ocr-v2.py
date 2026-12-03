"""Self-authored independent holdout, after the recognizer candidate freeze."""
from pathlib import Path
import argparse
import hashlib
import json
import PIL
from PIL import Image, ImageDraw, ImageFont
import reportlab
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def turn(box, angle):
    x0, y0, x1, y1 = box
    return {0: box, 90: [1-y1, x0, 1-y0, x1], 180: [1-x1, 1-y1, 1-x0, 1-y0], 270: [y0, 1-x1, y1, 1-x0]}[angle]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--font', required=True)
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    root, candidate_path = Path(args.out), Path('docs/contracts/ocr-quality/v2/candidate.json')
    candidate = json.loads(candidate_path.read_text(encoding='utf-8'))
    recipe = candidate['holdout_authoring']
    assert candidate['status'] == 'frozen-evaluation-candidate'
    assert sha(Path(args.font).read_bytes()) == recipe['font_sha256']
    assert not (root/'manifest.json').exists(), 'Never replace a frozen corpus'
    for directory in ['blind', 'development-negative', 'pdf', 'licenses']:
        (root/directory).mkdir(parents=True, exist_ok=True)
    W, H, DPI = recipe['width'], recipe['height'], recipe['dpi']
    chinese_topics = ['调查提纲', '段落组织', '记录格式', '同伴提问', '比较方法', '概念联系', '案例说明', '课堂笔记', '证据选择', '时间安排', '草稿检查', '数据描述', '表格阅读', '观点整理', '理由核对', '活动反思', '资料分类', '表达顺序', '任务分解', '阅读目标', '条件变化', '推论检查', '学习记录', '小组报告', '参考说明']
    english_topics = ['Planning a survey', 'Organizing paragraphs', 'Formatting notes', 'Questions from peers', 'Methods of comparison', 'Connecting ideas', 'Explaining a case', 'Classroom notes', 'Choosing evidence', 'Managing time', 'Checking a draft', 'Describing data', 'Reading a table', 'Organizing viewpoints', 'Checking reasons', 'Reflecting on an activity', 'Classifying sources', 'Ordering an explanation', 'Dividing a task', 'Reading goals', 'Changing a condition', 'Checking an inference', 'Learning records', 'Group reports', 'Explaining a reference']
    chinese_actions = ['逐条说明需要了解的问题，不把尚未得到的回答写成结论。', '说明各段文字之间的联系，检查理由是否出现在相应结论之前。', '统一记录项目的名称，保留每次观察所处的时间和条件。', '先准确复述对方的问题，再说明哪些部分可以从资料中核实。', '选择相同的比较标准，避免在不同例子中临时改变判断条件。', '为概念之间的联系举出例子，并说明例子中可以直接核对的部分。', '按事情发生的顺序说明案例，把事实描述和个人解释分别写清。', '保留课堂讨论中的关键条件，整理笔记时不要省去问题的来源。', '逐项检查证据是否支持当前观点，不用相近的话题替代所需材料。', '记录各项活动的实际用时，分析计划与执行之间出现差异的原因。', '逐段核对草稿中的引用，遇到不一致之处返回原始材料查看。', '先写清数据所表示的对象和单位，再讨论其中可以观察到的变化。', '确认表头与每一列的含义，逐行核对数值和说明是否属于同一项目。', '分别列出不同观点的理由，避免把讨论中尚有争议的部分写成共识。', '检查每条理由使用的前提，补充原文明确给出而草稿遗漏的条件。', '回顾活动中采用的做法，并指出下一次可以进一步核对的问题。', '按照明确的标准分类资料，保留每一份材料原来的标题和位置。', '说明各步骤为什么按当前顺序展开，不仅罗列最后得到的答案。', '把任务分成能够独立核对的小步骤，为每一步明确所需的信息。', '在阅读前写出希望了解的问题，阅读后核对哪些问题仍没有答案。', '选择一个条件发生改变的例子，说明原结论是否仍有足够依据。', '区分直接观察与进一步推论，记录推论所依赖的全部已知条件。', '如实保留尚未完成的练习，说明遇到的困难和下一步核对方法。', '说明各成员实际负责的记录，保留不同观察结果之间的差异。', '重新打开所用资料核对原句，说明引用范围和自己的补充解释。']
    english_actions = ['State the questions the survey is intended to answer, without presenting an unanswered question as a conclusion.', 'Explain the connection between paragraphs and check that the reasons are available before the conclusion using them.', 'Use consistent names for the items being recorded and retain the time and conditions of each observation.', 'Restate a peer\'s question accurately before identifying which parts can be checked against the classroom material.', 'Choose a consistent basis for comparison instead of changing the standard when moving to another example.', 'Give an example of the connection between ideas and identify what can be verified directly in that example.', 'Present the case in the order events occurred and distinguish a description of the facts from a personal explanation.', 'Keep the conditions mentioned during the discussion and preserve the source of the question when organizing notes.', 'Check whether each piece of evidence supports the current claim rather than replacing it with a related topic.', 'Record the time actually used for each activity and explain differences between the plan and its execution.', 'Check each quotation in the draft and return to the original material when the two versions disagree.', 'State the objects and units represented by the data before discussing any pattern that can be observed.', 'Identify the headings and the meaning of each column before checking that the entries belong to the same row.', 'Keep the reasons for different viewpoints separate and do not describe an unresolved disagreement as a shared result.', 'Identify the assumptions used by each reason and restore any condition the original material explicitly provides.', 'Review the method used during the activity and identify a question that can be checked in the next session.', 'Classify the sources using an explicit rule while retaining the title and location of every original document.', 'Explain why the steps appear in their current order rather than merely listing the final answers.', 'Divide the task into steps that can be checked separately and identify the information needed for each step.', 'Write down the reading questions before beginning and identify which ones remain unanswered afterwards.', 'Choose an example in which one condition changes and explain whether the original conclusion remains supported.', 'Distinguish a direct observation from an inference and record the conditions on which the inference depends.', 'Retain unfinished exercises honestly and describe the difficulty and the next check that could resolve it.', 'Identify the records made by each member and preserve any differences between the accounts.', 'Open the source again to verify the original wording and distinguish its scope from your own explanation.']

    def font(size, weight):
        f = ImageFont.truetype(args.font, size); f.set_variation_by_axes([weight]); return f

    def wrap(value, f, chinese):
        units, separator = (list(value), '') if chinese else (value.split(' '), ' ')
        lines, current = [], ''
        for unit in units:
            proposed = current + (separator if current else '') + unit
            if current and f.getlength(proposed) > W-192:
                lines.append(current); current = unit
            else:
                current = proposed
        if current:
            lines.append(current)
        return lines

    records = []
    # No recognized outputs or previous blind input/gold are consulted here.
    for language in ['zh', 'en']:
        for index in range(25):
            chinese = language == 'zh'
            angle = 0 if index < 20 else ([90, 180, 270, 90, 180] if chinese else [270, 90, 180, 270, 90])[index-20]
            group = ('clear_zh' if chinese else 'clear_en') if index < 20 else 'rotated'
            identifier = f'v2-{language}-{index+1:02d}'
            f = font(recipe['body_font_px'][index%3], recipe['font_weights'][index%3])
            heading = font(recipe['heading_font_px'], recipe['heading_weight'])
            im = Image.new('RGB', (W, H), 'white'); draw = ImageDraw.Draw(im)
            lines, boxes, y = [], [], 110
            marker = '原始记录' if chinese else 'observation'

            def put(value, face=f, mark=False):
                nonlocal y
                draw.text((96, y), value, font=face, fill='black')
                if mark and marker in value and not boxes:
                    prefix = value[:value.index(marker)]
                    x = 96+face.getlength(prefix)
                    bounds = draw.textbbox((x, y), marker, font=face)
                    start = sum(len(v)+1 for v in lines)+len(prefix)
                    boxes.append(dict(id=identifier+'-body', text=marker, char_start=start, char_end=start+len(marker), bbox=turn([bounds[0]/W,bounds[1]/H,bounds[2]/W,bounds[3]/H],angle)))
                lines.append(value); y += 64

            topic = chinese_topics[index] if chinese else english_topics[index]
            for value in wrap(('资料核对：' if chinese else 'Document study: ')+topic, heading, chinese):
                put(value, heading)
            y += 28
            paragraphs = [
                '整理原始记录时，先保留材料中的名称、条件和具体位置。'+chinese_actions[index]+'无法直接核实的内容应当作为问题记录，不应补写没有发生的过程。',
                '核对说明：把原文中的信息与自己的推测分开，重新查看所用段落并说明依据。遇到不同的描述，先查明各自使用的条件，再比较它们是否回答同一个问题。',
            ] if chinese else [
                'An observation should be recorded before it is interpreted. '+english_actions[index]+' Keep the title and location of the source with the notes, and leave unresolved points open instead of inventing missing steps.',
                'Checking instructions: separate information in the source from your own prediction. Return to the relevant passage, state the evidence used, and compare the conditions behind different accounts before deciding whether they address the same question.',
            ]
            for paragraph in paragraphs:
                for value in wrap(paragraph, f, chinese):
                    put(value, mark=True)
                y += 28
            columns = ['检查项目', '完成记录', '待复查'] if chinese else ['Check item', 'Recorded', 'Recheck']
            offset = sum(len(v)+1 for v in lines)
            for column, (x, value) in enumerate(zip([96, 650, 1210], columns)):
                draw.text((x,y),value,font=f,fill='black')
                if column == 2:
                    bounds=draw.textbbox((x,y),value,font=f); start=offset+sum(len(v)+7 for v in columns[:column])
                    boxes.append(dict(id=identifier+'-column',text=value,char_start=start,char_end=start+len(value),bbox=turn([bounds[0]/W,bounds[1]/H,bounds[2]/W,bounds[3]/H],angle)))
            lines.append('       '.join(columns)); y += 76
            put('资料名称       所用位置       核对结果' if chinese else 'Source title       Location used       Check result')
            put('原文依据       保留条件       尚存问题' if chinese else 'Source evidence       Conditions       Open questions')
            footer = f'自制课程测试材料，记录编号{index+201}。所有说明均为本项目编写。' if chinese else f'Self-authored classroom test material, record {index+201}. All descriptions were written for this project.'
            y += 24
            for value in wrap(footer, f, chinese):
                put(value)
            assert y < H-96 and len(boxes)==2
            gold='\n'.join(lines)
            for box in boxes:
                assert gold[box['char_start']:box['char_end']]==box['text']
            im=im.rotate(-angle,expand=True)
            suffix='jpg' if (index+(0 if chinese else 1))%2 else 'png'; file=f'blind/{identifier}.{suffix}'
            im.save(root/file,**(dict(quality=92,subsampling=0,optimize=False,dpi=(DPI,DPI)) if suffix=='jpg' else dict(compress_level=9,dpi=(DPI,DPI))))
            raw=(root/file).read_bytes()
            records.append(dict(id=identifier,split='blind',group=group,language=language,file=file,sha256=sha(raw),bytes=len(raw),width=im.width,height=im.height,dpi=DPI,clockwise_rotation=angle,font_weight=recipe['font_weights'][index%3],gold=gold,boxes=boxes,origin='self-authored v2 held-out classroom material'))
    pdfs=[]
    for batch in range(2):
        selected=records[batch*25:(batch+1)*25];file=f'pdf/blind-{batch+1:02d}.pdf'
        c=canvas.Canvas(str(root/file),pageCompression=1,invariant=1)
        for page, record in enumerate(selected,1):
            im=Image.open(root/record['file']).convert('RGB');pw,ph=im.width*72/DPI,im.height*72/DPI
            c.setPageSize((pw,ph));c.drawImage(ImageReader(im),0,0,width=pw,height=ph);c.showPage();record.update(pdf_file=file,pdf_page=page)
        c.save();raw=(root/file).read_bytes();assert len(raw)<=10485760;pdfs.append(dict(file=file,sha256=sha(raw),bytes=len(raw),pages=25,scanned_only=True))
    for index in range(1,11):
        # The old development negatives are reused byte-for-byte. Their text
        # remains frozen in v1; v2 scores only their diagnostic/quality result.
        original=next(Path('document-parser/testdata/ocr-v1/development-negative').glob(f'negative-{index:02d}.*'))
        file='development-negative/'+original.name;raw=original.read_bytes();(root/file).write_bytes(raw)
        im=Image.open(root/file)
        records.append(dict(id=f'negative-{index:02d}',split='development-negative',group='negative',language='mixed',file=file,sha256=sha(raw),bytes=len(raw),width=im.width,height=im.height,gold=None,boxes=[],expected_class='low_quality_or_failed',origin='original frozen v1 development negative; unchanged bytes'))
    license_path=root/'licenses/NotoSansSC-OFL.txt';license_path.write_bytes(Path('document-parser/testdata/ocr-v1/licenses/NotoSansSC-OFL.txt').read_bytes())
    manifest=dict(version=2,purpose='fresh blind evaluation after development-only candidate selection; not exposed to recognizer',candidate_sha256=sha(candidate_path.read_bytes()),authoring=dict(pillow=PIL.__version__,reportlab=reportlab.Version,font_sha256=recipe['font_sha256'],font_license='SIL-OFL-1.1',generator_sha256=sha(Path(__file__).read_bytes())),pages=records,pdfs=pdfs)
    (root/'manifest.json').write_bytes((json.dumps(manifest,ensure_ascii=False,indent=2)+'\n').encode())
    files=[root/'manifest.json',license_path,*sorted((root/'blind').iterdir()),*sorted((root/'development-negative').iterdir()),*sorted((root/'pdf').iterdir())]
    lock={p.relative_to(root).as_posix():sha(p.read_bytes()) for p in files}
    (root/'corpus-lock.json').write_bytes((json.dumps(lock,indent=2)+'\n').encode())
    print(json.dumps(dict(blind=50,negative=10,boxes=100,pdfs=pdfs,lock_sha256=sha((root/'corpus-lock.json').read_bytes()))))


if __name__=='__main__':
    main()
