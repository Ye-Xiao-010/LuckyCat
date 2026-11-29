package com.jotbill.app.bookkeeping

import android.app.Application
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.jotbill.app.data.JotBillDatabase
import com.jotbill.app.data.entity.AccountEntity
import com.jotbill.app.data.entity.BillEntity
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 通知栏「撤销」的 JS 事件同步（Robolectric + Room 内存库）。
 *
 * 审查发现缺陷：撤销只删库 + 检查预算，不广播 `onBillDeleted`。RN 侧账单列表/
 * 统计缓存因此保留一条已不存在的账单，点进详情才报 NOT_FOUND；而 DataModule
 * 的普通删除路径一直会广播该事件。本测试锁定：删除成功才广播（payload 与
 * DataModule 一致，为 `{"id": billId}`），账单不存在或删除失败时不得广播。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class AutoBookkeepingUndoReceiverTest {

    private lateinit var database: JotBillDatabase

    @Before
    fun setUp() {
        val context = ApplicationProvider.getApplicationContext<Application>()
        database = Room.inMemoryDatabaseBuilder(context, JotBillDatabase::class.java)
            .allowMainThreadQueries()
            .build()
    }

    @After
    fun tearDown() {
        database.close()
    }

    private fun account() = AccountEntity(
        id = "acc-1", name = "现金", subtype = "cash", kind = "asset",
        initialBalanceMinor = 1_000L, currentBalanceMinor = 700L, currency = "CNY",
        icon = null, color = null, sortOrder = 0, isActive = true,
        createdAt = 1L, updatedAt = 1L
    )

    private fun bill() = BillEntity(
        id = "bill-1", amountMinor = 300L, type = "expense", occurredAt = 1_000_000L,
        description = null, categoryId = null, accountId = "acc-1", targetAccountId = null,
        platform = "微信支付", merchant = "KFC", productDescription = null,
        sourceType = "notification", originalTransactionId = null, orderId = null,
        createdAt = 1L, updatedAt = 1L, version = 1
    )

    @Test
    fun deletingBillEmitsOnBillDeletedWithBillId() = runBlocking {
        database.accountDao().insert(account())
        database.billDao().insert(bill())
        val events = mutableListOf<Pair<String, JSONObject>>()

        val deleted = AutoBookkeepingUndoReceiver.undoAutoBookedBill(
            database = database,
            billId = "bill-1"
        ) { name, payload -> events += name to payload }

        assertTrue("撤销应成功删除账单", deleted)
        assertNull(database.billDao().getById("bill-1"))
        assertEquals(
            "账户余额应回滚到删除前",
            1_000L,
            database.accountDao().getById("acc-1")!!.currentBalanceMinor
        )
        assertEquals("应广播且仅广播一次事件", 1, events.size)
        assertEquals("事件名必须与 DataModule.deleteBill 一致", "onBillDeleted", events[0].first)
        assertEquals("payload 必须携带账单 id", "bill-1", events[0].second.getString("id"))
    }

    @Test
    fun missingBillDoesNotEmitOnBillDeleted() = runBlocking {
        val events = mutableListOf<Pair<String, JSONObject>>()

        val deleted = AutoBookkeepingUndoReceiver.undoAutoBookedBill(
            database = database,
            billId = "missing-bill"
        ) { name, payload -> events += name to payload }

        assertFalse("账单不存在时撤销应返回 false", deleted)
        assertTrue("账单不存在时不得广播 onBillDeleted", events.isEmpty())
    }
}
