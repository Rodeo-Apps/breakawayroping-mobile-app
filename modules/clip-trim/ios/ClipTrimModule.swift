import ExpoModulesCore
import AVFoundation

/// Trims a local video to [startMs, endMs] and re-encodes it to fit 1280x720
/// (portrait or landscape) with AVAssetExportSession. JS falls back to the
/// original upload on any rejection, so every failure path rejects cleanly.
public class ClipTrimModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BarrelClipTrim")

    AsyncFunction("trim") { (uri: String, startMs: Double, endMs: Double, maxShortSide: Int, promise: Promise) in
      self.trim(uri: uri, startMs: startMs, endMs: endMs, maxShortSide: maxShortSide, promise: promise)
    }

    AsyncFunction("deleteFile") { (uri: String) -> Bool in
      guard let url = URL(string: uri), url.isFileURL else { return false }
      return (try? FileManager.default.removeItem(at: url)) != nil
    }
  }

  private func trim(uri: String, startMs: Double, endMs: Double, maxShortSide: Int, promise: Promise) {
    guard let url = URL(string: uri), url.isFileURL else {
      promise.reject("E_CLIP_TRIM_SOURCE", "Only local file URIs can be trimmed")
      return
    }
    guard FileManager.default.isReadableFile(atPath: url.path) else {
      promise.reject("E_CLIP_TRIM_SOURCE", "Source file is not readable")
      return
    }

    let asset = AVURLAsset(url: url)
    // The 1280x720 preset scales to fit (never upscales) and keeps orientation.
    let preset = maxShortSide <= 540 ? AVAssetExportPreset960x540 : AVAssetExportPreset1280x720
    guard let session = AVAssetExportSession(asset: asset, presetName: preset) else {
      promise.reject("E_CLIP_TRIM_PRESET", "This video cannot be exported at \(preset)")
      return
    }

    let baseDir = appContext?.config.cacheDirectory ?? FileManager.default.temporaryDirectory
    let dir = baseDir.appendingPathComponent("ClipTrim", isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    } catch {
      promise.reject("E_CLIP_TRIM_OUTPUT", "Could not create output folder: \(error.localizedDescription)")
      return
    }
    let outputURL = dir.appendingPathComponent(UUID().uuidString).appendingPathExtension("mp4")

    session.outputURL = outputURL
    session.outputFileType = .mp4
    session.shouldOptimizeForNetworkUse = true
    if endMs > startMs {
      let start = CMTime(value: CMTimeValue(max(0, startMs.rounded())), timescale: 1000)
      let end = CMTime(value: CMTimeValue(endMs.rounded()), timescale: 1000)
      session.timeRange = CMTimeRange(start: start, end: end)
    }

    session.exportAsynchronously {
      if session.status == .completed {
        let attrs = try? FileManager.default.attributesOfItem(atPath: outputURL.path)
        let size = (attrs?[.size] as? NSNumber)?.int64Value ?? 0
        promise.resolve([
          "uri": outputURL.absoluteString,
          "size": size,
          "startMs": max(0, startMs),
          "endMs": endMs
        ])
      } else {
        try? FileManager.default.removeItem(at: outputURL)
        let reason = session.error?.localizedDescription ?? "export status \(session.status.rawValue)"
        promise.reject("E_CLIP_TRIM_EXPORT", "Trim failed: \(reason)")
      }
    }
  }
}
