# 图片原件公共组件冻结

2026-11-18，小张依统一负责及本轮完成04E授权冻结此兼容组件，AI辅助执行。依赖准确prepared7/8及OCR校对合同；实现先显式装配测试，默认Target6、原六Document操作合同与配置不变，待B完整激活时原子切换。

教师在既有上传路径上传单帧PNG/JPEG（.png/.jpg/.jpeg大小写均可），扩展/签名/解码尺寸必须一致，空/损坏/动画/20MP以上拒绝400、10MiB+1或10551296请求上限以上413。只检查结构与尺寸、不执行OCR或外连。PNG检查完整块边界/CRC和APNG；JPEG尺寸由Go标准库有界读取，后续实际解码失败由显式OCR分类，上传不声称已识别图像正文。原字节（含合法元数据）保留。

图片上传202快照是format=png/jpeg、version1、status=needs_ocr、attempts0、page_count1、failure_reason=null；body=null、locations=[]。无parse/OCR作业自动创建，不依赖解析器健康。身份、同源写、共享配额、原键同载荷原202重放、异载荷409和提交不确定不自动重试保持。持久事务复用原document_idempotency，与原件原子写入，旧PDF/Word走原路径。

教师可读本班全部原件；学生仅本班ready旧资料及已发布有效review的图片。图片有效发布须同班原件v1、review版本>=2、head发布指针不超latest且正文/页结构逐字有效，原OCR revision1不算发布。get/download以及list的条目和total在同一个repeatable-read快照内核对；无有效发布的图片对学生同不存在404，不把无效候选计入total。为严格验证已发布内容，学生图片列表按ID顺序流式核对候选，再计算total/分页；5秒总预算，任一存储失败无部分列表。

下载校验原始SHA与长度，Content-Type=image/png或image/jpeg，附件扩展分别.png/.jpg、nosniff/no-store。旧原文/关键词接口不把图片伪装ready或混入原件正文；校对正文、检索和版本固定URL由七OCR操作提供。原parse retry对图片409，显式OCR start/retry仍按对应任务合同。教师/学生跨班隔离、旧会话与并发重放/发布快照、原件回归和恢复均须真实HTTPS/MySQL8证明后才启用默认系统。
