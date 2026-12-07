#!/bin/bash
# guard.sh — dsh-bnnrealme 守护脚本
#
# ═══════════════════════════════════════════════════════════════════════════
# 用途：独立于 DSH 进程树运行（用 setsid 启动），每 5 分钟检查 DSH 是否活着。
#   · DSH 活着 → 正常
#   · DSH 死了 + 有重启意图 → 恢复备份 + 重启
#   · DSH 死了 + 无重启意图 → 尝试普通重启
#   · 连续失败 3 次 → 停止，留告警文件
#
# ⚠️ 备份用 tar cf（不能用 tar czf，Android 无 gzip）
# ═══════════════════════════════════════════════════════════════════════════

APP="com.dsharnessmobile.shell"
ACTIVITY="com.dsharnessmobile.shell/.MainActivity"
# ★ 2026-12-01 开源化：路径改为可覆盖，不再写死 /sdcard/DSH。
#   其他部署（桌面/别的手机/容器）装上去时，写死的路径会指向不存在的地方。
#   优先 BNN_WORKSPACE_ROOT，其次常见位置探测，最后回退本机历史值。
WS="${BNN_WORKSPACE_ROOT:-}"
if [ -z "$WS" ]; then
  # ★ 2026-12-06 修复：2026-12-06 工作区重构后 Bot 挪到了 01-运行时/Bot，
  #   旧探测条件 [ -d "$WS/Bot" ] 恒不成立（只能靠 else 兜底碰巧蒙对 WS），
  #   而 INTENT_FILE / ALERT_FILE 仍拼着旧的 "$WS/Bot/..." —— 两个文件路径全失效：
  #   重启意图永远读不到、连续失败告警永远写不出来。这里改为逐层探测 Bot 实际位置。
  for _cand in "/sdcard/DSH" "$HOME/DSH" "${BNN_WORKSPACE_ROOT:-}"; do
    [ -z "$_cand" ] && continue
    if [ -d "$_cand/01-运行时/Bot" ] || [ -d "$_cand/Bot" ]; then WS="$_cand"; break; fi
  done
  [ -z "$WS" ] && WS="/sdcard/DSH"
fi

# Bot 根：兼容新旧两种布局（01-运行时/Bot 优先）
if [ -d "$WS/01-运行时/Bot" ]; then BOT="$WS/01-运行时/Bot"; else BOT="$WS/Bot"; fi

BACKUP_ROOT="$WS/.backup"
INTENT_FILE="$BOT/dshqqbot/.qqbot-extensions/data/restart-intent.json"
ALERT_FILE="$BOT/维护/autopilot/GUARD-ALERT.md"
MAX_FAIL=3

fail_count=0

log() {
  echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1"
}

# 检查 DSH 进程是否活着
is_alive() {
  pidof "$APP" >/dev/null 2>&1
}

# 恢复最近备份
restore_latest_backup() {
  log "恢复最近备份..."
  local latest
  latest=$(ls -d "$BACKUP_ROOT"/*/ 2>/dev/null | sort | tail -1)
  if [ -z "$latest" ]; then
    log "❌ 无备份可恢复"
    return 1
  fi
  local script="$latest/RESTORE.sh"
  if [ -f "$script" ]; then
    bash "$script" >/dev/null 2>&1
    log "✅ 已执行 $script"
    return 0
  fi
  log "❌ 备份目录无 RESTORE.sh"
  return 1
}

# 重启 DSH
restart_dsh() {
  log "重启 DSH..."
  su -c "am force-stop $APP" 2>/dev/null
  sleep 2
  su -c "am start -n $ACTIVITY" 2>/dev/null
}

# 主循环
log "=== guard.sh 启动 ==="
while true; do
  if is_alive; then
    # DSH 活着，重置失败计数
    if [ "$fail_count" -ne 0 ]; then
      log "DSH 已恢复（失败计数重置）"
      fail_count=0
    fi
  else
    fail_count=$((fail_count + 1))
    log "DSH 未运行（第 $fail_count 次）"

    if [ -f "$INTENT_FILE" ]; then
      log "发现重启意图文件，先恢复备份"
      restore_latest_backup
      rm -f "$INTENT_FILE"
    fi

    restart_dsh

    if [ "$fail_count" -ge "$MAX_FAIL" ]; then
      log "连续失败 $MAX_FAIL 次，停止重试"
      cat > "$ALERT_FILE" <<EOF
# 守护告警

时间：$(date '+%Y-%m-%d %H:%M:%S')

DSH 连续 $MAX_FAIL 次启动失败，守护已停止重试。

请手动处理：
1. 运行恢复脚本：bash $BACKUP_ROOT/*/RESTORE.sh
2. 或手动重启应用

备份位置：$BACKUP_ROOT
EOF
      log "已写告警文件 $ALERT_FILE"
      break
    fi
  fi

  sleep 300   # 5 分钟
done

log "=== guard.sh 退出 ==="
