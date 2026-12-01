import SafariServices
import os.log

class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    private let appGroupId = "group.com.wbtoon.shared"

    func beginRequest(with context: NSExtensionContext) {
        let item = context.inputItems.first as? NSExtensionItem
        let message = item?.userInfo?[SFExtensionMessageKey] as? [String: Any]

        if let payload = message {
            let defaults = UserDefaults(suiteName: appGroupId)
            var queue = defaults?.array(forKey: "safari_capture_queue") as? [[String: Any]] ?? []
            queue.append(payload)
            defaults?.set(queue, forKey: "safari_capture_queue")
            os_log("Queued Safari extension capture payload for Wbtoon app.")
        }

        let response = NSExtensionItem()
        response.userInfo = [SFExtensionMessageKey: ["status": "queued"]]
        context.completeRequest(returningItems: [response], completionHandler: nil)
    }
}
