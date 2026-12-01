import UIKit
import Social
import UniformTypeIdentifiers

class ShareViewController: SLComposeServiceViewController {
    private let appGroupId = "group.com.wbtoon.shared"

    override func isContentValid() -> Bool {
        return true
    }

    override func didSelectPost() {
        guard let extensionItems = extensionContext?.inputItems as? [NSExtensionItem] else {
            extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
            return
        }

        let group = DispatchGroup()
        var sharedUrls: [String] = []

        for item in extensionItems {
            for provider in item.attachments ?? [] {
                if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                    group.enter()
                    provider.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { data, _ in
                        if let url = data as? URL {
                            sharedUrls.append(url.absoluteString)
                        }
                        group.leave()
                    }
                }
            }
        }

        group.notify(queue: .main) {
            if !sharedUrls.isEmpty {
                let defaults = UserDefaults(suiteName: self.appGroupId)
                var existing = defaults?.stringArray(forKey: "share_extension_urls") ?? []
                existing.append(contentsOf: sharedUrls)
                defaults?.set(existing, forKey: "share_extension_urls")
            }
            self.extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
        }
    }

    override func configurationItems() -> [Any]! {
        return []
    }
}
