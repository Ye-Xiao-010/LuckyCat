# JotBill Release R8 / ProGuard 规则
# 配合 proguard-android-optimize.txt 与 shrinkResources true 使用。

# 保留异常堆栈行号与元数据，便于 Sentry 及本地诊断日志定位
-keepattributes SourceFile,LineNumberTable,Signature,*Annotation*,InnerClasses,EnclosingMethod,Exceptions

# ============================================================================
# 1. React Native 桥接、原生模块与自定义视图管理器
# ============================================================================
-keep class * implements com.facebook.react.bridge.NativeModule { *; }
-keep class * implements com.facebook.react.bridge.JavaScriptModule { *; }
-keep class * extends com.facebook.react.bridge.ReactContextBaseJavaModule { *; }
-keep class * extends com.facebook.react.uimanager.ViewManager { *; }
-keep class * implements com.facebook.react.ReactPackage { *; }
-keep class com.facebook.react.PackageList { *; }
-keepclassmembers class * {
    @com.facebook.react.bridge.ReactMethod <methods>;
    @com.facebook.react.uimanager.annotations.ReactProp <methods>;
    @com.facebook.react.uimanager.annotations.ReactPropGroup <methods>;
}

# MainApplication & HotUpdateModule 反射替换 ReactInstanceManager.mBundleLoader
-keepclassmembers class com.facebook.react.ReactInstanceManager {
    com.facebook.react.bridge.JSBundleLoader mBundleLoader;
}

# RN 0.81.4 已知 R8 缺漏：以下类在合并库 libreactnative.so 中由 JNI 按原名 FindClass/registerNatives，
# 上游 AAR 未标 @DoNotStrip；裁剪会导致 create_react_context 启动线程抛 ClassNotFoundException
-keep class com.facebook.react.devsupport.CxxInspectorPackagerConnection { *; }
-keep class com.facebook.react.devsupport.CxxInspectorPackagerConnection$* { *; }
-keep class com.facebook.react.devsupport.InspectorFlags { *; }
-keep class com.facebook.react.interfaces.TaskInterface { *; }
-keep class com.facebook.react.runtime.cxxreactpackage.CxxReactPackage { *; }

# react-native-config 通过反射读取 BuildConfig 字段
-keep class com.jotbill.app.BuildConfig { *; }

# ============================================================================
# 2. NitroModules & AudioRecorderPlayer（JNI / fbjni 桥接，上游未带 consumer rules）
# ============================================================================
-keep class com.margelo.nitro.** { *; }
-keep class com.facebook.jni.** { *; }
-keepclassmembers,includedescriptorclasses class * {
    native <methods>;
}

# ============================================================================
# 3. Room 数据库 & SQLCipher（反射加载 _Impl 及 JNI 回调）
# ============================================================================
-keep class com.jotbill.app.data.JotBillDatabase { *; }
-keep class com.jotbill.app.data.JotBillDatabase_Impl { *; }
-keep class * extends androidx.room.RoomDatabase { *; }
-keep class com.jotbill.app.data.entity.** { *; }
-keep class com.jotbill.app.data.model.** { *; }

-keep class net.sqlcipher.** { *; }
-keep class net.sqlcipher.database.** { *; }
-dontwarn net.sqlcipher.**

# ============================================================================
# 4. 本应用关键组件与桥接包（防止跨进程组件名/无障碍服务入口被优化）
# ============================================================================
-keep class com.google.android.accessibility.selecttospeak.SelectToSpeakService { *; }
-keep class com.jotbill.app.recognition.CheckoutAccessibilityService { *; }
-keep class com.jotbill.app.notification.PaymentNotificationService { *; }
-keep class com.jotbill.app.keepalive.RecognitionKeepAliveService { *; }
-keep class com.jotbill.app.overlay.PendingOverlayService { *; }
-keep class com.jotbill.app.bookkeeping.AutoBookkeepingUndoReceiver { *; }
-keep class com.jotbill.app.notification.BootCompletedReceiver { *; }

# ============================================================================
# 5. 第三方库兼容（XML 解析 / Zip4j / OkHttp / Okio / Sentry / RN 依赖）
# ============================================================================
-keep class org.xmlpull.v1.** { *; }
-keep class net.lingala.zip4j.** { *; }
-dontwarn net.lingala.zip4j.**

-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-dontwarn java.lang.invoke.**
-dontwarn com.facebook.react.**
-dontwarn com.facebook.hermes.**
-dontwarn com.facebook.soloader.**
-dontwarn com.facebook.drawee.**
-dontwarn com.facebook.imagepipeline.**
-dontwarn io.sentry.**
