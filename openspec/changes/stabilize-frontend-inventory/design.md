## Context

旧清单有 71 项，摘要 cadc0ffb109c4a7516c19c0bedcb6ff157d2fccaf823cacaa4f60df93be6d372。当前清单摘要 a61d8c15a1df95ee4da9e8a9e655d3414117d840bad0bfc7e676c15e30a05a7b。原 Dockerfile 从在线包源更新时带入了 xz-libs 补丁。

## Decisions

新增维护合同记录精确版本及新旧源码、清单摘要。Dockerfile 显式固定该版本。历史源码读取器先校验当前字节，再恢复旧精确字节交给原链条。当前镜像清单必须先通过完整新摘要，再反向恢复单个 xz-libs 版本并继续原有全量校验。镜像必须通过当前漏洞数据库的 HIGH/CRITICAL 扫描。

准确旧版本 8 的恢复审计显式选择历史清单校验，原完整 71 包摘要及当前漏洞扫描继续生效。当前生产路径默认只能接受新版本；两条路径各自拒绝另一清单和无关漂移。

## Risks / Trade-offs

在线包源仍是构建依赖，缺少固定版本时构建失败。其他包发生变化时保持失败并调查。

## Windows build preparation

2026-12-08 实跑确认镜像审计子阶段因重复解析远端基础镜像超过 590 秒。Windows 镜像构建使用既有 `portable_images.local_base` 将 Docker 内已固定摘要的公开基础镜像导出为经过内容 SHA-256 验证的 OCI 缓存。通过原始 FROM 引用对应的 `--build-context` 读取同一摘要，Dockerfile 原字节及完整构建、导出、扫描均保留。缓存仅包含公开基础镜像，不缓存测试结论；缺失时正常拉取固定摘要。Linux 继续使用原构建路径。
