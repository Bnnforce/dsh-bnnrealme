# dsh-bnnrealme

> ⚠️ **本仓库已归档（2026-12-09）**
>
> 功能已迁移到 [dsh-bnnbotbox](https://github.com/Bnnforce/dsh-bnnbotbox) 的 `lib/autopilot/`。

## 为什么归档

盘查后发现本插件的核心能力（自主编排 / 方向卡 / 自主造物）**实测零产出**：

| 能力 | 执行次数 | 实际产出 |
|---|---|---|
| 自主造物 | 184 次 | 0（55 次 `no-route`、48 次 `no-plan`） |
| 自主维护 | 58 次 | 0（只报 `healthy:true`） |
| 自主编排 | — | 12-05 后无产出 |

同时，**真正在工作的部分**（日报 / 自检 / 上游检查 / 安全重启）
不需要单独一个插件 —— 迁进主插件更省维护成本。

## 迁走了什么

| 模块 | 去向 |
|---|---|
| `report.mjs` 日报 | `dsh-bnnbotbox/lib/autopilot/report.mjs` |
| `selfcheck.mjs` 自检 | `dsh-bnnbotbox/lib/autopilot/selfcheck.mjs` |
| `upstream.mjs` 上游检查 | `dsh-bnnbotbox/lib/autopilot/upstream.mjs` |
| `repo-sync.mjs` 版本同步 | `dsh-bnnbotbox/lib/autopilot/repo-sync.mjs` |
| `restart.mjs` 安全重启 | `dsh-bnnbotbox/lib/autopilot/restart.mjs` |
| `schedule.mjs` 调度 | `dsh-bnnbotbox/lib/autopilot/schedule.mjs` |
| `paths.mjs` 路径 | `dsh-bnnbotbox/lib/autopilot/paths.mjs` |

**没迁的**：`autonomy.mjs`（自主编排）—— 实测无产出，直接删除。

## 行为变化

迁移后有一处主动收窄：

> **只查不升。** 旧实现配置 `autoUpgrade=true` 时会自动执行上游升级；
> 现在只写进日报，由主人决定 —— 主人不在场时不该改用户的插件目录。

## 历史

- v0.9.0（2026-12-07）是本仓库最后一个版本
- 完整变更记录见 [CHANGELOG.md](./CHANGELOG.md)

## 许可证

MIT，见 [LICENSE](./LICENSE)。
