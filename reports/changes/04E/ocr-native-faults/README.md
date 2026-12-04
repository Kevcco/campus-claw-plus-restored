# 原生OCR真实故障分类

2026-11-18。正常512MiB/1CPU原生HTTP/质量证据保持；故障注入单独记录，不放宽正常资源或时限。

将真实选定服务置于96MiB无swap，发送原开发PNG，实际内核oom_kill增加1，首次HTTP422却reason=corrupt，测试退出1，两次失败保留。仅修正HTTP子进程边界：私有cgroup v2的有界memory.events前后计数新增OOM时覆盖错误的内层分类为resource_limit，计数不可读拒绝启动/作业，冻结五核心与评分材料不动。

修复后同一真实96MiB故障为422/resource_limit、oom_kill增加1、服务仍健康200，退出0。另将CPU限制为0.05触发真实原生超时，返回504/ocr_timeout，零OOM且后续健康200；其约20秒HTTP延迟是故障降CPU记录，不冒称正常资源15秒页预算验收。使用实际空只读模型目录覆盖镜像模型，真实启动退出1、未监听，预期拒绝验证0，随机测试凭据文件已删除。所有故障容器--rm退出，不改用户服务。

回归：默认128MiB工具镜像新增真实嵌套OOM场景，内层将子进程OOM误报corrupt时边界仍按内核证据返回resource_limit，11组0；正常1CPU/512MiB选定服务四组真实HTTP36.610秒0，7份响应与修复前逐字相同，含三页混合来源、方向框和码点引用。原始内核/HTTP/健康输出及源码SHA见manifest和对应日志。

此前本批完整gate四段0（check347646ms/audit8121ms/secret13203ms/verify526697ms）发生在该OOM修复之前，保存在proposal-closeout的pre-oom-fix文件；不能当作修复后最终完整门禁。生产仍Target6/28 current/15 active，完整native依赖与默认服务/UI/主干仍待。
