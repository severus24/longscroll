import Foundation
import ImageIO
import NaturalLanguage
import Vision

struct OCRToken: Codable {
    let text: String
    let x: Double
    let y: Double
    let width: Double
    let height: Double
    let line: Int
    let lineText: String
}

struct OCRResult: Codable {
    let width: Int
    let height: Int
    let tokens: [OCRToken]
}

enum OCRError: Error, CustomStringConvertible {
    case missingInput
    case invalidImage
    case requestFailed

    var description: String {
        switch self {
        case .missingInput:
            return "缺少图片路径"
        case .invalidImage:
            return "无法读取图片"
        case .requestFailed:
            return "文字识别失败"
        }
    }
}

func imageDimensions(_ properties: [CFString: Any]) -> (width: Int, height: Int, orientation: CGImagePropertyOrientation) {
    let rawOrientation = (properties[kCGImagePropertyOrientation] as? UInt32) ?? 1
    let orientation = CGImagePropertyOrientation(rawValue: rawOrientation) ?? .up
    let rawWidth = (properties[kCGImagePropertyPixelWidth] as? Int) ?? 0
    let rawHeight = (properties[kCGImagePropertyPixelHeight] as? Int) ?? 0
    let rotated = orientation.rawValue >= 5 && orientation.rawValue <= 8
    return rotated ? (rawHeight, rawWidth, orientation) : (rawWidth, rawHeight, orientation)
}

func clamp(_ value: Double) -> Double {
    min(1, max(0, value))
}

func recognizeText(at url: URL) throws -> OCRResult {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil) else {
        throw OCRError.invalidImage
    }
    guard
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
        let cgImage = CGImageSourceCreateImageAtIndex(source, 0, nil)
    else {
        throw OCRError.invalidImage
    }

    let dimensions = imageDimensions(properties)
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.recognitionLanguages = ["zh-Hans", "zh-Hant", "en-US"]
    request.minimumTextHeight = 0.008
    if #available(macOS 13.0, *) {
        request.automaticallyDetectsLanguage = true
    }

    let handler = VNImageRequestHandler(
        cgImage: cgImage,
        orientation: dimensions.orientation,
        options: [:]
    )
    try handler.perform([request])

    var tokens: [OCRToken] = []
    let observations = request.results ?? []

    for (lineIndex, observation) in observations.enumerated() {
        guard let candidate = observation.topCandidates(1).first else {
            continue
        }

        let lineText = candidate.string
        let tokenizer = NLTokenizer(unit: .word)
        tokenizer.string = lineText
        var foundToken = false

        tokenizer.enumerateTokens(in: lineText.startIndex..<lineText.endIndex) { range, _ in
            let text = String(lineText[range]).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty else {
                return true
            }
            let tokenObservation: VNRectangleObservation
            do {
                guard let recognizedBox = try candidate.boundingBox(for: range) else {
                    return true
                }
                tokenObservation = recognizedBox
            } catch {
                return true
            }

            let box = tokenObservation.boundingBox
            let paddingX = 0.003
            let paddingY = 0.004
            let x = clamp(box.minX - paddingX)
            let y = clamp(1 - box.maxY - paddingY)
            let width = clamp(box.width + paddingX * 2)
            let height = clamp(box.height + paddingY * 2)
            tokens.append(
                OCRToken(
                    text: text,
                    x: x,
                    y: y,
                    width: min(width, 1 - x),
                    height: min(height, 1 - y),
                    line: lineIndex,
                    lineText: lineText
                )
            )
            foundToken = true
            return true
        }

        if !foundToken {
            let box = observation.boundingBox
            tokens.append(
                OCRToken(
                    text: lineText,
                    x: clamp(box.minX),
                    y: clamp(1 - box.maxY),
                    width: clamp(box.width),
                    height: clamp(box.height),
                    line: lineIndex,
                    lineText: lineText
                )
            )
        }
    }

    tokens.sort {
        if abs($0.y - $1.y) > 0.012 {
            return $0.y < $1.y
        }
        return $0.x < $1.x
    }

    return OCRResult(width: dimensions.width, height: dimensions.height, tokens: tokens)
}

do {
    guard CommandLine.arguments.count > 1 else {
        throw OCRError.missingInput
    }
    let result = try recognizeText(at: URL(fileURLWithPath: CommandLine.arguments[1]))
    let encoder = JSONEncoder()
    encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
    let data = try encoder.encode(result)
    FileHandle.standardOutput.write(data)
} catch {
    let message = error.localizedDescription
    FileHandle.standardError.write(Data(message.utf8))
    exit(1)
}
