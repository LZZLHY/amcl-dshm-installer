# haplink

[中文](../README.md) · [Apache-2.0](../LICENSE) · [Architecture](architecture.md) · [Roadmap](roadmap.md) · [Contributing](../CONTRIBUTING.md) · [Security](../SECURITY.md)

haplink is an open-source project for signing, installing and updating HarmonyOS apps locally. The available client is a **DSHM plugin** for phones and tablets. You can use the built-in workbench without a model, or ask DeepSeek to handle an authorized task.

We want open-source maintainers to be able to add a reliable “Check for updates” action without implementing certificate management, HAP verification and installation recovery in every app. The planned SDK will be scoped to the calling app. The [task contract](../contracts/v0.1/README.md) is a testable design draft. There is no published SDK, standalone HarmonyOS app, Windows client, desktop DeepSeek Harness plugin or MCP server yet.

## Get started

1. Install [DSHM](https://github.com/sol5766/dshm) from AppGallery. Enable developer mode and wireless debugging on your own device. Use a trusted network and connect to the local debugging port in DSHM.
2. Open the plugin manager, add `https://github.com/LZZLHY/haplink`, verify the repository owner and package ID `dsh-haplink`, then install and enable it.
3. Open haplink in the sidebar. Select an authorized unsigned HAP or paste a public GitHub repository, release or asset URL. Check the app identity, version and permission changes before proceeding.
4. Sign in on Huawei's official page if required. Confirm system trust on the device only for the connection you requested. Wait for the system result. A signed file or a submitted installation alone does not establish success.

The manual and assistant routes share the same checks. The plugin currently handles supported single-entry Stage HAPs. The Linux ARM64 helper in Releases is a compatibility tool, not an app installer. Never provide passwords, private keys, developer material, login callbacks or device identifiers in chat or public issues.

## Build from source

From a clean clone with Node.js 22.20.0 and npm 10, run these commands.

```sh
npm ci --ignore-scripts
npm run check:distribution
npm test
```

See the [build guide](build.md) for the optional native signing test with synthetic inputs and the pinned ARM64 build. No personal certificate, maintainer account or private application repository is needed for the host tests. Live installation requires separate authorization and device verification.

Original work is licensed under [Apache-2.0](../LICENSE). See [NOTICE](../NOTICE) and [third-party notices](../THIRD_PARTY_NOTICES.md).
