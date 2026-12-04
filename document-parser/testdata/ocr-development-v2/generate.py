"""Fresh development inputs only; never overwrite the original v1 corpus."""
from pathlib import Path
import hashlib
import json
import PIL
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent
FONT = Path('output/04-document-parsing-2026-11-13/output/fixture-fonts/NotoSansSC.ttf')
FONT_SHA = 'a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da'
assert hashlib.sha256(FONT.read_bytes()).hexdigest() == FONT_SHA
assert not (ROOT / 'manifest.json').exists(), 'Frozen development inputs cannot be overwritten'
W, H = 1200, 1600
subjects = ['课堂讨论', '实验记录', '阅读比较', '图表说明', '资料引用', '问题分解', '小组观察', '条件分析', '推理顺序', '复习计划']
topics = ['Class discussion', 'Experiment notes', 'Comparing readings', 'Explaining a chart', 'Citing a source', 'Breaking down a question', 'Group observations', 'Checking conditions', 'Ordering an argument', 'Planning a review']
chinese = [
    '请先写出本次讨论的问题，再分别记录自己的想法和同学提出的不同意见。整理时保留原来的条件，区分观察到的事实与尚未验证的解释。',
    '记录实验开始前的准备步骤，并说明每一步实际观察到的变化。重复操作时使用相同的记录顺序，遇到缺失数据时标明原因，不猜测没有测得的数值。',
    '阅读两段课堂材料，分别找出各自的中心意思。比较时先列出共同点，再说明差异来自哪些具体句子；无法从原文判断的部分需要保留问题。',
    '说明图表中的横轴和纵轴各表示什么，并写清单位。选择两个位置进行比较，描述变化方向；作出结论前检查是否忽略了图中明确给出的限制。',
    '引用资料时记录标题和所用页码，把自己的说明与原文引用区分开来。重新打开资料核对关键句，避免把另一份材料的结论写到当前出处下面。',
    '把较大的问题拆分成几个可以核对的小问题，为每一步标明需要的信息。先完成已经具备条件的部分，缺少依据时说明还需要寻找哪些材料。',
    '小组成员独立记录观察结果，再对照记录讨论相同点和不同点。保留出现差异的原始描述，说明记录时间与环境，不用多数人的意见替代实际证据。',
    '分析结论成立所需的条件，并选择一个条件发生变化的例子进行讨论。解释变化带来的影响，区分已经验证的结果与下一次活动需要检验的猜想。',
    '按照推理的先后顺序整理笔记，说明每一步使用了哪条已知信息。发现前后矛盾时回到原始材料检查，不因为最后答案相同就省略中间的理由。',
    '制定可以执行的复习计划，分别安排阅读、练习和核对的时间。完成后记录遇到的问题，再根据实际情况调整下一次安排；没有完成的部分如实标注。',
]
english = [
    'Write down the question before starting the discussion. Keep your own explanation separate from a classmate\'s suggestion. When the group compares its notes, identify the observation supporting each claim and keep any unresolved question visible.',
    'Record the preparation steps before beginning the experiment. Describe what was actually observed after each step. Use the same order when repeating the activity. If a measurement is missing, state the reason instead of inventing a value.',
    'Read both classroom passages and identify the main point of each one. List their similarities before describing their differences. Support each comparison with a specific sentence, and keep a question open when neither passage provides enough evidence.',
    'Explain what the horizontal and vertical axes represent, including their units. Compare two marked positions and describe the direction of change. Before drawing a conclusion, check the limitations written alongside the chart.',
    'When citing a classroom source, record its title and the page used. Distinguish a quotation from your own explanation. Open the source again to verify the key sentence and avoid attaching another document\'s conclusion to the current reference.',
    'Break a large question into smaller questions that can be checked. Identify the information required for each step. Complete the parts supported by available evidence, and describe what additional material is needed for the remaining parts.',
    'Each group member should make an independent observation before comparing notes. Preserve the original descriptions when accounts differ. Record the time and conditions, and use evidence rather than a majority vote to explain the difference.',
    'Identify the conditions needed for a conclusion to hold. Discuss an example in which one condition changes. Explain its possible effect while keeping a tested result separate from a prediction that still needs another observation.',
    'Arrange the argument in the order in which its steps depend on one another. State the information used at each step. When two notes disagree, return to the source instead of skipping the reasoning merely because the final answers look similar.',
    'Make a review plan with separate time for reading, practice, and checking. Record the questions that remain after the session. Adjust the next plan using what actually happened, and mark unfinished work accurately rather than reporting it as complete.',
]


def font(size, weight):
    result = ImageFont.truetype(str(FONT), size)
    result.set_variation_by_axes([weight])
    return result


