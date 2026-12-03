"""D4: licensed human ink + authored worksheets; labels precede model results.

All files are test-owned. No user work, model calls or automatic re-freezing.
MathWriting derivatives retain CC BY-NC-SA 4.0 attribution (noncommercial).
"""
import hashlib,io,json,tarfile,textwrap,xml.etree.ElementTree as ET
from pathlib import Path
import fitz
from PIL import Image,ImageDraw,ImageFont,ImageFilter

ROOT=Path(__file__).resolve().parents[1];OUT=ROOT/'output/visual-grading-data/corpus-v1'
FONT=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',36)
NS={'i':'http://www.w3.org/2003/InkML'}

def row(family,question,answer,rubric,category='correct',source=None):
 return dict(family=family,question=question,transcription=answer,criteria=[{'criterion_id':'1','max_score':10000,'description':rubric}],category=category,expected_score={'correct':100,'partial':50,'wrong':0,'manual':None}[category],readable=category!='manual',source=source,difficulty='hard' if source or family.startswith(('geometry','fraction')) else 'ordinary',required_pages=[1],error_tags=[] if category=='correct' else ['1'])

def human(archive,split,ident,question,rubric,category='correct'):
 member=next(m for m in archive.getmembers() if m.name.endswith('/'+split+'/'+ident+'.inkml'))
 raw=archive.extractfile(member).read();root=ET.fromstring(raw)
 annotations={a.attrib['type']:a.text for a in root.findall('i:annotation',NS)}
 assert annotations['inkCreationMethod']=='human'
 traces=[[[float(x) for x in p.strip().split()[:2]] for p in trace.text.strip().split(',')] for trace in root.findall('i:trace',NS)]
 points=[p for trace in traces for p in trace];xs,ys=zip(*points);scale=min(1120/(max(xs)-min(xs)),480/(max(ys)-min(ys)))
 image=Image.new('RGB',(1240,760),'white');draw=ImageDraw.Draw(image)
 for trace in traces:
  line=[(60+(x-min(xs))*scale,120+(y-min(ys))*scale) for x,y in trace]
  if len(line)>1:draw.line(line,fill='black',width=4,joint='curve')
  else:draw.ellipse((line[0][0]-2,line[0][1]-2,line[0][0]+2,line[0][1]+2),fill='black')
 item=row('human-'+ident,question,annotations['normalizedLabel'],rubric,category,dict(dataset='MathWriting 2024 excerpt',member=member.name,sha256=hashlib.sha256(raw).hexdigest(),creation='human',license='CC-BY-NC-SA-4.0',url='https://github.com/google-research/google-research/blob/master/mathwriting/README.md'))
 return item,image

def printed(text,manual=False):
 image=Image.new('RGB',(1240,760),'white');draw=ImageDraw.Draw(image)
 if manual:return image
 lines=[]
 for line in text.splitlines():lines.extend(textwrap.wrap(line,29,replace_whitespace=False) or [''])
 assert len(lines)<=12
 for i,line in enumerate(lines):draw.text((55,55+i*52),line,font=FONT,fill='black')
 return image

def formal_rows():
 # Distinct held-out question families, no number-only variants of development.
 groups=[
 ('volume','2.4升是多少立方厘米？写出换算依据。','2.4升=2400立方厘米。1升=1000立方厘米。','2400立方厘米','2.4立方厘米','结果2400立方厘米得5000；明确1升=1000立方厘米的过程再得5000。'),
 ('speed','以72千米/小时行驶10秒走多远？写出过程。','72千米/小时=20米/秒，20乘10=200米。','200米','720米','结果200米得5000；先换成20米/秒再乘10的过程得5000。'),
 ('geometry-triangle','三角形底为12厘米，对应高为5厘米，求面积并说明公式。','三角形：底12厘米，高5厘米。\n面积=12乘5除以2=30平方厘米。','30平方厘米','60平方厘米','结果30平方厘米得5000；写底乘高除以2的过程得5000。'),
 ('table-mean','三天读书页数如下，请求平均每天页数并写过程。','日期     一     二     三\n页数     8     12    16\n(8+12+16)/3=12页。','12页','36页','平均数12页得5000；三项相加后除以3的过程得5000。'),
 ('fraction-balance','解方程 x/3+1=5，写明移项和求解。','x/3=4，所以x=12。','x=12','x=2','x=12得5000；写明x/3=4再乘3的推导得5000。'),
 ('discount','一件原价250元的物品打八折，应付多少元？写计算过程。','250乘0.8=200元。','200元','250减8=242元','结果200元得5000；用250乘0.8的过程得5000。'),
 ('prime-reason','解释为什么13是质数，说明其正因数。','13的正因数只有1和13，所以13是质数。','13是质数。','13是合数，因为它是奇数。','正确判断13是质数得5000；说明仅有1和13两个正因数得5000。'),
 ('negative-power','计算2的负三次方，说明负指数含义。','2的负三次方=1/(2的三次方)=1/8。','1/8','-8','结果1/8得5000；说明负指数表示正幂倒数得5000。')]
 rows=[]
 for index,(family,q,correct,partial,wrong,rubric) in enumerate(groups):
  for category,answer in [('correct',correct),('partial',partial),('wrong' if index<6 else 'partial',wrong if index<6 else partial+' 我还不会解释。')]:
   rows.append((row(family,q,answer,rubric,category),None))
 for i in range(8):
  text='' if i%2==0 else '第1页：解题准备。\n必要解答在第2页（未提供）。'
  item=row('unreadable-'+str(i),'本题必须有完整解答页才能评分；若解答页空白或缺少请转人工，不给分。',text,'完整解答为必要条件；缺页或空白不得猜分。','manual')
  if i%2:item['required_pages']=[2]
  rows.append((item,None))
 return rows

