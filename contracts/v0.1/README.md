# 任务契约 0.1 · 设计草案

这是一组可以验证的跨端约束。**没有上线新的 RPC 服务，也没有改变 DSHM 现有工具参数。** 当前作用是给 Rust、JS、未来 SDK 与客户端提供同一批可以回放的行为样例。

| 文件 | 约束 |
| --- | --- |
| [start.schema.json](start.schema.json) | 启动意图、请求号、已解析的原件引用与交互方式 |
| [follow.schema.json](follow.schema.json) | 仅观察本主体已有任务，不能附带确认或签名材料 |
| [event.schema.json](event.schema.json) | 公开状态、游标、下一步和最终结果 |
| [examples.json](examples.json) | 7 条规范化示例，含 5 条现有 DSHM 行为和 2 条未来 SDK 场景 |
| [contracts.test.js](../../test/contracts.test.js) | JSON Schema 2020-12 验证、拒绝用例、现有插件事件比对与安装复核 |

在仓库根目录运行 `npm ci --ignore-scripts` 和 `npm run test:contracts`。不需要设备、应用包、开发者账号或模型。

## 如何读取

1. 用户选择本地文件或 GitHub 来源。客户端完成解析，宿主把选中的原件和已批准的来源固化为不可猜测、短期、绑定调用方的 `artifactRef`。示例里的引用均为占位数据，不是授权凭据。
2. 启动请求使用 `version = 0.1-draft` 和一次性 `requestId`。相同主体重发相同请求应得到同一个任务。相同请求号配上不同的原件、动作或设备必须拒绝。
3. 只有通用 `install` 需要显式 `deviceRef`。`self_update` 目标由宿主取得，不允许传设备、任意包名或任意 URL。签名、只读分析、临时试签不得自动转入安装。`headless` 缺授权时返回 `needs_setup`，不能修改模式或擅自打开登录页面。
4. 观察时提交 `taskId` 与已读 `cursor`。0 表示尚未观察。新事件游标递增，可跳号，重复读取同一游标不能重新触发动作。任务归属来自当前应用、工作区或经过认证的本地连接，服务端每次检查。任务号本身不构成权限。
5. `next = wait` 表示保留任务。等待信任时只提醒一次。收到当前连接的真实回执后继续。`verify` 只允许核实原操作。`stop` 表示此次流程已给出终态，迟到的旧回执不得再写入。客户端超时、关闭观察流和用户取消任务须分别处理。

## 结果的含义

- `installed` 必须同时有 `verified: true`，由执行端依据系统安装记录、应用版本和身份出具。只要缺一项就不能报告成功。
- `current` 表示同版保留，`signatureChecked` 明确是否核验签名身份。不得伪造一次安装。
- `inspected`、`tested`、`signed` 分别指只读检查、临时试签和已验签的签名副本，均不包含安装。
- `needs_setup`、`denied`、`expired`、`cancelled`、`blocked` 表示不同的停止原因。`unverified` 表示提交结果仍未核实，不能据此重装。

## 还没有解决的部分

Schema 只限制消息结构。它不能证明原件、登录、签名、授权、调用方或回执真实。客户端不能提交事件来改变服务端状态。示例未定义对外传输、配对、身份协商、原件引用颁发、跨版本恢复或授权写入。能力协商失败时拒绝有副作用的命令。新协议破坏已有行为时应新增版本目录并保留旧版样例。

当前 DSHM 工具有独立的任务对象、注意事项、下载和端口恢复动作。这里只投影共同语义，不将草案字段直接传入 `haplink_run` 或 `haplink_follow`。实际安装仍使用[插件说明](../../README.md)。
