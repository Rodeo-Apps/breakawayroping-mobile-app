package expo.modules.cliptrim

import android.content.Context
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID

/**
 * Trims a local video to [startMs, endMs] and re-encodes it so the short side
 * is at most `maxShortSide` (720) using Media3 Transformer. JS falls back to
 * the original upload on any rejection, so every failure path rejects.
 */
// Opt in (rather than annotating with @UnstableApi) so the generated module
// provider can reference this class without opting in itself.
@OptIn(markerClass = [UnstableApi::class])
class ClipTrimModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("BarrelClipTrim")

    AsyncFunction("trim") { uri: String, startMs: Double, endMs: Double, maxShortSide: Int, promise: Promise ->
      try {
        startTrim(uri, startMs, endMs, maxShortSide, promise)
      } catch (e: Throwable) {
        promise.reject(ERROR_TAG, "Trim failed: ${e.message}", e)
      }
    }

    AsyncFunction("deleteFile") { uri: String ->
      val path = Uri.parse(uri).path ?: return@AsyncFunction false
      val file = File(path)
      // Only ever delete our own outputs.
      file.parentFile?.name == OUTPUT_DIR && file.delete()
    }
  }

  private fun startTrim(uri: String, startMs: Double, endMs: Double, maxShortSide: Int, promise: Promise) {
    val ctx = context
    val source = if (uri.startsWith("file://") || uri.startsWith("content://")) {
      Uri.parse(uri)
    } else {
      Uri.fromFile(File(uri))
    }

    val outDir = File(ctx.cacheDir, OUTPUT_DIR).apply { mkdirs() }
    val outFile = File(outDir, "${UUID.randomUUID()}.mp4")

    val start = maxOf(0L, startMs.toLong())
    val clipping = MediaItem.ClippingConfiguration.Builder().setStartPositionMs(start)
    if (endMs > startMs) clipping.setEndPositionMs(endMs.toLong())
    val mediaItem = MediaItem.Builder()
      .setUri(source)
      .setClippingConfiguration(clipping.build())
      .build()

    // Only scale down; never upscale a clip that is already 720p or smaller.
    val shortSide = readShortSide(ctx, source)
    val videoEffects = if (maxShortSide > 0 && (shortSide == null || shortSide > maxShortSide)) {
      listOf(Presentation.createForShortSide(maxShortSide))
    } else {
      emptyList()
    }
    val edited = EditedMediaItem.Builder(mediaItem)
      .setEffects(Effects(emptyList(), videoEffects))
      .build()

    // Transformer must be created and started on a thread with a Looper.
    Handler(Looper.getMainLooper()).post {
      try {
        val transformer = Transformer.Builder(ctx)
          .setVideoMimeType(MimeTypes.VIDEO_H264)
          .addListener(object : Transformer.Listener {
            override fun onCompleted(composition: Composition, exportResult: ExportResult) {
              promise.resolve(
                mapOf(
                  "uri" to Uri.fromFile(outFile).toString(),
                  "size" to outFile.length().toDouble(),
                  "startMs" to start.toDouble(),
                  "endMs" to endMs
                )
              )
            }

            override fun onError(
              composition: Composition,
              exportResult: ExportResult,
              exportException: ExportException
            ) {
              outFile.delete()
              promise.reject(ERROR_TAG, "Trim failed: ${exportException.message}", exportException)
            }
          })
          .build()
        transformer.start(edited, outFile.absolutePath)
      } catch (e: Throwable) {
        outFile.delete()
        promise.reject(ERROR_TAG, "Trim failed: ${e.message}", e)
      }
    }
  }

  /** Short side of the displayed frame, or null if the file cannot be probed. */
  private fun readShortSide(ctx: Context, source: Uri): Int? {
    val retriever = MediaMetadataRetriever()
    return try {
      retriever.setDataSource(ctx, source)
      val w = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull()
      val h = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()
      if (w != null && h != null && w > 0 && h > 0) minOf(w, h) else null
    } catch (e: Exception) {
      null
    } finally {
      try {
        retriever.release()
      } catch (_: Exception) {
      }
    }
  }

  companion object {
    private const val ERROR_TAG = "E_CLIP_TRIM"
    private const val OUTPUT_DIR = "ClipTrim"
  }
}
