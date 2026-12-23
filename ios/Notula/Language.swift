import Foundation

/// The language picked in Notula's settings. The page reports it, so both halves of the app agree.
enum Language {
    private static let key = "language"

    static var chosen: String? {
        get { UserDefaults.standard.string(forKey: key) }
        set { UserDefaults.standard.set(newValue, forKey: key) }
    }
}

/// A sentence next to its translation, the way the web side of Notula writes them.
func say(_ indonesian: String, _ english: String) -> String {
    Language.chosen == "en" ? english : indonesian
}
