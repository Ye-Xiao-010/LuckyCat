package com.jotbill.app.bookkeeping

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.jotbill.app.bridge.sharedJsEventEmitter
import com.jotbill.app.budget.BudgetReminderNotifier
import com.jotbill.app.data.JotBillDatabase
import com.jotbill.app.data.JotBillDatabaseProvider
import com.jotbill.app.data.LedgerRepository
import com.jotbill.app.utils.JotBillLog
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * 通知栏「撤销」动作：删除该笔自动账单并回滚余额联动。
 * goAsync + 独立 IO 作用域，保证广播返回后落库仍能完成。
 */
class AutoBookkeepingUndoReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_UNDO) {
            return
        }
        val billId = intent.getStringExtra(EXTRA_BILL_ID)
        if (billId.isNullOrBlank()) {
            JotBillLog.w(TAG, "撤销请求缺少账单 id，忽略")
            return
        }
        val appContext = context.applicationContext
        val pendingResult = goAsync()
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            try {
                val database = JotBillDatabaseProvider.get(appContext)
                undoAutoBookedBill(database, billId)
                (appContext.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager)
                    ?.cancel(billId.hashCode())
            } catch (error: Exception) {
                JotBillLog.w(TAG, "自动记账撤销异常", error)
            } finally {
                pendingResult.finish()
            }
        }
    }

    companion object {
        private const val TAG = "AutoBookkeepingUndoReceiver"

        /** 与 DataModule.deleteBill 保持一致的事件名与 payload（`{"id": billId}`）。 */
        private const val BILL_DELETED_EVENT = "onBillDeleted"

        const val ACTION_UNDO = "com.jotbill.app.bookkeeping.action.UNDO_AUTO_BOOK"

        const val EXTRA_BILL_ID = "billId"

        /**
         * 撤销入口（与广播接收解耦，便于 Robolectric 单测直接调用）。
         *
         * 删除成功后必须广播 `onBillDeleted`：通知栏撤销不经过 DataModule，
         * 若只删库不推事件，RN 侧账单列表/统计缓存会保留一条已不存在的账单，
         * 点进详情才报 NOT_FOUND。
         *
         * @param emitEvent JS 事件出口。默认走进程内共享的 [sharedJsEventEmitter]：
         *   RN 未初始化/已销毁时该值为 null 或推送抛异常，均由 [emitJsEvent] 吞掉，
         *   绝不能因推送失败影响已提交的撤销结果。
         * @return true 表示账单确实被删除并已回滚余额
         */
        internal suspend fun undoAutoBookedBill(
            database: JotBillDatabase,
            billId: String,
            emitEvent: (String, JSONObject) -> Unit = ::emitJsEvent
        ): Boolean {
            val bill = database.billDao().getById(billId)
            if (bill == null) {
                // 账单已不存在：无删除动作，自然也不广播 onBillDeleted。
                JotBillLog.i(TAG, "撤销目标账单不存在(可能已删除): ${billId.take(8)}")
                return false
            }
            val deleted = LedgerRepository(database).deleteBillWithBalanceUpdate(bill)
            JotBillLog.i(TAG, "自动记账撤销${if (deleted) "成功" else "失败"}: billId=${billId.take(8)}")
            if (!deleted) {
                return false
            }
            runCatching { BudgetReminderNotifier.checkAndNotify(database) }
            emitEvent(BILL_DELETED_EVENT, JSONObject().put("id", bill.id))
            return true
        }

        private fun emitJsEvent(eventName: String, payload: JSONObject) {
            runCatching { sharedJsEventEmitter?.emit(eventName, payload) }
                .onFailure { JotBillLog.w(TAG, "JS 事件推送失败(RN 可能未就绪): $eventName", it) }
        }
    }
}
