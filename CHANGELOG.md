# Changelog

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/)。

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
