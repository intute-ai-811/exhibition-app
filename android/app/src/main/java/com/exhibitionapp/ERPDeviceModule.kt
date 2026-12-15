package com.exhibitionapp

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.facebook.react.bridge.*
import com.facebook.react.ReactPackage
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class ERPDeviceModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    override fun getName() = "ERPDevice"
    private val alias = "exhibition.erp.session.v1"
    private val prefs get() = context.getSharedPreferences("erp_secure_session", 0)
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    @ReactMethod
    fun saveSession(value: String, promise: Promise) {
        try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val data = Base64.encodeToString(cipher.doFinal(value.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
            val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
            check(prefs.edit().putString("session", "$iv:$data").commit())
            promise.resolve(null)
        } catch (_: Exception) { promise.reject("ERP_SECURE_STORAGE", "Unable to store session securely") }
    }
    @ReactMethod
    fun readSession(promise: Promise) {
        try {
            val saved = prefs.getString("session", null)
            if (saved == null) { promise.resolve(null); return }
            val parts = saved.split(":")
            check(parts.size == 2)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)))
            promise.resolve(String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), Charsets.UTF_8))
        } catch (_: Exception) { promise.reject("ERP_SECURE_STORAGE", "Unable to read secure session") }
    }
    @ReactMethod
    fun clearSession(promise: Promise) {
        try {
            check(prefs.edit().clear().commit())
            val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            store.deleteEntry(alias)
            promise.resolve(null)
        } catch (_: Exception) { promise.reject("ERP_SECURE_STORAGE", "Unable to clear secure session") }
    }
    @ReactMethod
    fun preparePhoto(path: String, promise: Promise) {
        var source: Bitmap? = null
        var resized: Bitmap? = null
        var transformed: Bitmap? = null
        var target: File? = null
        try {
            val file = File(path.removePrefix("file://")).canonicalFile
            val allowed = listOf(context.filesDir.canonicalPath, context.getExternalFilesDir(null)?.canonicalPath)
                .filterNotNull().any { file.path.startsWith("$it/") }
            check(allowed && file.isFile)
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, bounds)
            check(bounds.outWidth > 0 && bounds.outHeight > 0)
            var sample = 1
            while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 3200) sample *= 2
            val bitmap = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
                ?: error("Invalid image")
            source = bitmap
            val factor = minOf(1f, 1600f / maxOf(bitmap.width, bitmap.height))
            val scaled = Bitmap.createScaledBitmap(bitmap, maxOf(1, (bitmap.width * factor).toInt()), maxOf(1, (bitmap.height * factor).toInt()), true)
            resized = scaled
            val matrix = Matrix()
            val orientation = try { ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) }
                catch (_: Exception) { ExifInterface.ORIENTATION_NORMAL }
            when (orientation) {
                ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
                ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
                ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
                ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
                ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
                ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(-90f); matrix.postScale(-1f, 1f) }
                ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(-90f)
            }
            val output = Bitmap.createBitmap(scaled, 0, 0, scaled.width, scaled.height, matrix, true)
            transformed = output
            val tmp = File.createTempFile("erp_photo_", ".jpg", context.cacheDir)
            target = tmp
            tmp.outputStream().use { check(output.compress(Bitmap.CompressFormat.JPEG, 80, it)) }
            promise.resolve(tmp.absolutePath)
        } catch (_: Exception) {
            target?.delete()
            promise.reject("ERP_PHOTO_PREPARE", "Unable to prepare photo")
        } finally {
            if (transformed !== resized && transformed !== source) transformed?.recycle()
            if (resized !== source) resized?.recycle()
            source?.recycle()
        }
    }
}
class ERPDevicePackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(ERPDeviceModule(context))
    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