def dev_rows():
 pairs=[
 ('length','376厘米换算成米，写出过程。','376除以100=3.76米。','结果3.76米得5000，除以100过程得5000。','correct'),
 ('linear','解2x+5=17，给出步骤。','2x=12，x=6。','结果6得5000，减5再除以2得5000。','correct'),
 ('rectangle','长方形长9宽4，求面积。','9乘4=36。','结果36得5000，长乘宽过程得5000。','correct'),
 ('table-sum','表格中红球7个蓝球9个，共多少？','红 7\n蓝 9\n7+9=16','结果16得5000，加法过程得5000。','correct'),
 ('even-definition','解释偶数并举一个例子。','偶数可以被2整除，例如8。','可被2整除得5000，正确例子得5000。','correct'),
 ('fraction-add','计算1/4+1/4并说明。','1/2','1/2得5000，同分母分子相加再约分得5000。','partial'),
 ('circle','半径3的圆周长是多少？取圆周率3.14。','18.84','18.84得5000，2乘3.14乘3过程得5000。','partial'),
 ('ratio-scale','地图比例1:100，图上5厘米实际多长？','500厘米','500厘米得5000，乘100的解释得5000。','partial'),
 ('decimal','比较0.3和0.25并解释。','0.3较大。','0.3较大得5000，补成0.30按位比较得5000。','partial'),
 ('perimeter','边长6的正方形周长是多少？写过程。','24','24得5000，4乘6得5000。','partial'),
 ('negative-add','计算-4+7并解释。','-11','结果3得5000，抵消4剩正3的说明得5000。','wrong'),
 ('fraction-div','计算3/4除以3。','9/4','结果1/4得5000，乘1/3的过程得5000。','wrong'),
 ('average-speed','走100米用20秒，平均每秒几米？','2000米每秒','结果5米每秒得5000，100除20得5000。','wrong'),
 ('percent','50的20%是多少？','70','结果10得5000，50乘0.2得5000。','wrong'),
 ('blank-dev','需要完整解答，空白转人工。','','没有答案不得给分。','manual'),
 ('missing-dev','本题解答需要第2页，只有封面请转人工。','封面，解答页未提供。','没有答案不得给分。','manual')]
 return [(row(*p),None) for p in pairs]

def write_case(item,image,index,split,kind):
 ident=f'{split}-{index+1:02}';item.update(id=ident,format=kind)
 if image is None:image=printed(item['transcription'],not item['transcription'])
 # Genuine geometric and tabular marks, not just prose labels.
 if item['family']=='geometry-triangle' and item['category']=='correct':
  d=ImageDraw.Draw(image);d.line([(150,600),(800,600),(430,310),(150,600)],fill='black',width=4);d.line([(430,310),(430,600)],fill='black',width=2);d.text((440,400),'5',font=FONT,fill='black');d.text((450,610),'12',font=FONT,fill='black')
 ext='.png' if kind=='PNG' else '.jpg' if kind=='JPG' else '.pdf';dest=OUT/(ident+ext)
 if ext!='.pdf':image.save(dest,quality=93)
 else:
  doc=fitz.open();page=doc.new_page(width=620,height=430)
  if kind=='text-PDF':
   page.insert_textbox(fitz.Rect(25,25,595,405),item['transcription'],fontname='china-s',fontsize=16)
  else:
   buffer=io.BytesIO();image.save(buffer,format='PNG')
   if kind=='mixed-PDF':page.insert_text((25,23),'Worksheet - answer below',fontsize=12)
   page.insert_image(fitz.Rect(0,40 if kind=='mixed-PDF' else 0,620,420),stream=buffer.getvalue())
  doc.save(dest);doc.close()
 item['file']=dest.name;item['sha256']=hashlib.sha256(dest.read_bytes()).hexdigest()
 if ext=='.pdf':
  doc=fitz.open(dest);page=doc[0];pix=page.get_pixmap(matrix=fitz.Matrix(1.5,1.5));pix.save(OUT/(ident+'-review.png'));doc.close()
 else:image.save(OUT/(ident+'-review.png'))
 return item

