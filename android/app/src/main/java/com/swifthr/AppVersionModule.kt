package com.swifthr

import android.content.ContentValues
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import java.io.File
import java.io.FileOutputStream

class AppVersionModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    override fun getName(): String = "AppVersionModule"

    override fun getConstants(): Map<String, Any> {
        val packageInfo = try {
            reactApplicationContext.packageManager.getPackageInfo(reactApplicationContext.packageName, 0)
        } catch (e: Exception) {
            null
        }
        val versionName = packageInfo?.versionName ?: BuildConfig.VERSION_NAME ?: "1.1"
        val versionCode = packageInfo?.let {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                it.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                it.versionCode.toLong()
            }
        } ?: BuildConfig.VERSION_CODE.toLong()

        return mapOf(
            "versionName" to versionName,
            "versionCode" to versionCode
        )
    }

    @ReactMethod
    fun savePdfToDownloads(base64Data: String, fileName: String, promise: Promise) {
        try {
            val cleanName = fileName.replace(Regex("[^a-zA-Z0-9._-]"), "_")
            val finalName = if (cleanName.lowercase().endsWith(".pdf")) cleanName else "$cleanName.pdf"
            val pdfBytes = Base64.decode(base64Data, Base64.DEFAULT)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val resolver = reactApplicationContext.contentResolver
                val contentValues = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, finalName)
                    put(MediaStore.Downloads.MIME_TYPE, "application/pdf")
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }

                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, contentValues)
                    ?: throw Exception("Could not create file in Downloads")

                resolver.openOutputStream(uri)?.use { out ->
                    out.write(pdfBytes)
                    out.flush()
                } ?: throw Exception("Could not open output stream for Downloads")

                contentValues.clear()
                contentValues.put(MediaStore.Downloads.IS_PENDING, 0)
                resolver.update(uri, contentValues, null, null)

                try {
                    val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                        setDataAndType(uri, "application/pdf")
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    reactApplicationContext.startActivity(viewIntent)
                } catch (_: Exception) {
                    // File is already saved in Downloads even if no default PDF viewer is set
                }

                val result = Arguments.createMap().apply {
                    putBoolean("saved", true)
                    putString("fileName", finalName)
                    putString("uri", uri.toString())
                    putString("path", "Downloads/$finalName")
                }
                promise.resolve(result)
            } else {
                @Suppress("DEPRECATION")
                val downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                if (!downloadsDir.exists()) downloadsDir.mkdirs()
                val outFile = File(downloadsDir, finalName)
                FileOutputStream(outFile).use { out ->
                    out.write(pdfBytes)
                    out.flush()
                }
                val result = Arguments.createMap().apply {
                    putBoolean("saved", true)
                    putString("fileName", finalName)
                    putString("path", outFile.absolutePath)
                }
                promise.resolve(result)
            }
        } catch (e: Exception) {
            promise.reject("PDF_SAVE_ERROR", e.message, e)
        }
    }
}
