package com.jotbill.app.importing

import com.jotbill.app.data.entity.AuditEntryEntity
import org.json.JSONObject

/**
 * 导入审计的逆序回滚排序（[ImportUndo] 与 [ImportEngine.cleanupPartialBatch] 共用）。
 *
 * [com.jotbill.app.data.dao.AuditEntryDao.getByEntityTypeAndOperator] 返回
 * `created_at ASC, id ASC`。直接 `sortedByDescending { createdAt }` 是稳定排序：
 * 同一毫秒内的多条合并审计仍保持 id 升序（version 2 的审计在前、version 3 在后）。
 * 回滚时先应用 version 2 的 old_value（v1），再应用 version 3 的 old_value（v2），
 * 最终停留在 v2 —— 既不是撤销前的 v3，也不是最初的 v1，余额也随之错位。
 *
 * 正确顺序：`createdAt DESC` 之后，同毫秒内按 **oldValue.version DESC** 排列，
 * 保证从最新一次合并逐级回退到最早版本（v3 → v2 → v1）。oldValue 无法解析时
 * 回退为审计 id 降序（即 DAO 原始 `created_at ASC, id ASC` 的完全逆序）。
 * import_create 没有 version，排在同毫秒的 import_merge 之后：先回滚合并，
 * 最后再删除新建账单。
 */
internal object ImportAuditRollbackOrder {
    fun sort(entries: List<AuditEntryEntity>): List<AuditEntryEntity> =
        entries.sortedWith(
            compareByDescending<AuditEntryEntity> { it.createdAt }
                .thenByDescending { oldValueVersion(it) ?: Int.MIN_VALUE }
                .thenByDescending { it.id }
        )

    /** 合并审计的 oldValue 是合并前账单快照，其 version 即本次需要回退到的版本。 */
    private fun oldValueVersion(entry: AuditEntryEntity): Int? {
        if (entry.action != "import_merge") return null
        val raw = entry.oldValue ?: return null
        return runCatching {
            val json = JSONObject(raw)
            if (!json.has("version") || json.isNull("version")) {
                null
            } else {
                json.optInt("version", -1).takeIf { it >= 0 }
            }
        }.getOrNull()
    }
}
