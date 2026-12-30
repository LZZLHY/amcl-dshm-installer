# 从公开源码构建和验证

本仓根目录是 DSHM 插件的安装入口。开发者可独立完成以下检查，不依赖 AMCL 私有工程、仓外脚本、华为账号或真实设备。首次获取依赖需要网络，测试仅使用本地生成的样本和回环模拟连接。

## 1　插件和任务契约

验证基线为 Git、Node.js 22.20.0 和 npm 10.9.3。Windows 使用 PowerShell 7，Linux 可使用常规 shell。

```sh
git clone https://github.com/LZZLHY/haplink.git
cd haplink
npm ci --ignore-scripts --no-fund --no-audit
npm run check:distribution
npm test
npm run test:contracts
npm pack --ignore-scripts --dry-run
```

`npm test` 已包含契约测试。最后两个命令适合单独排查。`--jitless` 用于覆盖无 WebAssembly 的宿主路径，不能替代手机验收。`package-lock.json` 锁定测试依赖，运行时由 DSHM 提供其宿主 API。`private: true` 防止项目根包误发到 npm。

`check:distribution` 比较 Git 跟踪文件与 npm 计划打包的清单，检查入口、版本、许可、依赖来源和文档链接。新文件先按路径暂存。使用 `npm pack --ignore-scripts` 可生成本地检查用的压缩包。正常用户仍从 [DSHM 的 GitHub 插件入口](../README.md)安装。

## 2　离线签名联合测试

安装 Rust 1.101.0、对应宿主的链接工具和 CPython 3.13。使用独立 Python 虚拟环境。以下命令在仓库根目录执行，默认使用 Cargo 的 `native/target`。Windows 需要 MSVC C++ 构建工具。

```powershell
python -m venv native/target/host-venv
./native/target/host-venv/Scripts/Activate.ps1
python -m pip install --only-binary=:all: -r fixture/requirements.txt
cargo build --manifest-path native/Cargo.toml --locked --release --features host-fixtures
npm run test:native
```

在 Linux 上使用 `python3 -m venv native/target/host-venv` 并运行 `. native/target/host-venv/bin/activate`，其余命令相同。自定义输出目录时，设置 `CARGO_TARGET_DIR` 或用 `npm run test:native -- <host-executable>` 指定宿主测试文件。

[样包生成器](../fixture/unsigned.mjs)只构造含必要清单的 ZIP，不包含可运行应用。测试在编译输出旁建立独立临时目录，执行一次性身份、CMS、证书和 Profile 绑定、PKCS#8/P12、加密交换、签后副本校验及错误输入拒绝，结束后清理。测试不会注册设备、申请云端材料、调用模型或安装应用。

**不得将启用 `host-fixtures` 的可执行文件放入发布附件、插件或手机。** 如果需要对自有未签名包做额外测试，可运行 `node fixture/native-check.mjs <host-executable> <authorized-unsigned-hap> <private-test-dir>`。目录须为本人可写的隔离目录，不要公开内容。

## 3　重建已发布的 Linux ARM64 兼容工具

公开发布的 `engine-v0.3.0-arm64` 使用 Windows x64 MSVC 宿主、Rust 1.101.0、Linux ARM64 musl 目标与 rust-lld。先安装 rustup 和所需 MSVC 工具。PowerShell 7 中执行以下命令。

```powershell
rustup toolchain install 1.101.0 --profile minimal --target aarch64-unknown-linux-musl
$env:RUSTUP_TOOLCHAIN = '1.101.0'
./scripts/build-engine.ps1
```

脚本从仓内锁文件构建生产程序，隔离目标 sysroot，移除本机路径并强制对比[插件中的固定摘要](../lib/guest.js)。失败时检查工具链、依赖与源码差异，不要直接改写期望值。其他平台能否生成相同字节须另外验证。

- [0.3.0 发布附件](https://github.com/LZZLHY/haplink/releases/tag/engine-v0.3.0-arm64) 中的 `hap-lab-arm64` 是 DSHM 兼容程序，不是鸿蒙 HAP 或 Windows 客户端。
- 该版本预期 SHA-256 为 `dbdacfe334a492c116b3377097da4032d4ea4e2792d4b4b9dc6df9358dd8e44e`。
- 发布新的引擎版本时，更新本节、程序固定摘要和对应依赖声明。校验程序的可重建性与验证用户签名的 HAP 是两个独立步骤。

## 4　发布与回退

1. 从干净的公开提交构建，记录提交号、宿主与目标平台、锁文件、工具链和测试结论。插件、兼容引擎及未来 SDK 独立编号。文档修订不占用新的运行时版本。
2. 复核仓库与实际发行清单。个人材料、设备标识、真实 HAP、调试日志、私有路径和测试版签名程序均不得进入附件。随发行物附适用许可与第三方声明。
3. 在受影响的平台验证首装与升级。至少覆盖手动、AI、信任等待、同版保留、错签拒绝和结果待核实。记录真实系统结果，明确尚未执行的部分。
4. 每个版本发布时指向对应提交并提供摘要，标明原件与用户签后副本的区别。发现问题先停止受影响分发，回退代码并重新发布修订版。不得自动降级或删除用户设备上的应用及密钥。
