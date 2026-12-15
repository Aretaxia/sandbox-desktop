import Foundation
import Speech

enum LegacyAppleSpeechEngine {
  enum Failure: LocalizedError {
    case unavailable
    case unsupportedLocale(String)

    var errorDescription: String? {
      switch self {
      case .unavailable: return "Speech transcription is not available."
      case .unsupportedLocale(let locale): return "Locale not supported: \(locale)"
      }
    }
  }

  private static func bcp47(_ locale: Locale) -> String {
    locale.identifier.replacingOccurrences(of: "_", with: "-")
  }

  private static func onDeviceLocales() -> [Locale] {
    SFSpeechRecognizer.supportedLocales()
      .filter { locale in
        guard let recognizer = SFSpeechRecognizer(locale: locale) else { return false }
        return recognizer.supportsOnDeviceRecognition
      }
      .sorted { bcp47($0) < bcp47($1) }
  }

  private static func resolveLocale(_ identifier: String) -> Locale? {
    let direct = Locale(identifier: identifier)
    if let recognizer = SFSpeechRecognizer(locale: direct), recognizer.supportsOnDeviceRecognition {
      return direct
    }
    let normalized = identifier.replacingOccurrences(of: "_", with: "-").lowercased()
    let language = normalized.split(separator: "-").first.map(String.init) ?? normalized
    let sameLanguage = SFSpeechRecognizer.supportedLocales()
      .filter { bcp47($0).lowercased().split(separator: "-").first.map(String.init) == language }
      .sorted { bcp47($0) < bcp47($1) }
    if let exact = sameLanguage.first(where: {
      bcp47($0).lowercased() == normalized && (SFSpeechRecognizer(locale: $0)?.supportsOnDeviceRecognition ?? false)
    }) {
      return exact
    }
    return sameLanguage.first { SFSpeechRecognizer(locale: $0)?.supportsOnDeviceRecognition ?? false }
  }

  private static func requestAuthorization() async -> SFSpeechRecognizerAuthorizationStatus {
    let current = SFSpeechRecognizer.authorizationStatus()
    if current != .notDetermined { return current }
    return await withCheckedContinuation { continuation in
      SFSpeechRecognizer.requestAuthorization { status in
        continuation.resume(returning: status)
      }
    }
  }

  static func supportedLocales() throws -> [String] {
    let locales = onDeviceLocales().map(bcp47)
    guard !locales.isEmpty else { throw Failure.unavailable }
    return locales
  }

  static func prepare(_ identifier: String) async throws -> String {
    guard let locale = resolveLocale(identifier) else {
      throw onDeviceLocales().isEmpty ? Failure.unavailable : Failure.unsupportedLocale(identifier)
    }
    guard await requestAuthorization() == .authorized else {
      throw Failure.unavailable
    }
    guard let recognizer = SFSpeechRecognizer(locale: locale),
          recognizer.isAvailable,
          recognizer.supportsOnDeviceRecognition else {
      throw Failure.unavailable
    }
    return bcp47(locale)
  }

  static func transcribe(_ identifier: String, file: URL) async throws -> String {
    guard file.isFileURL else { throw CocoaError(.fileReadUnsupportedScheme) }
    guard await requestAuthorization() == .authorized else {
      throw Failure.unavailable
    }
    guard let locale = resolveLocale(identifier) else {
      throw Failure.unsupportedLocale(identifier)
    }
    guard let recognizer = SFSpeechRecognizer(locale: locale),
          recognizer.isAvailable,
          recognizer.supportsOnDeviceRecognition else {
      throw Failure.unavailable
    }

    let request = SFSpeechURLRecognitionRequest(url: file)
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = false
    request.addsPunctuation = true

    return try await withCheckedThrowingContinuation { continuation in
      var settled = false
      let lock = NSLock()
      func settle(_ result: Result<String, Error>) {
        lock.lock()
        defer { lock.unlock() }
        guard !settled else { return }
        settled = true
        continuation.resume(with: result)
      }

      var task: SFSpeechRecognitionTask?
      task = recognizer.recognitionTask(with: request) { result, error in
        if let result, result.isFinal {
          task = nil
          settle(.success(result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)))
          return
        }
        if let error {
          task = nil
          let nsError = error as NSError
          // kAFAssistantErrorDomain 1110 / SFSpeechRecognizer "No speech detected" is an empty utterance.
          if nsError.domain == "kAFAssistantErrorDomain" && (nsError.code == 1110 || nsError.code == 203) {
            settle(.success(""))
            return
          }
          settle(.failure(error))
        }
      }
      if task == nil {
        settle(.failure(Failure.unavailable))
      }
    }
  }
}
