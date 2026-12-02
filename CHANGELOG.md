# Changelog

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)。

## [0.5.0] - 2026-12-02

### 新增

- **真实测试套件** `test/run-all.mjs` —— 18 个断言

  原来 `package.json` 的 test 是：
  ```json
  "test": "node test/run-all.mjs 2>/dev/null || echo \"no test dir\""
  ```
  而该包**根本没有 test 目录** —— `2>/dev/null` 藏错误，`|| echo` 永远返回 0。
  CI 接 `npm test` 会**假绿**。

  现在：
  - 建了真实测试，覆盖 `dayKeyOf` 跨零点、`parseAt` 合法性、`dueAtOf` 跨天、
    `fingerprintOf` 归一化、`workspaceRoot` 推导
  - `package.json` 改为 `"test": "node test/run-all.mjs"`（失败会真的失败）

### 修复

- **`autonomyEnabled` 面板不可见**：`config.js` 有 schema 但 `settings-route.js` 的 FIELDS 没有
  已补进面板（13 → 14 项）

### 验证

测试 18/18 通过

---
## [0.3.2] - 2026-11-29

### 新增 DSH 设置面板 + Config schema

- 详见仓库提交记录


## [0.1.0] - 2026-11-27

### Added

- 初始版本：自治调度器骨架
- 每日自检（跑三个脚本，解析退出码）
- 上游升级检查（patch 级自动升，minor/major 只报告）
- 日报生成
- 守护脚本 guard.sh（setsid 独立运行）
- 三个命令：自治状态 / 自治日报 / 自治回滚