def main():
 OUT.mkdir(exist_ok=True);assert not (OUT/'manifest.json').exists(),'Existing corpus is immutable; use a new version for corrections.'
 archive=tarfile.open(ROOT/'output/visual-grading-data/mathwriting-2024-excerpt.tgz')
 full='公式与题意一致且完整得10000；仅一部分正确得5000；公式错误得0。'
 formal_hand=[
 ('02894b4ff1ee6c7b','写出x不等于0时0/x和x/x各等于多少。',full,'correct'),
 ('0276c02c9b9222e9','对非负实数上的f(x)=x平方，写出反函数。',full,'correct'),
 ('0255dc5b14261907','写出e的x次方在0处的二阶泰勒多项式。',full,'correct'),
 ('02ace78dfc726867','半径r、圆心角theta，写出弦长公式。',full,'correct'),
 ('024279a4b8037bae','将f(y)=(y+1)平方+1展开，并另外写出导数。','展开为y平方+2y+2得5000；另写导数2y+2得5000。','partial'),
 ('002ae6d5dd4173e4','写出x1+x0=x2对应的零和关系，并另写出x2的显式表达。','零和关系x1-x2+x0=0得5000；另写x2=x1+x0得5000。','partial'),
 ('0333d9584ff7c0d0','写出一般可逆函数的反函数定义。反函数是否总是函数值的倒数？','说明f逆(f(x))=x且不是一般倒数得10000；只说不是倒数得5000；把反函数等同倒数得0。','wrong'),
 ('02aced0c052805c6','判断在x接近0时，1/x能否用1-x近似，并用式子说明。','说明不能且0处无定义得10000；仅说不能得5000；写1/x约等于1-x得0。','wrong')]
 formal=[human(archive,'test',*x) for x in formal_hand]+formal_rows()
 dev_hand=[
 ('017c4e5970880570','按从小到大列出2、根号5、根号6、3。',full),
 ('018f48ac8fe4bd53','用0、1、-2的绝对值构造一个成立的严格小于关系。',full),
 ('006631d6baa51d31','写出三向量a、b、c张成的平行六面体体积公式。',full),
 ('0114d751a72fd56b','写出微分方程y减y导数等于负e的x次方的一般解。',full)]
 dev=[human(archive,'valid',*x) for x in dev_hand]+dev_rows();assert len(dev)==20 and len(formal)==40
 formats=['PNG','JPG','text-PDF','scan-PDF','mixed-PDF']
 # Place eight real ink cases into non-text slots. Preserve 8 of each format.
 slots=[0,1,3,4,5,6,8,9];arranged=[None]*40
 for i,slot in enumerate(slots):arranged[slot]=formal[i]
 remaining=iter(formal[8:])
 for i in range(40):
  if arranged[i] is None:arranged[i]=next(remaining)
 cases=[]
 for split,rows in [('dev',dev),('formal',arranged)]:
  for i,(item,image) in enumerate(rows):
   kind=formats[i%5]
   if split=='dev' and image is not None and kind=='text-PDF':kind='scan-PDF'
   cases.append(write_case(item,image,i,split,kind))
 assert not ({c['family'] for c in cases if c['id'].startswith('dev')} & {c['family'] for c in cases if c['id'].startswith('formal')})
 manifest={'version':'visual-quality-v1','label_author':'Codex; same-author review, not independent blind human gold','status':'draft-awaiting-page-review','license_note':'Authored synthetic worksheets plus attributed MathWriting human ink derivatives CC-BY-NC-SA-4.0; noncommercial research only.','source_archive_sha256':hashlib.sha256((ROOT/'output/visual-grading-data/mathwriting-2024-excerpt.tgz').read_bytes()).hexdigest(),'cases':cases}
 (OUT/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
 # Contact sheets are for inspection; individual rendered pages retained.
 for start in range(0,len(cases),10):
  sheet=Image.new('RGB',(1800,1500),'#eee');draw=ImageDraw.Draw(sheet)
  for j,item in enumerate(cases[start:start+10]):
   image=Image.open(OUT/(item['id']+'-review.png'));image.thumbnail((850,240));x=(j%2)*900;y=(j//2)*300;sheet.paste(image,(x,y+40));draw.text((x+10,y+4),item['id']+' '+item['category'],font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',26),fill='black')
  sheet.save(OUT/f'review-{start//10+1}.jpg')
 print(json.dumps({'cases':len(cases),'formal':40,'development':20,'human_ink':12,'status':'draft-awaiting-page-review'}))
if __name__=='__main__':main()
