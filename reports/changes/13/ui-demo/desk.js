'use strict';
const by = id => document.getElementById(id);
const esc = text => String(text ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const a = (page,label,cls='btn') => '<a class="'+cls+'" href="#'+page+'">'+esc(label)+'</a>';
const button = (id,label,cls='') => '<button id="'+id+'" class="'+cls+'">'+esc(label)+'</button>';
const field = (label,id,value='',area=false) => '<label class="field">'+esc(label)+(area?'<textarea id="'+id+'" required>'+esc(value)+'</textarea>':'<input id="'+id+'" required value="'+esc(value)+'">')+'</label>';
const tag = (label,warn=false) => '<span class="tag '+(warn?'warn':'')+'">'+esc(label)+'</span>';
const start = {
 role:'教师', active:0, doc:0, grade:null, correction:'', uploaded:[], ocr:'当 k > 0 时，y 随 x 的增大而增大。',
 assignments:[
 {name:'一次函数的图像与性质',question:'一次函数 y = 2x + 1，若 x 增加 3，y 会怎样变化？请写出理由。',due:'11 月 27 日',submitted:26,reviewed:18,answer:''},
 {name:'用坐标描述位置',question:'写出点 A(2, 3) 关于 x 轴的对称点。',due:'11 月 24 日',submitted:32,reviewed:32,answer:''},
 {name:'从表格读变化率',question:'相邻两组数据的变化率如何计算？',due:'11 月 22 日',submitted:30,reviewed:30,answer:''}],
 };
let state;try{state=JSON.parse(localStorage.getItem('kexu-review-2'))||structuredClone(start)}catch{state=structuredClone(start)}
let remaining=4;let mode='自动', messages=[], live=false, sending=false, historyVersion=0, libraryAction='';
const docs=[
 {name:'一次函数 · 课堂讲义',meta:'PDF · 第 4 页',quote:'一次函数 y = kx + b 的图像是一条直线。斜率 k 表示 x 每增加 1 个单位时 y 的改变量。当 k > 0 时函数递增；当 k < 0 时函数递减。截距 b 是直线与 y 轴交点的纵坐标。'},
 {name:'实验记录 · 水温变化',meta:'Word · 第 2 段',quote:'观察 0、2、4、6 分钟时的水温，并把数据画在坐标纸上。比较每两分钟的变化量，判断变化是否均匀。'},
 {name:'错题笔记 · 符号与截距',meta:'扫描件 · 第 1 页',quote:'先标出直线与 y 轴的交点，再从该点向右移动一个单位，根据斜率确定纵坐标的变化。'}];
const library=()=>[...docs.map((d,i)=>i===2&&state.ocrEdited?{...d,quote:state.ocr}:d),...state.uploaded];
const pages={home:'工作台',login:'登录',welcome:'首页',materials:'资料库',material:'资料原文',upload:'上传资料',ocr:'OCR 校对',index:'检索索引',assignments:'作业',create:'布置作业',assignment:'作业详情',submit:'提交作答',task:'任务状态',review:'教师复核',feedback:'反馈与订正',assistant:'学习助手',tools:'技能与工具',account:'账号与班级'};
const nav=[['home','▦','工作台'],['materials','▤','资料库'],['assignments','▢','作业与反馈'],['assistant','✳','学习助手'],['tools','⌘','技能与 MCP']];
const groups={material:'materials',upload:'materials',ocr:'materials',index:'materials',create:'assignments',assignment:'assignments',submit:'assignments',task:'assignments',review:'assignments',feedback:'assignments'};
const save=()=>localStorage.setItem('kexu-review-2',JSON.stringify(state));
const current=()=>location.hash.slice(1)||'home';
const go=page=>{if(current()===page)render();else location.hash=page};
const teacher=()=>state.role==='教师';
const item=()=>state.assignments[state.active]||state.assignments[0];
const title=(name,desc='',actions='')=>'<div class="top"><div><h1>'+esc(name)+'</h1>'+(desc?'<p>'+esc(desc)+'</p>':'')+'</div><div class="actions">'+actions+'</div></div>';
const panel=(name,body,action='')=>'<section class="panel"><div class="sectionhead"><h2>'+esc(name)+'</h2>'+action+'</div>'+body+'</section>';
const row=(icon,name,sub,tail='')=>'<div class="entry"><span class="glyph">'+esc(icon)+'</span><div class="grow"><strong>'+esc(name)+'</strong><small>'+esc(sub)+'</small></div>'+tail+'</div>';
const status=(label,i,route)=>'<button data-item="'+i+'" data-route="'+route+'">'+esc(label)+'</button>';
const toast=text=>{by('toast').textContent=text;setTimeout(()=>{if(by('toast').textContent===text)by('toast').textContent=''},2500)};
const on=(id,fn)=>{if(by(id))by(id).onclick=fn};
function homeworkRows(){return state.assignments.map((w,i)=>row('∑',w.name,w.due+' · '+w.submitted+'/32 人已提交',status('查看',i,'assignment'))).join('')}
function chart(){return '<div class="bars">'+state.assignments.slice(0,5).reverse().map((w,i)=>'<div class="col"><b>'+w.submitted+'</b><i style="height:'+Math.max(2,w.submitted*2)+'px"></i><span>'+esc(w.due.replace(' 月 ','/').replace(' 日',''))+'</span></div>').join('')+'</div>'}
function home(){
 const submitted=state.assignments.reduce((s,w)=>s+w.submitted,0),backlog=state.assignments.reduce((s,w)=>s+w.submitted-w.reviewed,0);
 const kpis=teacher()?[['班级人数','32'],['累计提交',submitted],['待复核',backlog],['课程资料',library().length]]:[['我的作业',state.assignments.length],['已作答',state.assignments.filter(w=>w.answer).length],['已发布反馈',state.assignments.filter(w=>w.published!=null).length],['课程资料',library().length]];
 return title(teacher()?'教学工作台':'我的学习工作台','高二 · 数学一班',teacher()?a('create','＋ 布置作业','btn primary'):a('assignments','查看作业','btn primary'))+
 '<div class="hero"><h2>函数与图像</h2><p>本周教学单元 · 从变化率读懂一条直线</p>'+a('material','阅读课堂讲义 →')+'<div class="art"><canvas id="plot"></canvas></div></div>'+
 '<div class="stats">'+kpis.map(([k,v])=>'<div class="stat"><small>'+k+'</small><b>'+v+'</b></div>').join('')+'</div><div class="grid">'+panel(teacher()?'作业进度':'我的作业',homeworkRows(),a('assignments','全部作业 →','link'))+panel('各次作业提交人数',chart(),tag('全班 32 人'))+'</div>';
}
function plot(){const c=by('plot');if(!c)return;const w=c.clientWidth,h=c.clientHeight;c.width=w*2;c.height=h*2;const g=c.getContext('2d');g.scale(2,2);g.strokeStyle='#819882';g.lineWidth=1;g.beginPath();g.moveTo(0,h*.73);g.lineTo(w,h*.73);g.moveTo(w*.28,0);g.lineTo(w*.28,h);g.stroke();g.strokeStyle='#426a53';g.lineWidth=3;g.beginPath();g.moveTo(0,h);g.lineTo(w*.92,0);g.stroke();g.strokeStyle='#bf684a';g.beginPath();for(let x=0;x<w;x++){const y=h*.86-h*2.4*Math.pow(x/w-.58,2);if(x)g.lineTo(x,y);else g.moveTo(x,y)}g.stroke();g.fillStyle='#254e41';g.font='italic 19px Georgia';g.fillText('y = kx + b',w*.40,h*.32)}
function docRows(query=''){const q=query.trim().toLowerCase();return library().map((d,i)=>[d,i]).filter(([d])=>(d.name+d.quote).toLowerCase().includes(q)).map(([d,i])=>row('¶',d.name,d.meta,'<button data-doc="'+i+'">读原文</button>')).join('')||'<p class="blank">没有匹配的资料。</p>'}
function materialPages(page){const d=library()[state.doc]||docs[0];
 if(page==='materials')return title('资料库','查找讲义、课堂记录和校对后的扫描原文。',teacher()?a('upload','＋ 添加资料','btn primary'):'')+panel('班级资料','<input class="search" id="search" aria-label="搜索资料" placeholder="搜索标题或正文"><div id="doclist">'+docRows()+'</div>',teacher()?a('index','索引状态','link'):'');
 if(page==='material')return title(d.name,d.meta,a('materials','回到资料库'))+'<div class="grid">'+panel('原文段落','<article class="copy"><p>'+esc(d.quote)+'</p></article>')+panel('围绕这份资料','<div class="stack">'+button('askdoc','带这段原文去提问','primary')+(teacher()?a('ocr','打开扫描校对样例'):'')+'</div>')+'</div>';
 if(page==='upload')return title('添加资料','体验版将示例文本保存在当前浏览器。')+panel('资料信息','<form id="uploadForm" class="fields">'+field('资料标题','docname')+field('原文内容','doctext','',true)+'<button class="primary">保存资料</button></form>');
 if(page==='ocr')return title('扫描件校对','错题笔记 · 第 1 页')+'<div class="grid">'+panel('原件摘录','<blockquote class="formula">k &gt; 0 &nbsp; ⇒ &nbsp; y ↗</blockquote><p class="note">设计示例 · 扫描原件节选</p>')+panel('校对结果',field('识别文本','ocrtext',state.ocr,true)+button('ocrSave','保存校对'))+'</div>';
 return title('检索索引','当前示例班级')+panel('资料状态',library().map(d=>row('¶',d.name,d.meta,tag('可检索'))).join(''));
}
function assignmentPages(page){const w=item(), back=a('assignments','全部作业');
 if(page==='assignments')return title('作业与反馈','从布置、提交到复核发布。',teacher()?a('create','＋ 布置作业','btn primary'):'')+panel('本班作业',homeworkRows());
 if(page==='create')return title('布置作业','保存后可切换为学生体验作答。')+panel('作业内容','<form class="fields" id="newForm">'+field('标题','name')+field('题目与提交要求','question','',true)+field('评分依据','rubric')+'<button class="primary">发布作业</button></form>');
 if(page==='assignment')return title(w.name,w.due,back)+'<div class="grid">'+panel('作业说明','<article class="copy"><p>'+esc(w.question)+'</p><p><b>评分依据</b><br>'+esc(w.rubric||'写出变化量，说明它与斜率的关系。')+'</p></article>')+panel(teacher()?'班级进度':'我的进度','<div class="stack"><span>'+w.submitted+' / 32 人已交</span>'+ (teacher()?a('review','打开复核页','btn primary'):a('submit','填写作答','btn primary'))+a('task','处理状态')+a('feedback','查看反馈')+'</div>')+'</div>';
 if(page==='submit')return title('提交作答',w.name)+panel('我的答案','<form id="answerForm" class="fields">'+field('作答内容','answertext',w.answer||'',true)+'<button class="primary">提交答案</button></form>');
 if(page==='task')return title('任务状态',w.name)+panel('批改进度','<div class="stack">'+tag(w.demoFailed?'批改未完成':w.answer?'已收到作答':'等待作答',w.demoFailed)+'<p>'+ (w.demoFailed?'示例故障：模型响应超时。作答已保存，教师可以直接人工复核。':'示例任务保留你的作答，可在教师视图继续人工复核。')+'</p><div class="actions">'+a('assignment','返回作业')+(teacher()?a('review','人工复核'):'')+button('fault',w.demoFailed?'关闭故障样例':'查看故障样例')+'</div></div>');
 if(page==='review')return title('教师复核',w.name)+panel('复核并发布','<form class="fields" id="gradeForm"><p>学生作答：'+esc(w.answer||'当 x 增加 3，y 增加 6。')+'</p><label class="field">人工分数（满分 100）<input type="number" min="0" max="100" required id="score" value="'+(w.published??85)+'"></label>'+field('给学生的反馈','comment',w.comment||'结果正确，请补充变化量的计算过程。',true)+'<button class="primary">发布成绩</button></form>');
 return title('反馈与订正',w.name)+panel('我的反馈',w.published==null?'<p class="copy">等待教师发布成绩。</p>':'<div class="fields"><h2>'+w.published+' / 100</h2><p>'+esc(w.comment)+'</p>'+field('订正内容','fix',w.fix||'',true)+button('savefix','保存订正','primary')+button('explain','请助手讲解错题')+'</div>');
}
function skills(){return title('技能与 MCP 工具','查看助手能做什么，以及它能访问哪些数据。')+'<div class="library">'+[
 ['引导解题','教学技能','先给思路，缺少条件时继续追问。','guided'],['错题讲解','教学技能','围绕已发布的反馈，解释错在哪里。','mistake'],['批改建议','教师技能','由作业提交触发，最终成绩由教师发布。','review'],['算式核对','MCP 工具','核对一步等式，显示实际工具返回的结果。','calc']].map(([n,t,d,k])=>'<article class="panel">'+tag(t)+'<h2>'+n+'</h2><p class="copy">'+d+'</p><button data-skill="'+k+'">打开'+n+' →</button></article>').join('')+'</div>'}
function chat(){return title('学习助手','可以接着追问，也可以指定一份资料。',a('tools','技能与 MCP'))+'<div class="grid">'+panel('对话','<div class="chatlog" id="chatlog"></div><form id="chatForm" class="stack"><label class="field">提问方式<select id="chatmode">'+['自动','班级资料','通用对话','引导解题','错题讲解'].map(m=>'<option '+(m===mode?'selected':'')+'>'+m+'</option>').join('')+'</select></label><textarea required maxlength="1600" id="prompt" aria-label="你的问题" placeholder="问一个问题，或接着上一条追问…"></textarea><div class="row"><small>'+(live?'DeepSeek · 本轮剩余 '+remaining+' 次':'离线预览 · 内置对话示例')+'</small><button id="send" class="primary" '+(sending?'disabled':'')+'>'+(sending?'正在回答…':'发送 ↑')+'</button></div></form>',button('reset','新对话'))+
 '<div class="stack">'+panel('参考资料','<div class="stack"><select id="source" aria-label="选择原文">'+library().map((d,i)=>'<option value="'+i+'" '+(i===state.doc?'selected':'')+'>'+esc(d.name)+'</option>').join('')+'</select>'+a('material','查看这段原文 →','link')+'</div>')+panel('MCP · 算式核对',field('一步等式','expr','84 ÷ 7 = 12')+button('calc','运行工具')+'<p class="note" id="calcresult"></p>')+'</div></div>'}
function chatLog(){if(!by('chatlog'))return;by('chatlog').innerHTML=messages.length?messages.map(m=>'<div class="msg '+(m.role==='user'?'me':'')+'"><small>'+esc(m.role==='user'?'你':m.label||'学习助手')+'</small>'+esc(m.text)+(m.toolExpr&&!m.toolDone?' <button data-check="'+esc(m.toolExpr)+'">调用 MCP 核对</button>':'')+(m.doc!=null?' <button data-doc="'+m.doc+'">打开原文 ↗</button>':'')+'</div>').join(''):'<div class="stack blank"><span class="assistantIcon">✳</span><h2>这次想弄懂什么？</h2>'+button('suggest1','根据讲义，斜率是什么？')+button('suggest2','怎样安排一周的复习？')+'</div>';on('suggest1',()=>{by('prompt').value='根据讲义，斜率是什么？';by('prompt').focus()});on('suggest2',()=>{by('prompt').value='怎样安排一周的复习？';by('prompt').focus()});by('chatlog').scrollTop=by('chatlog').scrollHeight}
function settings(page){if(page==='login')return '<div class="loginBox">'+panel('登录班级空间','<div class="fields"><p class="copy">选择示例身份，体验教师或学生的工作台。</p><label class="field">身份<select id="demoIdentity"><option>教师</option><option>学生</option></select></label><label class="field">班级<input readonly value="高二 · 数学一班"></label>'+button('enterdemo','进入班级','primary')+'</div>')+'</div>';if(page==='account')return title('账号与班级')+panel('当前体验身份','<div class="stack"><h2>'+esc(state.role)+'</h2><p>高二 · 数学一班</p>'+a('login','重新选择身份')+a('welcome','查看公共首页')+'</div>');return '<div class="loginBox">'+panel(page==='welcome'?'课序 · 课堂学习空间':'进入示例班级','<div class="stack"><p class="copy">查看班级资料、作业反馈与学习对话。</p>'+a('login','进入班级空间','btn primary')+'</div>')+'</div>'}
function render(){let p=current();if(!pages[p])p='home';by('role').value=state.role;by('nav').innerHTML=nav.map(([r,i,n])=>'<a class="'+((groups[p]||p)===r?'active':'')+'" href="#'+r+'"><i>'+i+'</i>'+n+'</a>').join('');by('crumb').textContent='班级空间  /  '+pages[p];
 const material=['materials','material','upload','ocr','index'],tasks=['assignments','assignment','create','submit','task','review','feedback'];
 by('view').innerHTML=p==='home'?home():material.includes(p)?materialPages(p):tasks.includes(p)?assignmentPages(p):p==='assistant'?chat():p==='tools'?skills():settings(p);
 if(p==='home')plot();if(p==='assistant'){chatLog();by('chatmode').onchange=e=>mode=e.target.value;by('source').onchange=e=>{state.doc=+e.target.value;save()};by('chatForm').onsubmit=send;on('reset',()=>{historyVersion++;messages=[];chatLog()});on('calc',calculate)}
 if(by('search'))by('search').oninput=e=>by('doclist').innerHTML=docRows(e.target.value);
 function form(id,action){if(by(id))by(id).onsubmit=e=>{e.preventDefault();action();save()}}
 form('newForm',()=>{state.assignments.unshift({name:by('name').value,question:by('question').value,rubric:by('rubric').value,due:'刚刚发布',submitted:0,reviewed:0,answer:''});state.active=0;go('assignment')});
 form('answerForm',()=>{if(!item().answer)item().submitted=Math.min(32,item().submitted+1);item().answer=by('answertext').value;go('task')});
 form('gradeForm',()=>{if(item().published==null)item().reviewed=Math.min(item().submitted,item().reviewed+1);item().published=+by('score').value;item().comment=by('comment').value;go('feedback')});
 form('uploadForm',()=>{state.uploaded.push({name:by('docname').value,quote:by('doctext').value,meta:'文本 · 第 1 段'});state.doc=library().length-1;go('material')});
 on('fault',()=>{item().demoFailed=!item().demoFailed;render()});on('savefix',()=>{item().fix=by('fix').value;save();toast('订正已保存')});on('ocrSave',()=>{state.ocr=by('ocrtext').value;state.ocrEdited=true;save();toast('校对已保存')});
 on('enterdemo',()=>{state.role=by('demoIdentity').value;save();go('home')});on('askdoc',()=>{mode='班级资料';go('assistant')});on('explain',()=>{mode='错题讲解';go('assistant')});
 for(const [id,role] of [['asteacher','教师'],['asstudent','学生']])on(id,()=>{state.role=role;save();go('home')});
}
async function api(path,payload){const reply=await fetch('/api/'+path,{method:'POST',headers:{'Content-Type':'application/json','X-Classroom-Demo':'1'},body:JSON.stringify(payload)});const data=await reply.json();if(!reply.ok)throw Error(data.error||'服务暂时不可用');return data}
function matchDocument(question, previous){
 const text=question.toLowerCase().replace(/\s+/g,'');
 const pairs=new Set(Array.from({length:Math.max(0,text.length-1)},(_,i)=>text.slice(i,i+2)));
 const ranked=library().map((d,i)=>({i, score:[...pairs].filter(t=>(d.name+d.quote).toLowerCase().includes(t)).length})).sort((x,y)=>y.score-x.score);
 if(ranked[0]?.score>=2)return ranked[0].i;
 if(/根据|讲义|资料|原文/.test(text))return state.doc;
 if(previous!=null&&/那|它|这|刚才|为什么|举例|继续/.test(text))return previous;
 return null;
}
async function send(event){event.preventDefault();if(sending)return;const q=by('prompt').value.trim();if(!q)return;const prev=messages.slice(-6).map(({role,text})=>({role,text})),version=historyVersion;
 const match=mode==='自动'?matchDocument(q,messages.at(-1)?.doc):mode==='班级资料'?state.doc:null;
 const docId=match??state.doc,doc=library()[docId],useDoc=match!=null;
 messages.push({role:'user',text:q});
 const equation=q.match(/[-+]?\d+(?:\.\d+)?\s*[+×÷*/−-]\s*[-+]?\d+(?:\.\d+)?\s*[=＝]\s*[-+]?\d+(?:\.\d+)?/);
 if(equation && /核对|检查|验证|算得对|算对|对吗/.test(q)){
   messages.push({role:'assistant',label:'工具建议',text:'可以用课堂算式工具检查这一步。',toolExpr:equation[0].replace('＝','=')});render();return;
 }
 sending=true;render();try{let text,label,cited=false;
 if(live){const result=await api('chat',{question:q,history:prev,mode,useDoc,doc:{title:doc.name,quote:doc.quote},feedback:mode==='错题讲解'&&item().published!=null?item().comment:''});text=result.text;label='DeepSeek · '+(useDoc?'参考班级资料':mode==='自动'?'通用对话':mode);cited=result.cited===true}
 else{text=useDoc?'示例原文写道：“'+doc.quote+'”':q.includes('复习')?'把一周拆成三段：先用两天回忆概念，再用三天做题找薄弱点，最后两天重做错题。你最想先复习哪一科？':'离线版只展示交互。打开本机在线 demo 可用 DeepSeek 继续这段对话。';cited=useDoc;label='离线示例'}
 if(version===historyVersion)messages.push({role:'assistant',text,label,doc:cited?docId:null});
 }catch(err){if(version===historyVersion)messages.push({role:'assistant',text:err.message,label:'发送状态'})}finally{sending=false;if(live)await refreshStatus();if(current()==='assistant')render()}}
async function calculate(){const output=by('calcresult'),key=by('calc');key.disabled=true;try{if(!live){output.textContent='请在本机在线 demo 中运行实际 MCP 工具。';return}output.textContent='正在调用课堂工具…';output.textContent=(await api('tool',{expression:by('expr').value})).text}catch(err){output.textContent=err.message}finally{key.disabled=false}}
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;
 if(b.dataset.check){b.disabled=true;const action=messages.findLast(m=>m.toolExpr===b.dataset.check&&!m.toolDone);
 if(!action)return;try{if(!live)throw Error('请在本机在线 demo 里启动 MCP。');
 const result=await api('tool',{expression:b.dataset.check});action.toolDone=true;messages.push({role:'assistant',label:'MCP · 算式核对',text:result.text});chatLog()
 }catch(err){b.disabled=false;toast(err.message)}return}if(b.dataset.item!==undefined){state.active=+b.dataset.item;save();go(b.dataset.route)}if(b.dataset.doc!==undefined){state.doc=+b.dataset.doc;save();go('material')}if(b.dataset.skill){const s=b.dataset.skill;if(s==='review'){go(teacher()?'review':'feedback');return}mode=s==='guided'?'引导解题':s==='mistake'?'错题讲解':'自动';go('assistant');if(s==='calc')setTimeout(()=>by('expr')?.focus(),80)}});
by('role').onchange=e=>{state.role=e.target.value;historyVersion++;messages=[];mode='自动';save();go('home')};window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0)});window.addEventListener('resize',plot);render();async function refreshStatus(){try{const s=await(await fetch('/api/status')).json();live=s.live===true;remaining=s.remaining}catch{live=false}}
if(location.protocol==='http:')refreshStatus().then(()=>{if(current()==='assistant')render()});
