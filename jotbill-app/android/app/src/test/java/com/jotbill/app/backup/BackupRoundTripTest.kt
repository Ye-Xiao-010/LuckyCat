package com.jotbill.app.backup

import android.app.Application
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.jotbill.app.data.JotBillDatabase
import com.jotbill.app.data.entity.AccountEntity
import com.jotbill.app.data.entity.BillEntity
import com.jotbill.app.data.entity.CategoryEntity
import com.jotbill.app.data.entity.ImportBatchEntity
import com.jotbill.app.data.entity.RuleEntity
import com.jotbill.app.importing.ImportEngine
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.security.MessageDigest
import java.util.Locale

/**
 * 备份往返的字段完整性回归测试（Robolectric + Room 内存库）。
 *
 * 已锁定缺陷：
 * 1. readSnapshot/insertBills 遗漏 field_locks 与 import_record_id —— 恢复后
 *    用户字段锁与导入去重键静默丢失；
 * 2. readSnapshot/insertCategories 遗漏 parent_id —— 恢复后子分类全部变顶级，
 *    两级分类层级与父分类上卷统计丢失；
 * 3. readSnapshot/insertRules 遗漏 hit_count 与 source —— 恢复后规则命中次数归零、
 *    from_correction 来源丢失。
 *
 * 同时锁定向后兼容：旧 v1 备份不含上述后加键时必须仍能恢复，并回退默认值
 * （parentId=null / hitCount=0 / source=manual）；非法值（悬空父分类、自引用、
 * 负命中次数）必须在 parse 校验阶段被拒绝。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class BackupRoundTripTest {

    private lateinit var database: JotBillDatabase
    private lateinit var context: Application
    private lateinit var manager: BackupManager

    @Before
    fun setUp() {
        context = ApplicationProvider.getApplicationContext<Application>()
        database = Room.inMemoryDatabaseBuilder(context, JotBillDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        manager = BackupManager(database)
    }

    @After
    fun tearDown() {
        database.close()
    }

    private fun insertAccountAndBill() = runBlocking {
        database.accountDao().insert(
            AccountEntity(
                id = "acc-1", name = "现金", subtype = "cash", kind = "asset",
                initialBalanceMinor = 0L, currentBalanceMinor = 1000L, currency = "CNY",
                icon = null, color = null, sortOrder = 0, isActive = true,
                createdAt = 1L, updatedAt = 1L
            )
        )
        database.billDao().insert(
            BillEntity(
                id = "bill-1", amountMinor = 500L, type = "expense",
                occurredAt = 1_000_000L, description = null, categoryId = null,
                accountId = "acc-1", targetAccountId = null, platform = "微信支付",
                merchant = "KFC", productDescription = null, sourceType = "import",
                originalTransactionId = null, orderId = "order-1",
                createdAt = 1L, updatedAt = 1L, version = 1,
                fieldLocks = """["platform","merchant"]""",
                importRecordId = "import-record-1"
            )
        )
    }

    private fun category(id: String, name: String, parentId: String? = null) =
        CategoryEntity(
            id = id, name = name, type = "expense", icon = null, color = null,
            isDefault = false, sortOrder = 0, createdAt = 1L, updatedAt = 1L,
            parentId = parentId
        )

    private fun rule(
        hitCount: Int = 0,
        source: String = RuleEntity.SOURCE_MANUAL
    ) = RuleEntity(
        id = "rule-1", name = "星巴克归类", condition = "merchant",
        conditionValue = "星巴克", action = "set_category", actionValue = "cat-child",
        priority = 10, isActive = true, hitCount = hitCount, source = source,
        createdAt = 1L, updatedAt = 1L
    )

    private fun insertHierarchyAndRule() = runBlocking {
        database.categoryDao().insert(category("cat-parent", "餐饮"))
        database.categoryDao().insert(category("cat-child", "早餐", parentId = "cat-parent"))
        database.ruleDao().insert(
            rule(hitCount = 7, source = RuleEntity.SOURCE_FROM_CORRECTION)
        )
    }

    /** 导入链路需要能按支付方式匹配到账户，否则行会转待确认而不创建账单。 */
    private fun insertAccountForImport() = runBlocking {
        database.accountDao().insert(
            AccountEntity(
                id = "acc-import", name = "零钱", subtype = "e_wallet", kind = "asset",
                initialBalanceMinor = 10_000L, currentBalanceMinor = 10_000L, currency = "CNY",
                icon = null, color = null, sortOrder = 0, isActive = true,
                createdAt = 1L, updatedAt = 1L
            )
        )
    }

    /** 最小可导入的微信 CSV（官方表头 + 一笔支出）。 */
    private fun wechatCsvFile(): File {
        val file = File.createTempFile("jotbill-import-", ".csv")
        file.writeText(
            "微信支付账单明细,,,,,,,,,,\n" +
                "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注\n" +
                "2024-01-02 10:30:00,商户消费,测试商户,午餐,支出,12.00,零钱,支付成功," +
                "4200000001202401020000000001,M2024010200001,\n"
        )
        return file
    }

    /** 向备份 JSON 追加一条分类，并同步 recordSummary 的 categoryCount/totalCount。 */
    private fun addCategoryRow(root: JSONObject, id: String, parentId: String?, type: String) {
        root.getJSONObject("data").getJSONArray("categories").put(
            JSONObject().apply {
                put("id", id)
                put("name", "孙分类")
                put("type", type)
                put("icon", JSONObject.NULL)
                put("color", JSONObject.NULL)
                put("isDefault", false)
                put("sortOrder", 0)
                put("createdAt", 1L)
                put("updatedAt", 1L)
                put("parentId", parentId ?: JSONObject.NULL)
            }
        )
        val summary = root.getJSONObject("recordSummary")
        summary.put("categoryCount", summary.getInt("categoryCount") + 1)
        summary.put("totalCount", summary.getInt("totalCount") + 1)
    }

    @Test
    fun roundTripPreservesFieldLocksAndImportRecordId() = runBlocking {
        insertAccountAndBill()

        // 1. 创建备份
        val backup = manager.createBackup(encrypt = false)

        // 2. 解析备份（校验通过）
        val parsed = manager.parse(backup.bytes, "test.jotbill")
        assertEquals("backup_created_at 校验", backup.createdAt, parsed.createdAt)

        // 3. 覆盖恢复
        manager.executeRestore(parsed, "overwrite")

        // 4. 断言字段保留
        val restored = database.billDao().getById("bill-1")
        assertNotNull("账单应恢复", restored)
        assertEquals("field_locks 应保留", """["platform","merchant"]""", restored!!.fieldLocks)
        assertEquals("import_record_id 应保留", "import-record-1", restored.importRecordId)
    }

    @Test
    fun roundTripPreservesCategoryParentId() = runBlocking {
        insertHierarchyAndRule()

        val parsed = manager.parse(manager.createBackup(encrypt = false).bytes, "test.jotbill")
        manager.executeRestore(parsed, "overwrite")

        val restoredParent = database.categoryDao().getById("cat-parent")
        val restoredChild = database.categoryDao().getById("cat-child")
        assertNotNull("父分类应恢复", restoredParent)
        assertNotNull("子分类应恢复", restoredChild)
        assertNull("顶级分类 parentId 应为 null", restoredParent!!.parentId)
        assertEquals("子分类 parentId 应完整保留", "cat-parent", restoredChild!!.parentId)
    }

    @Test
    fun roundTripPreservesRuleHitCountAndSource() = runBlocking {
        insertHierarchyAndRule()

        val parsed = manager.parse(manager.createBackup(encrypt = false).bytes, "test.jotbill")
        manager.executeRestore(parsed, "overwrite")

        val restored = database.ruleDao().getById("rule-1")
        assertNotNull("规则应恢复", restored)
        assertEquals("hit_count 应保留", 7, restored!!.hitCount)
        assertEquals(
            "source 应保留",
            RuleEntity.SOURCE_FROM_CORRECTION,
            restored.source
        )
    }

    /**
     * H2：覆盖恢复必须同步清理 import_batches。
     *
     * 死局场景：备份 A（无导入批次）→ 导入批次 B（留下 COMPLETED 批次与
     * file_hash 唯一锁）→ 恢复 A。恢复清空了 bills/audit_entries，但若保留
     * import_batches，则撤销 B 报 AUDIT_MISSING、重导同一文件又撞
     * DUPLICATE_FILE，用户永久无法恢复该文件。修复后恢复事务内清空批次，
     * 同一文件可正常重新导入。
     */
    @Test
    fun overwriteRestoreClearsImportBatchesAndAllowsReimportingSameFile() = runBlocking {
        insertAccountForImport()
        // 备份 A 必须在导入前生成（备份文件本身不包含 import_batches）。
        val backupA = manager.parse(
            manager.createBackup(encrypt = false).bytes,
            "before-import.jotbill"
        )
        val file = wechatCsvFile()
        val engine = ImportEngine(context, database)

        // 执行真实导入批次 B：账户匹配成功，行应入账并创建 COMPLETED 批次。
        val first = engine.execute(file.absolutePath, null, null)
        assertEquals("首次导入应成功", "import_succeeded", first.getString("status"))
        val fileHash = first.getString("fileHash")
        assertEquals(
            "导入后应留下 COMPLETED 批次",
            ImportBatchEntity.STATUS_COMPLETED,
            database.importBatchDao().findByFileHash(fileHash)?.status
        )

        // 恢复备份 A（覆盖策略）。
        manager.executeRestore(backupA, "overwrite")

        assertNull(
            "覆盖恢复后旧批次必须被清理，否则 file_hash 锁永久残留",
            database.importBatchDao().findByFileHash(fileHash)
        )
        assertTrue(
            "import_batches 应整体清空（恢复后无可撤销的历史批次）",
            database.importBatchDao().getPage(limit = 1000, offset = 0).isEmpty()
        )

        // 同一文件重新导入：不得再报 DUPLICATE_FILE。
        val second = engine.execute(file.absolutePath, null, null)
        assertEquals(
            "恢复后同一文件必须可重新导入（不得 DUPLICATE_FILE 死局）",
            "import_succeeded",
            second.getString("status")
        )
        assertEquals("重新导入的仍是同一文件", fileHash, second.getString("fileHash"))
    }

    @Test
    fun twoNodeParentCycleIsRejected() = runBlocking {
        insertHierarchyAndRule()
        val root = backupJson()
        // cat-parent.parentId = cat-child，而 cat-child.parentId = cat-parent ⇒ A↔B 环。
        root.getJSONObject("data").getJSONArray("categories")
            .rowById("cat-parent")
            .put("parentId", "cat-child")

        val error = assertThrows(BackupManager.BackupException::class.java) {
            manager.parse(bytesWithRecomputedChecksum(root), "cycle.jotbill")
        }
        assertEquals("BACKUP_VALIDATION_FAILED", error.code)
    }

    @Test
    fun threeLevelNestingIsRejected() = runBlocking {
        insertHierarchyAndRule()
        val root = backupJson()
        addCategoryRow(root, id = "cat-grand", parentId = "cat-child", type = "expense")

        val error = assertThrows(BackupManager.BackupException::class.java) {
            manager.parse(bytesWithRecomputedChecksum(root), "three-level.jotbill")
        }
        assertEquals("BACKUP_VALIDATION_FAILED", error.code)
    }

    @Test
    fun blankParentIdIsRejected() = runBlocking {
        insertHierarchyAndRule()
        val root = backupJson()
        root.getJSONObject("data").getJSONArray("categories")
            .rowById("cat-child")
            .put("parentId", "")

        val error = assertThrows(BackupManager.BackupException::class.java) {
            manager.parse(bytesWithRecomputedChecksum(root), "blank-parent.jotbill")
        }
        assertEquals("BACKUP_VALIDATION_FAILED", error.code)
    }

    @Test
    fun parentChildTypeMismatchIsRejected() = runBlocking {
        insertHierarchyAndRule()
        val root = backupJson()
        // 父分类 expense，子分类改为 income：与 DataModule 的父子同类型约束冲突。
        root.getJSONObject("data").getJSONArray("categories")
            .rowById("cat-child")
            .put("type", "income")

        val error = assertThrows(BackupManager.BackupException::class.java) {
            manager.parse(bytesWithRecomputedChecksum(root), "parent-type.jotbill")
        }
        assertEquals("BACKUP_VALIDATION_FAILED", error.code)
    }

    @Test
    fun legacyBackupWithoutNewFieldsRestoresDefaults() = runBlocking {
        insertHierarchyAndRule()
        val root = backupJson()
        val data = root.getJSONObject("data")
        forEachRow(data.getJSONArray("categories")) { row -> row.remove("parentId") }
        forEachRow(data.getJSONArray("rules")) { row ->
            row.remove("hitCount")
            row.remove("source")
        }

        val parsed = manager.parse(bytesWithRecomputedChecksum(root), "legacy-v1.jotbill")
        manager.executeRestore(parsed, "overwrite")

        val restoredChild = database.categoryDao().getById("cat-child")
        val restoredRule = database.ruleDao().getById("rule-1")
        assertNotNull(restoredChild)
        assertNotNull(restoredRule)
        assertNull("旧备份缺 parentId 应回退为顶级分类", restoredChild!!.parentId)
        assertEquals("旧备份缺 hitCount 应回退为 0", 0, restoredRule!!.hitCount)
        assertEquals(
            "旧备份缺 source 应回退为 manual",
            RuleEntity.SOURCE_MANUAL,
            restoredRule.source
        )
    }

    @Test
    fun danglingParentIdIsRejected() = runBlocking {
        insertHierarchyAndRule()
        val root = backupJson()
        root.getJSONObject("data").getJSONArray("categories")
            .rowById("cat-child")
            .put("parentId", "missing-parent")

        val error = assertThrows(BackupManager.BackupException::class.java) {
            manager.parse(bytesWithRecomputedChecksum(root), "bad-parent.jotbill")
        }
        assertEquals("BACKUP_VALIDATION_FAILED", error.code)
    }

    @Test
    fun selfReferencingParentIdIsRejected() = runBlocking {
        insertHierarchyAndRule()
        val root = backupJson()
        root.getJSONObject("data").getJSONArray("categories")
            .rowById("cat-child")
            .put("parentId", "cat-child")

        val error = assertThrows(BackupManager.BackupException::class.java) {
            manager.parse(bytesWithRecomputedChecksum(root), "self-parent.jotbill")
        }
        assertEquals("BACKUP_VALIDATION_FAILED", error.code)
    }

    @Test
    fun negativeHitCountIsRejected() = runBlocking {
        insertHierarchyAndRule()
        val root = backupJson()
        root.getJSONObject("data").getJSONArray("rules")
            .rowById("rule-1")
            .put("hitCount", -1)

        val error = assertThrows(BackupManager.BackupException::class.java) {
            manager.parse(bytesWithRecomputedChecksum(root), "bad-hit-count.jotbill")
        }
        assertEquals("BACKUP_VALIDATION_FAILED", error.code)
    }

    // ── 备份 JSON 构造辅助（改动 data 后必须重算 checksum 才能通过 parse 校验）──

    private suspend fun backupJson(): JSONObject =
        JSONObject(String(manager.createBackup(encrypt = false).bytes, Charsets.UTF_8))

    private fun bytesWithRecomputedChecksum(root: JSONObject): ByteArray {
        root.remove("checksum")
        val checksum = sha256(canonicalJson(root).toByteArray(Charsets.UTF_8))
        root.put("checksum", checksum)
        return (root.toString() + "\n").toByteArray(Charsets.UTF_8)
    }

    /** 与 BackupManager.canonicalJson 同口径：对象键排序、数组保序、数字/布尔用 toString。 */
    private fun canonicalJson(value: Any?): String = when (value) {
        null, JSONObject.NULL -> "null"
        is JSONObject -> {
            val keys = mutableListOf<String>()
            val iterator = value.keys()
            while (iterator.hasNext()) keys += iterator.next()
            keys.sort()
            keys.joinToString(prefix = "{", postfix = "}") { key ->
                JSONObject.quote(key) + ":" + canonicalJson(value.opt(key))
            }
        }
        is JSONArray -> {
            (0 until value.length()).joinToString(prefix = "[", postfix = "]") { index ->
                canonicalJson(value.opt(index))
            }
        }
        is String -> JSONObject.quote(value)
        is Number, is Boolean -> value.toString()
        else -> JSONObject.quote(value.toString())
    }

    private fun sha256(bytes: ByteArray): String = MessageDigest
        .getInstance("SHA-256")
        .digest(bytes)
        .joinToString(separator = "") { byte -> "%02x".format(Locale.US, byte.toInt() and 0xff) }

    private fun forEachRow(rows: JSONArray, block: (JSONObject) -> Unit) {
        for (index in 0 until rows.length()) block(rows.getJSONObject(index))
    }

    private fun JSONArray.rowById(id: String): JSONObject {
        for (index in 0 until length()) {
            val row = getJSONObject(index)
            if (row.getString("id") == id) return row
        }
        throw AssertionError("备份中找不到 id=$id 的记录")
    }
}
