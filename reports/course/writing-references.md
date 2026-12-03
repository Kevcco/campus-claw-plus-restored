# 本次报告参考了哪些写法

这些是公开可读的课程报告与系统论文，并无证据说明某份学生报告获得了优秀等级。这里参考它们的写法，不借用项目成果、数字或作者经历；课程要求仍以持有人给出的六节模板为准。

1. **Geoffrey Lalonde、Andrew Huang，MIT 6.824 Final Project Report（2014）**：[原文 PDF](https://css.csail.mit.edu/6.824/2014/projects/kahuang.pdf)。报告先说明具体改动，再说明测试负载，最后承认数据库选型带来的困难。借鉴之处是把“做了什么”和“怎么知道有效”连在一起，复盘说清遇到的实际问题，少写抽象评价。
2. **Castro、Liskov，Practical Byzantine Fault Tolerance 的 Performance Evaluation（OSDI 1999）**：[评测章节](https://www.usenix.org/legacy/events/osdi99/full_papers/castro/castro_html/node7.html)。先列硬件、网络和实验条件，再区分微基准与真实服务负载。借鉴之处是把测试范围写在数字前面；我们的本机闭环 HTTPS/SQL 数据不能改称公网容量、模型并发或全链路吞吐。
3. **CMU 15-721，Project Final（2024）**：[课程要求](https://15721.courses.cs.cmu.edu/spring2024/project-final.html)。区分正确性测试、性能结果和仍需完善的内容。借鉴之处是报告结论分别对应证据，而不是用一句“全部通过”代替。

实际修改：功能只留一句；AI 产物按“内容—位置”列出；检查说明尽量写成“发什么请求—检查什么—测到什么”；正文保留关键数字，把源码摘要、构建过程和历史门禁流水移入支撑记录。压测结果只使用本仓库本次实测。报告没有引用以上文献的原句或数值。
