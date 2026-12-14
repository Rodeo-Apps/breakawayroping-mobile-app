Pod::Spec.new do |s|
  s.name           = 'ClipTrim'
  s.version        = '1.0.0'
  s.summary        = 'Trims a run video to a short window and re-encodes it at 720p before upload.'
  s.description    = 'Local Expo module for Barrel Connect. Uses AVAssetExportSession (AVFoundation); no third-party code.'
  s.author         = 'Barrel Connect'
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true
  s.swift_version  = '5.9'

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,swift}"
end
