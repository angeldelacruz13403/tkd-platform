package com.taekwondo.globalhub.trainer

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.uimanager.ViewManager
import com.tkdcore.updates.TkdApkUpdater
import java.util.concurrent.Executors

class ApkUpdatesPackage : ReactPackage {
	override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(ApkUpdatesModule(context))
	override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
class ApkUpdatesModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
	private val updater = TkdApkUpdater(context, "expo")
	private val worker = Executors.newSingleThreadExecutor()
	override fun getName() = "ApkUpdates"
	@ReactMethod fun getInfo(promise: Promise) {
		try { promise.resolve(Arguments.makeNativeMap(updater.info())) } catch (error: Exception) { promise.reject("APK_INFO", updater.errorMessage(error), error) }
	}
	@ReactMethod fun setTraining(active: Boolean) { updater.setTraining(active) }
	@ReactMethod fun cancel() { updater.cancel() }
	@ReactMethod fun download(release: ReadableMap, promise: Promise) {
		val values = release.toHashMap()
		worker.execute { try { promise.resolve(updater.download(values)) } catch (error: Exception) { promise.reject("APK_DOWNLOAD", updater.errorMessage(error), error) } }
	}
	@ReactMethod fun install(promise: Promise) {
		val activity = reactApplicationContext.currentActivity
		if (activity == null) { promise.reject("APK_ACTIVITY", "Vuelve a la app antes de instalar."); return }
		worker.execute { try { promise.resolve(updater.install(activity)) } catch (error: Exception) { promise.reject("APK_INSTALL", updater.errorMessage(error), error) } }
	}
}
