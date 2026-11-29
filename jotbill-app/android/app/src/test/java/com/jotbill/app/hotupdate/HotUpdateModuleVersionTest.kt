@file:Suppress("DEPRECATION", "OVERRIDE_DEPRECATION")

package com.jotbill.app.hotupdate

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import com.facebook.react.bridge.Callback
import com.facebook.react.bridge.CatalystInstance
import com.facebook.react.bridge.JavaScriptContextHolder
import com.facebook.react.bridge.JavaScriptModule
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UIManager
import com.facebook.react.bridge.WritableMap
import com.facebook.react.turbomodule.core.interfaces.CallInvokerHolder
import com.jotbill.app.BuildConfig
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 锁定 `HotUpdateModule` 与 JS 侧的原生版本契约。
 *
 * Qoder 侧 `HotUpdate?.nativeVersionName` / `nativeVersionCode` 逐字依赖这里暴露的键名；
 * 键名一旦漂移，客户端原生版本门禁会静默失效（读到 undefined 后跳过校验），
 * 因此这里同时锁定键集合、值来源与非空性。
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], application = Application::class)
class HotUpdateModuleVersionTest {

    private val module = HotUpdateModule(
        FakeReactApplicationContext(ApplicationProvider.getApplicationContext()),
    )

    @Test
    fun `getConstants 暴露 JS 契约的版本键名`() {
        val constants = module.getConstants()

        assertEquals(
            setOf("nativeVersionName", "nativeVersionCode"),
            constants.keys,
        )
    }

    @Test
    fun `nativeVersionName 与 BuildConfig 一致且非空`() {
        val versionName = module.getConstants()["nativeVersionName"]

        assertTrue(versionName is String)
        assertEquals(BuildConfig.VERSION_NAME, versionName)
        assertFalse((versionName as String).isBlank())
    }

    @Test
    fun `nativeVersionCode 与 BuildConfig 一致且为正数`() {
        val versionCode = module.getConstants()["nativeVersionCode"]

        assertTrue(versionCode is Int)
        assertEquals(BuildConfig.VERSION_CODE, versionCode)
        assertTrue((versionCode as Int) > 0)
    }

    @Test
    fun `getNativeVersion 通过 Promise 返回原生版本名`() {
        val promise = RecordingPromise()

        module.getNativeVersion(promise)

        assertEquals(BuildConfig.VERSION_NAME, promise.resolvedValue)
        assertNull(promise.rejection)
    }

    /** 只实现版本读取所需的最小 ReactApplicationContext，其余通道一律不可用。 */
    private class FakeReactApplicationContext(
        context: Application,
    ) : ReactApplicationContext(context) {
        override fun <T : JavaScriptModule> getJSModule(jsInterface: Class<T>): T =
            throw UnsupportedOperationException("not used in version test")

        override fun <T : NativeModule> hasNativeModule(
            nativeModuleInterface: Class<T>,
        ): Boolean = false

        override fun getNativeModules(): Collection<NativeModule> = emptyList()

        override fun <T : NativeModule> getNativeModule(
            nativeModuleInterface: Class<T>,
        ): T? = null

        override fun getNativeModule(name: String): NativeModule? = null

        override fun getCatalystInstance(): CatalystInstance =
            throw UnsupportedOperationException("not used in version test")

        override fun hasActiveCatalystInstance(): Boolean = false

        override fun hasActiveReactInstance(): Boolean = false

        override fun hasCatalystInstance(): Boolean = false

        override fun hasReactInstance(): Boolean = false

        override fun destroy() = Unit

        override fun handleException(e: Exception) = Unit

        override fun isBridgeless(): Boolean = false

        override fun getJavaScriptContextHolder(): JavaScriptContextHolder? = null

        override fun getJSCallInvokerHolder(): CallInvokerHolder? = null

        override fun getFabricUIManager(): UIManager? = null

        override fun getSourceURL(): String? = null

        override fun registerSegment(
            segmentId: Int,
            path: String,
            callback: Callback,
        ) = Unit
    }

    private class RecordingPromise : Promise {
        var resolvedValue: Any? = null
        var rejection: String? = null

        override fun resolve(value: Any?) {
            resolvedValue = value
        }

        override fun reject(code: String, message: String?) {
            rejection = "$code: $message"
        }

        override fun reject(code: String, throwable: Throwable?) {
            rejection = "$code: ${throwable?.message}"
        }

        override fun reject(code: String, message: String?, throwable: Throwable?) {
            rejection = "$code: $message"
        }

        override fun reject(throwable: Throwable) {
            rejection = throwable.message
        }

        override fun reject(throwable: Throwable, userInfo: WritableMap) {
            rejection = throwable.message
        }

        override fun reject(code: String, userInfo: WritableMap) {
            rejection = code
        }

        override fun reject(code: String, throwable: Throwable?, userInfo: WritableMap) {
            rejection = code
        }

        override fun reject(code: String, message: String?, userInfo: WritableMap) {
            rejection = "$code: $message"
        }

        override fun reject(
            code: String?,
            message: String?,
            throwable: Throwable?,
            userInfo: WritableMap?,
        ) {
            rejection = "$code: $message"
        }

        override fun reject(message: String) {
            rejection = message
        }
    }
}
