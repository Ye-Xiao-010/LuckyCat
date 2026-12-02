package com.jotbill.app.importing

import android.app.Application
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.jotbill.app.data.JotBillDatabase
import com.jotbill.app.data.entity.AccountEntity
import com.jotbill.app.data.entity.AuditEntryEntity
import com.jotbill.app.data.entity.BillEntity
import com.jotbill.app.data.entity.ImportBatchEntity
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 导入撤销的审计缺失保护（Robolectric + Room 内存库）。
 *
 * 审查发现缺陷：覆盖式备份恢复会整表清空 `audit_entries`，但 `import_batches`
 * 的计数（imported_count 等）仍保留。此时撤销批次查不到任何审计记录，
 * 旧逻辑跳过全部回滚后直接把批次标成 UNDONE —— 账单与余额分毫未动，
 * 用户却看到"撤销成功"。修复后必须在同一事务内抛 AUDIT_MISSING 并保持
 * 批次原状态（COMPLETED）。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class ImportUndoTest {

    private lateinit var database: JotBillDatabase
    private lateinit var engine: ImportEngine
    private lateinit var undo: ImportUndo

    @Before
    fun setUp() {
        val context = ApplicationProvider.getApplicationContext<Application>()
        database = Room.inMemoryDatabaseBuilder(context, JotBillDatabase::class.java)
            .allowMainThreadQueries()
            .build()
        engine = ImportEngine(context, database)
        undo = ImportUndo(database, engine)
    }

    @After
    fun tearDown() {
        database.close()
    }

    private fun batch(
        importedCount: Int = 0,
        mergedCount: Int = 0,
        pendingCount: Int = 0,
        skippedCount: Int = 0
    ) = ImportBatchEntity(
        id = "batch-1",
        fileHash = "hash-1",
        source = "alipay",
        format = "csv",
        formatVersion = "1",
        importerVersion = ImportBatchEntity.IMPORTER_VERSION,
        status = ImportBatchEntity.STATUS_COMPLETED,
        totalRecords = importedCount + mergedCount + pendingCount + skippedCount,
        validRecords = importedCount + mergedCount + pendingCount,
        importedCount = importedCount,
        mergedCount = mergedCount,
        skippedCount = skippedCount,
        pendingCount = pendingCount,
        createdAt = 1L,
        updatedAt = 1L,
        completedAt = 1L
    )

    private fun bill(id: String) = BillEntity(
        id = id, amountMinor = 1_000L, type = "expense", occurredAt = 1_000_000L,
        description = null, categoryId = null, accountId = null, targetAccountId = null,
        platform = null, merchant = null, productDescription = null, sourceType = "import",
        originalTransactionId = null, orderId = null,
        createdAt = 1L, updatedAt = 1L, version = 1
    )

    private fun importCreateAudit(billId: String) = AuditEntryEntity(
        id = "$billId:import_create",
        entityType = "bill",
        entityId = billId,
        action = "import_create",
        fieldName = null,
        oldValue = null,
        newValue = null,
        operator = "batch-1",
        createdAt = 10L
    )

    @Test
    fun clearedAuditTableThrowsAuditMissingAndKeepsBatchCompleted() = runBlocking {
        // 批次计数证明写过 3 条账单，但模拟备份恢复清空了 audit_entries。
        database.importBatchDao().insert(batch(importedCount = 3))

        val error = runCatching { undo.undoLatestCompleted("batch-1") }.exceptionOrNull()

        assertTrue("应抛出 UndoException，实际: $error", error is ImportUndo.UndoException)
        assertEquals("AUDIT_MISSING", (error as ImportUndo.UndoException).code)
        val persisted = database.importBatchDao().getById("batch-1")
        assertNotNull(persisted)
        assertEquals(
            "审计缺失时批次状态必须保持 COMPLETED，不得标记 UNDONE",
            ImportBatchEntity.STATUS_COMPLETED,
            persisted!!.status
        )
    }

    @Test
    fun mergedBatchWithoutAuditsIsAlsoRejected() = runBlocking {
        database.importBatchDao().insert(batch(mergedCount = 2))

        val error = runCatching { undo.undoLatestCompleted("batch-1") }.exceptionOrNull()

        assertTrue(error is ImportUndo.UndoException)
        assertEquals("AUDIT_MISSING", (error as ImportUndo.UndoException).code)
        assertEquals(
            ImportBatchEntity.STATUS_COMPLETED,
            database.importBatchDao().getById("batch-1")!!.status
        )
    }

    @Test
    fun batchWithNoWrittenDataStillMarksUndone() = runBlocking {
        // 只跳过的批次没有可回滚数据，空审计是合法状态，不得误报 AUDIT_MISSING。
        database.importBatchDao().insert(batch(skippedCount = 5))

        val result = undo.undoLatestCompleted("batch-1")

        assertEquals(ImportBatchEntity.STATUS_UNDONE, result.status)
        assertEquals(
            ImportBatchEntity.STATUS_UNDONE,
            database.importBatchDao().getById("batch-1")!!.status
        )
    }

    @Test
    fun undoWithAuditDeletesImportedBill() = runBlocking {
        database.billDao().insert(bill("bill-1"))
        database.auditEntryDao().insert(importCreateAudit("bill-1"))
        database.importBatchDao().insert(batch(importedCount = 1))

        val result = undo.undoLatestCompleted("batch-1")

        assertEquals(ImportBatchEntity.STATUS_UNDONE, result.status)
        assertEquals(1, result.deletedCount)
        assertNull("导入新建账单应被删除", database.billDao().getById("bill-1"))
        assertEquals(
            ImportBatchEntity.STATUS_UNDONE,
            database.importBatchDao().getById("batch-1")!!.status
        )
    }

    // ── H1：同一毫秒多次 import_merge 的逆序回滚 ──────────────────────────

    /**
     * 构造 v1 → v2 → v3 的合并链，两条 import_merge 审计的 createdAt 完全相同
     * （模拟同一毫秒内连续合并）。账户余额停在 v3 入账后的 8,000：
     * 10,000 − 1,000(v1) + 1,000 − 1,500(v2) + 1,500 − 2,000(v3) = 8,000。
     */
    private suspend fun seedSameMillisecondMergeChain() {
        val v1 = mergeBill(version = 1, amountMinor = 1_000L, updatedAt = 1L)
        val v2 = mergeBill(version = 2, amountMinor = 1_500L, updatedAt = 2L)
        val v3 = mergeBill(version = 3, amountMinor = 2_000L, updatedAt = 3L)
        database.accountDao().insert(
            AccountEntity(
                id = "acc-1", name = "零钱", subtype = "e_wallet", kind = "asset",
                initialBalanceMinor = 10_000L, currentBalanceMinor = 8_000L, currency = "CNY",
                icon = null, color = null, sortOrder = 0, isActive = true,
                createdAt = 1L, updatedAt = 1L
            )
        )
        database.billDao().insert(v3)
        // DAO 返回 created_at ASC, id ASC ⇒ 同毫秒下 v2 的审计排在 v3 之前。
        // 修复前稳定降序保持该顺序，先回滚 v2 再回滚 v3，最终停在 v2。
        database.auditEntryDao().insert(mergeAudit(v1, v2, version = 2, createdAt = 1_000L))
        database.auditEntryDao().insert(mergeAudit(v2, v3, version = 3, createdAt = 1_000L))
    }

    private fun mergeBill(version: Int, amountMinor: Long, updatedAt: Long) = BillEntity(
        id = "bill-1", amountMinor = amountMinor, type = "expense", occurredAt = 1_000_000L,
        description = null, categoryId = null, accountId = "acc-1", targetAccountId = null,
        platform = "微信支付", merchant = "测试商户", productDescription = null,
        sourceType = "import", originalTransactionId = null, orderId = null,
        createdAt = 1L, updatedAt = updatedAt, version = version
    )

    private fun mergeAudit(
        old: BillEntity,
        new: BillEntity,
        version: Int,
        createdAt: Long
    ) = AuditEntryEntity(
        id = "${old.id}:import-merge:batch-1:$version",
        entityType = "bill",
        entityId = old.id,
        action = "import_merge",
        fieldName = null,
        oldValue = billJson(old),
        newValue = billJson(new),
        operator = "batch-1",
        createdAt = createdAt
    )

    private fun billJson(bill: BillEntity): String = JSONObject().apply {
        put("id", bill.id)
        put("amountMinor", bill.amountMinor)
        put("type", bill.type)
        put("occurredAt", bill.occurredAt)
        put("description", bill.description ?: JSONObject.NULL)
        put("categoryId", bill.categoryId ?: JSONObject.NULL)
        put("accountId", bill.accountId ?: JSONObject.NULL)
        put("targetAccountId", bill.targetAccountId ?: JSONObject.NULL)
        put("platform", bill.platform ?: JSONObject.NULL)
        put("merchant", bill.merchant ?: JSONObject.NULL)
        put("productDescription", bill.productDescription ?: JSONObject.NULL)
        put("sourceType", bill.sourceType)
        put("originalTransactionId", bill.originalTransactionId ?: JSONObject.NULL)
        put("orderId", bill.orderId ?: JSONObject.NULL)
        put("createdAt", bill.createdAt)
        put("updatedAt", bill.updatedAt)
        put("version", bill.version)
        put("fieldLocks", bill.fieldLocks)
        put("importRecordId", bill.importRecordId ?: JSONObject.NULL)
    }.toString()

    @Test
    fun undoRollsBackSameMillisecondMergesFromNewestVersionToOriginal() = runBlocking {
        seedSameMillisecondMergeChain()
        database.importBatchDao().insert(batch(mergedCount = 2))

        val result = undo.undoLatestCompleted("batch-1")

        assertEquals(ImportBatchEntity.STATUS_UNDONE, result.status)
        assertEquals("两条合并审计都应回滚", 2, result.rollbackCount)
        val restored = database.billDao().getById("bill-1")
        assertNotNull("账单应仍在（回滚合并，不删除）", restored)
        assertEquals("必须回滚到最初版本 v1，而非中间版本 v2", 1, restored!!.version)
        assertEquals("金额必须恢复为 v1", 1_000L, restored.amountMinor)
        assertEquals(
            "余额必须精确回到 v1 入账后的状态",
            9_000L,
            database.accountDao().getById("acc-1")!!.currentBalanceMinor
        )
    }

    @Test
    fun cleanupPartialBatchRollsBackSameMillisecondMergesFromNewestVersion() = runBlocking {
        seedSameMillisecondMergeChain()

        engine.cleanupPartialBatch("batch-1", respectUserProtection = false)

        val restored = database.billDao().getById("bill-1")
        assertNotNull(restored)
        assertEquals("清理半批数据同样必须回滚到 v1", 1, restored!!.version)
        assertEquals(1_000L, restored.amountMinor)
        assertEquals(
            9_000L,
            database.accountDao().getById("acc-1")!!.currentBalanceMinor
        )
    }
}
