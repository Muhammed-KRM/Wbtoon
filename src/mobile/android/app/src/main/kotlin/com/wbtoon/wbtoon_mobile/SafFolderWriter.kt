package com.wbtoon.wbtoon_mobile

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/**
 * Handles Android Storage Access Framework (SAF) user-approved directory selection
 * and nested relative-path file writing without requiring broad storage permissions.
 */
class SafFolderWriter(private val activity: Activity) {
    companion object {
        const val REQUEST_CODE_OPEN_TREE = 4401
    }

    private var pendingPickResult: MethodChannel.Result? = null

    fun handleMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "pickTree" -> {
                if (pendingPickResult != null) {
                    result.error("BUSY", "SAF picker already open.", null)
                    return
                }
                pendingPickResult = result
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                    addFlags(
                        Intent.FLAG_GRANT_READ_URI_PERMISSION or
                            Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
                    )
                }
                activity.startActivityForResult(intent, REQUEST_CODE_OPEN_TREE)
            }

            "writeDocument" -> {
                val treeUriRaw = call.argument<String>("treeUri")
                val relPath = call.argument<String>("relativePath")
                val mimeType = call.argument<String>("mimeType") ?: "image/png"
                val bytes = call.argument<ByteArray>("bytes")
                if (treeUriRaw.isNullOrBlank() || relPath.isNullOrBlank() || bytes == null) {
                    result.error("INVALID_ARGS", "treeUri, relativePath, and bytes are required.", null)
                    return
                }
                try {
                    val savedUri = writeNestedDocument(Uri.parse(treeUriRaw), relPath, mimeType, bytes)
                    result.success(savedUri.toString())
                } catch (ex: Exception) {
                    result.error("SAF_WRITE_FAILED", ex.message, null)
                }
            }

            else -> result.notImplemented()
        }
    }

    fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        if (requestCode != REQUEST_CODE_OPEN_TREE) return false
        val pending = pendingPickResult ?: return false
        pendingPickResult = null

        val uri = if (resultCode == Activity.RESULT_OK) data?.data else null
        if (uri == null) {
            pending.success(null)
            return true
        }
        val takeFlags = (data?.flags ?: 0) and
            (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        try {
            activity.contentResolver.takePersistableUriPermission(
                uri,
                if (takeFlags != 0) takeFlags else (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            )
        } catch (_: SecurityException) {
            // Some OEM document providers do not return persistable flags; URI still works for session.
        }
        pending.success(uri.toString())
        return true
    }

    private fun writeNestedDocument(
        treeUri: Uri,
        relativePath: String,
        mimeType: String,
        bytes: ByteArray
    ): Uri {
        val resolver = activity.contentResolver
        val treeDocId = DocumentsContract.getTreeDocumentId(treeUri)
        var currentDirUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, treeDocId)

        val parts = relativePath.replace("\\", "/")
            .split("/")
            .filter { it.isNotBlank() && it != "." && it != ".." }
        val fileName = parts.lastOrNull() ?: "page.png"
        val folders = if (parts.size > 1) parts.dropLast(1) else emptyList()

        for (folderName in folders) {
            currentDirUri = findOrCreateChild(resolver, treeUri, currentDirUri, DocumentsContract.Document.MIME_TYPE_DIR, folderName)
        }
        val fileUri = findOrCreateChild(resolver, treeUri, currentDirUri, mimeType, fileName)
        resolver.openOutputStream(fileUri, "w")?.use { out ->
            out.write(bytes)
            out.flush()
        } ?: throw IllegalStateException("Cannot open SAF OutputStream for $fileUri")
        return fileUri
    }

    private fun findOrCreateChild(
        resolver: android.content.ContentResolver,
        treeUri: Uri,
        parentDocUri: Uri,
        mimeType: String,
        displayName: String
    ): Uri {
        val parentDocId = DocumentsContract.getDocumentId(parentDocUri)
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId)
        resolver.query(
            childrenUri,
            arrayOf(
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME
            ),
            null,
            null,
            null
        )?.use { cursor ->
            while (cursor.moveToNext()) {
                val existingName = cursor.getString(1)
                if (existingName == displayName) {
                    val existingId = cursor.getString(0)
                    return DocumentsContract.buildDocumentUriUsingTree(treeUri, existingId)
                }
            }
        }
        return DocumentsContract.createDocument(resolver, parentDocUri, mimeType, displayName)
            ?: throw IllegalStateException("Failed to create SAF document '$displayName'")
    }
}
