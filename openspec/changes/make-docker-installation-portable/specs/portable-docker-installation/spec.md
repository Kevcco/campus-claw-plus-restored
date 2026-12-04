## ADDED Requirements

### Requirement: Independent source installation
系统 SHALL 提供一个仅依赖 Python 3.11+ 与 Docker 工具链的安装命令，从仓库公开文件构建 linux/amd64 当前课堂，不读取既有私有课堂状态。

#### Scenario: Fresh source directory
- **WHEN** 新源码目录没有 Git 元数据、私有状态和预先构建的项目镜像
- **THEN** 安装生成独立凭据、证书、账号和数据库，并提供可登录的 HTTPS 页面

#### Scenario: Start again
- **WHEN** 用户重复执行安装启动命令
- **THEN** 原安装账号、密钥与数据保持，初始化不会重置它们

### Requirement: Resource ownership and capacity
安装与检查 SHALL 限制自有容器内存、CPU 和并发构建数，容量不足时拒绝开始；停止与清理只作用于通过所有权检查的资源。

#### Scenario: Existing unrelated classroom
- **WHEN** 同一 Docker 中已有其他项目
- **THEN** 新安装使用独立资源与空闲端口，既有容器状态和私有文件不变

#### Scenario: Invalid ownership or low memory
- **WHEN** 清单不匹配或可用内存不足
- **THEN** 命令失败且不停止或删除其他项目

### Requirement: Personal credentials without platform prerequisites
新安装 SHALL 支持个人模型配置入口，不要求平台模型密钥；未配置的平台推理请求明确失败，不发送供应商请求。

#### Scenario: No model credentials
- **WHEN** 新用户尚未配置个人模型
- **THEN** 登录、班级和作业基础流程可用，模型请求返回明确不可用

### Requirement: Portable unified risk check
系统 SHALL 提供一个命令自动运行独立 HTTPS/MySQL 高并发、越权和事务检查，不要求固定项目名、容器数量、WSL 或既有课堂镜像。

#### Scenario: Isolated risk verification
- **WHEN** 执行统一检查
- **THEN** 自动准备数据库，执行原定四档并发及权限/回滚断言，记录结果与内存，清理自有临时资源
