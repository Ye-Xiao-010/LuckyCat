package com.jotbill.app.data

import android.app.Application
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import com.jotbill.app.data.entity.BillEntity
import com.jotbill.app.data.entity.CategoryEntity
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 账单列表的可选下钻与收支等价筛选（Robolectric + Room 内存库）。
 *
 * 接口契约（轨道 3 前端 BillFilter 新增两个可选布尔，缺省 false）：
 * - includeSubcategories：categoryId 命中父分类时并入其直接子分类，
 *   与 getCategoryStats 的父分类上卷口径一致；
 * - includeAccountingEquivalents：income 并入 refund、expense 并入 fee，
 *   与 getSummary / getCategoryStats 一致；
 * - query 与 countFiltered 必须使用完全一致的 WHERE，保证 items/total/hasMore 严丝合缝。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class BillFilterQueryTest {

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

    private fun category(id: String, name: String, type: String = "expense", parentId: String? = null) =
        CategoryEntity(
            id = id, name = name, type = type, icon = null, color = null,
            isDefault = false, sortOrder = 0, createdAt = 1L, updatedAt = 1L,
            parentId = parentId
        )

    private fun bill(id: String, type: String = "expense", categoryId: String? = null) =
        BillEntity(
            id = id, amountMinor = 1_000L, type = type, occurredAt = 1_000_000L,
            description = null, categoryId = categoryId, accountId = null,
            targetAccountId = null, platform = null, merchant = null,
            productDescription = null, sourceType = "manual",
            originalTransactionId = null, orderId = null,
            createdAt = 1L, updatedAt = 1L, version = 1
        )

    private suspend fun queryBills(
        type: String? = null,
        categoryId: String? = null,
        includeSubcategories: Boolean = false,
        includeAccountingEquivalents: Boolean = false
    ): List<BillEntity> = database.billDao().query(
        type = type,
        categoryId = categoryId,
        accountId = null,
        platform = null,
        merchant = null,
        sourceType = null,
        startDate = null,
        endDate = null,
        keyword = null,
        orderBy = "date",
        orderDirection = "desc",
        limit = 100,
        offset = 0,
        includeSubcategories = includeSubcategories,
        includeAccountingEquivalents = includeAccountingEquivalents
    )

    private suspend fun countBills(
        type: String? = null,
        categoryId: String? = null,
        includeSubcategories: Boolean = false,
        includeAccountingEquivalents: Boolean = false
    ): Int = database.billDao().countFiltered(
        type = type,
        categoryId = categoryId,
        accountId = null,
        platform = null,
        merchant = null,
        sourceType = null,
        startDate = null,
        endDate = null,
        keyword = null,
        includeSubcategories = includeSubcategories,
        includeAccountingEquivalents = includeAccountingEquivalents
    )

    private fun insertCategoryHierarchy() = runBlocking {
        database.categoryDao().insert(category("cat-parent", "餐饮"))
        database.categoryDao().insert(category("cat-child-1", "早餐", parentId = "cat-parent"))
        database.categoryDao().insert(category("cat-child-2", "正餐", parentId = "cat-parent"))
        database.categoryDao().insert(category("cat-other", "交通"))
    }

    @Test
    fun includeSubcategoriesExpandsParentToDirectChildren() = runBlocking {
        insertCategoryHierarchy()
        database.billDao().insert(bill("b-parent", categoryId = "cat-parent"))
        database.billDao().insert(bill("b-child-1", categoryId = "cat-child-1"))
        database.billDao().insert(bill("b-child-2", categoryId = "cat-child-2"))
        database.billDao().insert(bill("b-other", categoryId = "cat-other"))

        // 缺省 false：只命中父分类自身的账单（原行为）
        val exact = queryBills(categoryId = "cat-parent")
        assertEquals(setOf("b-parent"), exact.map { it.id }.toSet())
        assertEquals(exact.size, countBills(categoryId = "cat-parent"))
        assertEquals(1, countBills(categoryId = "cat-parent"))

        // true：父分类 + 全部直接子分类，且 total 与 items 一致
        val expanded = queryBills(categoryId = "cat-parent", includeSubcategories = true)
        assertEquals(
            setOf("b-parent", "b-child-1", "b-child-2"),
            expanded.map { it.id }.toSet()
        )
        assertEquals(expanded.size, countBills(categoryId = "cat-parent", includeSubcategories = true))
        assertEquals(3, countBills(categoryId = "cat-parent", includeSubcategories = true))

        // 子分类自身作为筛选目标时不受影响（其下无子分类）
        assertEquals(
            setOf("b-child-1"),
            queryBills(categoryId = "cat-child-1", includeSubcategories = true).map { it.id }.toSet()
        )
    }

    @Test
    fun includeAccountingEquivalentsMatchesSummaryCaliber() = runBlocking {
        database.billDao().insert(bill("b-income", type = "income"))
        database.billDao().insert(bill("b-refund", type = "refund"))
        database.billDao().insert(bill("b-expense", type = "expense"))
        database.billDao().insert(bill("b-fee", type = "fee"))
        database.billDao().insert(bill("b-transfer", type = "transfer"))

        // 缺省 false：精确匹配（原行为）
        assertEquals(setOf("b-income"), queryBills(type = "income").map { it.id }.toSet())
        assertEquals(setOf("b-expense"), queryBills(type = "expense").map { it.id }.toSet())
        assertEquals(1, countBills(type = "income"))
        assertEquals(1, countBills(type = "expense"))

        // income ⇒ income + refund
        val income = queryBills(type = "income", includeAccountingEquivalents = true)
        assertEquals(setOf("b-income", "b-refund"), income.map { it.id }.toSet())
        assertEquals(income.size, countBills(type = "income", includeAccountingEquivalents = true))
        assertEquals(2, countBills(type = "income", includeAccountingEquivalents = true))

        // expense ⇒ expense + fee
        val expense = queryBills(type = "expense", includeAccountingEquivalents = true)
        assertEquals(setOf("b-expense", "b-fee"), expense.map { it.id }.toSet())
        assertEquals(expense.size, countBills(type = "expense", includeAccountingEquivalents = true))
        assertEquals(2, countBills(type = "expense", includeAccountingEquivalents = true))

        // 其他类型仍精确匹配
        assertEquals(
            setOf("b-transfer"),
            queryBills(type = "transfer", includeAccountingEquivalents = true).map { it.id }.toSet()
        )
        assertEquals(1, countBills(type = "transfer", includeAccountingEquivalents = true))
    }

    @Test
    fun bothFlagsCombineAndStayConsistentWithCount() = runBlocking {
        insertCategoryHierarchy()
        database.billDao().insert(bill("b-child-expense", type = "expense", categoryId = "cat-child-1"))
        database.billDao().insert(bill("b-child-fee", type = "fee", categoryId = "cat-child-2"))
        database.billDao().insert(bill("b-parent-expense", type = "expense", categoryId = "cat-parent"))
        database.billDao().insert(bill("b-child-refund", type = "refund", categoryId = "cat-child-1"))

        val rows = queryBills(
            type = "expense",
            categoryId = "cat-parent",
            includeSubcategories = true,
            includeAccountingEquivalents = true
        )
        assertEquals(
            setOf("b-child-expense", "b-child-fee", "b-parent-expense"),
            rows.map { it.id }.toSet()
        )
        assertEquals(
            rows.size,
            countBills(
                type = "expense",
                categoryId = "cat-parent",
                includeSubcategories = true,
                includeAccountingEquivalents = true
            )
        )
        assertEquals(3, rows.size)
    }
}
