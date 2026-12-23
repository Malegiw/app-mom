import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    /// One recorder for the life of the app. It must outlive any page or window.
    let recorder = BackgroundRecorder()
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var page: WebViewController?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene, let app = UIApplication.shared.delegate as? AppDelegate else { return }
        let page = WebViewController(recorder: app.recorder)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = page
        window.makeKeyAndVisible()
        self.window = window
        self.page = page
        if let link = options.urlContexts.first?.url { page.open(link: link) }
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        if let link = contexts.first?.url { page?.open(link: link) }
    }
}
