import AVFoundation
import CoreVideo
import Foundation
import ImageIO

struct Frame: Decodable { let file: String; let ms: Int64 }
struct Plan: Decodable {
    let width: Int
    let height: Int
    let end: Int64
    let frames: [Frame]
    let audio: String?
}

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data(("rehearse: " + message + "\n").utf8))
    exit(1)
}

func time(_ ms: Int64) -> CMTime {
    CMTime(value: ms, timescale: 1000)
}

guard CommandLine.arguments.count == 2 else { fail("usage: swift rehearse-mux.swift mux.json") }
let plan = try JSONDecoder().decode(Plan.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
let output = URL(fileURLWithPath: "rehearsal.mp4")
let video = plan.audio == nil ? output : URL(fileURLWithPath: "video-only.mp4")
let writer = try AVAssetWriter(outputURL: video, fileType: .mp4)
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: plan.width,
    AVVideoHeightKey: plan.height
])
let adapter = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
    kCVPixelBufferWidthKey as String: plan.width,
    kCVPixelBufferHeightKey as String: plan.height
])
guard writer.canAdd(input) else { fail("cannot add an H.264 track") }
writer.add(input)
guard writer.startWriting() else { fail("cannot start H.264 writer: \(String(describing: writer.error))") }
writer.startSession(atSourceTime: .zero)

func pixels(_ file: String) -> CVPixelBuffer {
    let url = URL(fileURLWithPath: file) as CFURL
    guard let source = CGImageSourceCreateWithURL(url, nil),
          let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
          let pool = adapter.pixelBufferPool else { fail("cannot read frame \(file)") }
    var buffer: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
    guard let buffer else { fail("cannot allocate video frame") }
    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }
    guard let context = CGContext(
        data: CVPixelBufferGetBaseAddress(buffer), width: plan.width, height: plan.height,
        bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue
    ) else { fail("cannot create graphics context") }
    context.draw(image, in: CGRect(x: 0, y: 0, width: plan.width, height: plan.height))
    return buffer
}

var previous: String?
var buffer: CVPixelBuffer?
for frame in plan.frames {
    if frame.file != previous {
        buffer = pixels(frame.file)
        previous = frame.file
    }
    while !input.isReadyForMoreMediaData {
        guard writer.status == .writing else { fail("video writer stopped: \(String(describing: writer.error))") }
        Thread.sleep(forTimeInterval: 0.001)
    }
    guard let buffer, adapter.append(buffer, withPresentationTime: time(frame.ms)) else {
        fail("could not append frame at \(frame.ms) ms: \(String(describing: writer.error))")
    }
}
input.markAsFinished()
writer.endSession(atSourceTime: time(plan.end))
await writer.finishWriting()
guard writer.status == .completed else { fail("video writer failed: \(String(describing: writer.error))") }

if let audio = plan.audio {
    let videoAsset = AVURLAsset(url: video)
    let audioAsset = AVURLAsset(url: URL(fileURLWithPath: audio))
    let composition = AVMutableComposition()
    for (asset, mediaType) in [(videoAsset, AVMediaType.video), (audioAsset, AVMediaType.audio)] {
        guard let source = try await asset.loadTracks(withMediaType: mediaType).first,
              let target = composition.addMutableTrack(withMediaType: mediaType, preferredTrackID: kCMPersistentTrackID_Invalid)
        else { fail("missing \(mediaType.rawValue) track") }
        let duration = try await asset.load(.duration)
        try target.insertTimeRange(CMTimeRange(start: .zero, duration: min(duration, time(plan.end))), of: source, at: .zero)
    }
    guard let export = AVAssetExportSession(asset: composition, presetName: AVAssetExportPreset1920x1080)
    else { fail("cannot create MP4 exporter") }
    if #available(macOS 15, *) {
        try await export.export(to: output, as: .mp4)
    } else {
        export.outputURL = output
        export.outputFileType = .mp4
        await export.export()
        guard export.status == .completed else { fail("MP4 export failed: \(String(describing: export.error))") }
    }
    try FileManager.default.removeItem(at: video)
}
print("AVFoundation wrote rehearsal.mp4")