def wrap(text, f, maximum, chinese_text):
    units = list(text) if chinese_text else text.split(' ')
    separator = '' if chinese_text else ' '
    result, line = [], ''
    for unit in units:
        candidate = line + (separator if line else '') + unit
        if line and f.getlength(candidate) > maximum:
            result.append(line); line = unit
        else:
            line = candidate
    if line:
        result.append(line)
    return result


def rotated_box(box, angle):
    x0, y0, x1, y1 = box
    if angle == 90:
        return [1-y1, x0, 1-y0, x1]
    if angle == 180:
        return [1-x1, 1-y1, 1-x0, 1-y0]
    if angle == 270:
        return [y0, 1-x1, y1, 1-x0]
    return box


(ROOT / 'inputs').mkdir(exist_ok=True)
pages = []
for language in ['zh', 'en']:
    for index in range(10):
        chinese_text = language == 'zh'
        identifier = f'expanded-{language}-{index+1:02d}'
        weight = [350, 400, 500][index % 3]
        angle = [0, 0, 0, 90, 0, 180, 0, 270, 0, 0][index]
        normal, heading = font(28 if chinese_text else 26, weight), font(36, weight)
        image = Image.new('RGB', (W, H), 'white')
        draw = ImageDraw.Draw(image)
        lines, boxes, y = [], [], 72

        def line(value, f=normal):
            global y
            draw.text((60, y), value, font=f, fill='black')
            lines.append(value); y += 48

        line((f'拓展开发资料：{subjects[index]}' if chinese_text else f'Development reading: {topics[index]}'), heading)
        y += 28
        for value in wrap(chinese[index] if chinese_text else english[index], normal, 1080, chinese_text):
            line(value)
        y += 32
        for value in wrap('说明要求：保留原文，给出依据，标明尚未完成的核对。' if chinese_text else 'Instructions: preserve the source, give reasons, and identify any check that remains unfinished.', normal, 1080, chinese_text):
            line(value)
        y += 32
        cells = ['检查项目', '已记录', '待复核'] if chinese_text else ['Check item', 'Complete', 'Review']
        offset = sum(len(v) + 1 for v in lines)
        joined = '       '.join(cells)
        for column, (x, value) in enumerate(zip([60, 450, 850], cells)):
            draw.text((x, y), value, font=normal, fill='black')
            if column:
                bounds = draw.textbbox((x, y), value, font=normal)
                start = offset + sum(len(v)+7 for v in cells[:column])
                box = [bounds[0]/W, bounds[1]/H, bounds[2]/W, bounds[3]/H]
                boxes.append(dict(id=f'{identifier}-box{column}', text=value, char_start=start, char_end=start+len(value), bbox=rotated_box(box, angle)))
        lines.append(joined); y += 64
        line('资料出处       原文页码       核对日期' if chinese_text else 'Reference       Source page       Date checked')
        line(f'自制拓展开发资料，记录编号{index+101}。不参与正式盲测。' if chinese_text else f'Self-authored development material, record {index+101}. Excluded from formal blind evaluation.')
        assert y < H - 72
        gold = '\n'.join(lines)
        for box in boxes:
            assert gold[box['char_start']:box['char_end']] == box['text']
        image = image.rotate(-angle, expand=True)
        suffix = 'jpg' if index % 2 else 'png'
        relative = f'inputs/{identifier}.{suffix}'
        image.save(ROOT / relative, **({'quality': 92, 'subsampling': 0} if suffix == 'jpg' else {}))
        raw = (ROOT / relative).read_bytes()
        pages.append(dict(id=identifier, split='development-positive', group='expanded-development', language=language,
                          file=relative, sha256=hashlib.sha256(raw).hexdigest(), bytes=len(raw),
                          width=image.width, height=image.height, clockwise_rotation=angle,
                          font_weight=weight, gold=gold, boxes=boxes))

manifest = dict(version=1, purpose='development expansion only; not a replacement blind set', v1_blind_used=False,
                authoring=dict(pillow=PIL.__version__, font_sha256=FONT_SHA, font_license='SIL-OFL-1.1',
                               generator_sha256=hashlib.sha256(Path(__file__).read_bytes()).hexdigest()), pages=pages)
(ROOT / 'manifest.json').write_bytes((json.dumps(manifest, ensure_ascii=False, indent=2)+'\n').encode())
lock = {p.relative_to(ROOT).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in [ROOT/'manifest.json', ROOT/'generate.py', *sorted((ROOT/'inputs').iterdir())]}
(ROOT / 'input-lock.json').write_bytes((json.dumps(lock, indent=2)+'\n').encode())
print(json.dumps(dict(pages=len(pages), boxes=sum(len(p['boxes']) for p in pages), input_lock_sha256=hashlib.sha256((ROOT/'input-lock.json').read_bytes()).hexdigest())))
