import BackgroundTasks
import Capacitor
import Foundation
import Security
import UIKit
import UserNotifications

/**
 * Habcore Gym (kl26): notifications of what other people did (a like, a comment, a trainer's note,
 * a buddy invitation) on an iPhone without Web Push. The WebView this app runs in has no Web Push,
 * and a free Apple ID (Personal Team) has no Push Notifications capability, so the server keeps
 * each such push as a notice (api/app-notices.js, GET /api/notices) and this plugin reads them:
 *
 *  - in the background, with a BGAppRefreshTask ("pl.habcore.gym.inbox-check", Info.plist): new
 *    notices become local notifications and the icon's badge shows the unread count. iOS decides
 *    when it runs (usually tens of minutes to hours apart, never after the app was swiped away,
 *    not in Low Power Mode or with Background App Refresh off); every run asks for the next one;
 *  - when the page asks (lib/app-notices.js: on open, every minute while open), the page itself
 *    reads the list and tells this plugin the last id it showed (`arm`), so nothing comes twice.
 *
 * APNs (paid Apple Developer account only): a build switched on with ustaw-push.command carries the
 * aps-environment entitlement and Info.plist HabcoreAPNs = YES. Then `registerApns` asks iOS for a
 * device token (event "apnsToken", the page sends it to POST /api/apns/register), the server sends
 * every notice at once, and the background check only keeps the badge right. Without that key the
 * app never asks for a token (asking without the entitlement only fails).
 *
 * The configuration carries the sign-in token, so it lives in the Keychain (this device only,
 * readable after the first unlock), like NudgeCheckPlugin's.
 */
@objc(InboxCheckPlugin)
public class InboxCheckPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    public let identifier = "InboxCheckPlugin"
    public let jsName = "InboxCheck"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "arm", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "disarm", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "badge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "registerApns", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setApns", returnType: CAPPluginReturnPromise),
    ]

    /// Also in Info.plist (BGTaskSchedulerPermittedIdentifiers).
    static let taskId = "pl.habcore.gym.inbox-check"
    private static let account = "inbox-check"
    private static let tokenKey = "habcore.apns.token"
    private static let apnsOnKey = "habcore.apns.on"
    /// The identifiers of the local notifications this plugin posts ("notice-<id>").
    static let notePrefix = "notice-"

    /// Info.plist HabcoreAPNs: the build has the Push Notifications capability (ustaw-push.command).
    static var apnsBuilt: Bool { (Bundle.main.object(forInfoDictionaryKey: "HabcoreAPNs") as? Bool) == true }

    override public func load() {
        NotificationCenter.default.addObserver(self, selector: #selector(didRegister(_:)), name: .capacitorDidRegisterForRemoteNotifications, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(didFail(_:)), name: .capacitorDidFailToRegisterForRemoteNotifications, object: nil)
        // A tap on an APNs notification comes through Capacitor's router; without the
        // push-notifications plugin nobody else takes it. Only in a build with APNs.
        if InboxCheckPlugin.apnsBuilt, bridge?.notificationRouter.pushNotificationHandler == nil {
            bridge?.notificationRouter.pushNotificationHandler = self
        }
    }

    deinit { NotificationCenter.default.removeObserver(self) }

    // MARK: the page's calls

    @objc func arm(_ call: CAPPluginCall) {
        guard let server = call.getString("server"), !server.isEmpty else { call.reject("server is required"); return }
        var config = InboxCheckPlugin.load() ?? [:]
        // The page's mark only moves forward: the background check may have shown more meanwhile.
        let last = max(call.getInt("last") ?? 0, config["last"] as? Int ?? 0)
        config["server"] = server
        config["headers"] = call.getObject("headers") ?? [:]
        config["last"] = last
        config["apns"] = call.getBool("apns") ?? false
        guard InboxCheckPlugin.save(config) else { call.reject("could not keep the check"); return }
        InboxCheckPlugin.schedule()
        call.resolve()
    }

    @objc func disarm(_ call: CAPPluginCall) {
        InboxCheckPlugin.clear()
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: InboxCheckPlugin.taskId)
        call.resolve()
    }

    @objc func state(_ call: CAPPluginCall) {
        call.resolve(["last": InboxCheckPlugin.load()?["last"] as? Int ?? 0])
    }

    @objc func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let refresh: String
            switch UIApplication.shared.backgroundRefreshStatus {
            case .available: refresh = "available"
            case .denied: refresh = "denied"
            case .restricted: refresh = "restricted"
            @unknown default: refresh = "unknown"
            }
            let d = UserDefaults.standard
            call.resolve([
                "apnsBuilt": InboxCheckPlugin.apnsBuilt,
                "apnsOn": InboxCheckPlugin.apnsBuilt && d.bool(forKey: InboxCheckPlugin.apnsOnKey),
                "token": d.string(forKey: InboxCheckPlugin.tokenKey) ?? "",
                "refresh": refresh,
            ])
        }
    }

    @objc func badge(_ call: CAPPluginCall) {
        InboxCheckPlugin.setBadge(max(0, call.getInt("count") ?? 0))
        if (call.getInt("count") ?? 0) == 0 {
            // Read in the app: the notices it posted leave the Notification Centre too.
            let center = UNUserNotificationCenter.current()
            center.getDeliveredNotifications { list in
                let ids = list.map { $0.request.identifier }.filter { $0.hasPrefix(InboxCheckPlugin.notePrefix) }
                if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
            }
        }
        call.resolve()
    }

    @objc func registerApns(_ call: CAPPluginCall) {
        guard InboxCheckPlugin.apnsBuilt else { call.resolve(["asked": false]); return }
        DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() }
        call.resolve(["asked": true])
    }

    @objc func setApns(_ call: CAPPluginCall) {
        UserDefaults.standard.set(call.getBool("on") ?? false, forKey: InboxCheckPlugin.apnsOnKey)
        call.resolve()
    }

    @objc private func didRegister(_ note: Notification) {
        guard InboxCheckPlugin.apnsBuilt, let data = note.object as? Data else { return }
        let token = data.map { String(format: "%02x", $0) }.joined()
        UserDefaults.standard.set(token, forKey: InboxCheckPlugin.tokenKey)
        #if DEBUG
        let env = "sandbox"
        #else
        let env = "production"
        #endif
        // The server tries the other environment once if Apple says the token is not for this one.
        notifyListeners("apnsToken", data: ["token": token, "env": env, "topic": Bundle.main.bundleIdentifier ?? ""], retainUntilConsumed: true)
    }

    @objc private func didFail(_ note: Notification) {
        UserDefaults.standard.set(false, forKey: InboxCheckPlugin.apnsOnKey)
    }

    // MARK: APNs notifications (NotificationHandlerProtocol)

    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        // In front: the page shows its own toast within a minute; the banner says it now.
        return [.banner, .list, .sound, .badge]
    }

    public func didReceive(response: UNNotificationResponse) {
        let url = response.notification.request.content.userInfo["url"] as? String ?? ""
        notifyListeners("noticeTap", data: ["url": url], retainUntilConsumed: true)
    }

    // MARK: the background task

    /// From AppDelegate, before launching ends: iOS only hands a task to a handler registered then.
    static func registerTask() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: taskId, using: nil) { task in
            guard let refresh = task as? BGAppRefreshTask else { task.setTaskCompleted(success: false); return }
            run(refresh)
        }
    }

    /// The next run: iOS treats 15 minutes as "as soon as you like" and picks the moment itself.
    static func schedule() {
        guard load() != nil else { return }
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: taskId)
        let request = BGAppRefreshTaskRequest(identifier: taskId)
        request.earliestBeginDate = Date().addingTimeInterval(15 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    private static func run(_ task: BGAppRefreshTask) {
        guard let config = load() else { task.setTaskCompleted(success: true); return }
        schedule()   // first: a run that iOS cuts short still leaves the next one asked for
        let t = check(config) { task.setTaskCompleted(success: true) }
        task.expirationHandler = { t?.cancel(); task.setTaskCompleted(success: false) }
    }

    /// GET /api/notices?after=<last>: new ones as local notifications (unless APNs brings them),
    /// the badge as the server counts it, and the mark moved on. Offline or an error: nothing changes.
    @discardableResult
    static func check(_ config: [String: Any], done: @escaping () -> Void) -> URLSessionDataTask? {
        guard let server = config["server"] as? String,
              var parts = URLComponents(string: server + "/api/notices") else { done(); return nil }
        let last = config["last"] as? Int ?? 0
        parts.queryItems = [URLQueryItem(name: "after", value: String(last))]
        guard let url = parts.url else { done(); return nil }
        var request = URLRequest(url: url, timeoutInterval: 20)
        for (k, v) in config["headers"] as? [String: String] ?? [:] { request.setValue(v, forHTTPHeaderField: k) }
        let t = URLSession.shared.dataTask(with: request) { data, response, _ in
            defer { done() }
            guard (response as? HTTPURLResponse)?.statusCode == 200, let data = data,
                  let answer = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
            let items = (answer["items"] as? [[String: Any]] ?? []).filter { ($0["id"] as? Int ?? 0) > last }
            let unread = answer["unread"] as? Int ?? 0
            let viaApns = (config["apns"] as? Bool ?? false) && (answer["apns"] as? Bool ?? false)
            if !viaApns { post(items.suffix(5)) }
            setBadge(unread)
            let top = max(last, answer["last"] as? Int ?? 0, items.compactMap { $0["id"] as? Int }.max() ?? 0)
            var next = load() ?? config
            next["last"] = max(top, next["last"] as? Int ?? 0)
            _ = save(next)
        }
        t.resume()
        return t
    }

    /// Up to five at a time (a long night of likes is not twenty banners).
    private static func post<S: Sequence>(_ items: S) where S.Element == [String: Any] {
        let center = UNUserNotificationCenter.current()
        center.getNotificationSettings { s in
            guard s.authorizationStatus == .authorized || s.authorizationStatus == .provisional else { return }
            for it in items {
                guard let id = it["id"] as? Int else { continue }
                let content = UNMutableNotificationContent()
                content.title = it["title"] as? String ?? ""
                content.body = it["body"] as? String ?? ""
                content.sound = .default
                if let tag = it["tag"] as? String, !tag.isEmpty { content.threadIdentifier = tag.components(separatedBy: "-").first ?? tag }
                // `cap_extra` is what Capacitor's local-notifications hands the page on a tap
                // (lib/app-notices.js: extra.notice, extra.url).
                content.userInfo = ["cap_extra": ["notice": id, "url": it["url"] as? String ?? ""]]
                center.add(UNNotificationRequest(identifier: notePrefix + String(id), content: content, trigger: nil))
            }
        }
    }

    static func setBadge(_ n: Int) {
        if #available(iOS 16.0, *) {
            UNUserNotificationCenter.current().setBadgeCount(n) { _ in }
        } else {
            DispatchQueue.main.async { UIApplication.shared.applicationIconBadgeNumber = n }
        }
    }

    // MARK: Keychain

    private static func query() -> [String: Any] {
        return [kSecClass as String: kSecClassGenericPassword,
                kSecAttrService as String: Bundle.main.bundleIdentifier ?? "pl.habcore.gym",
                kSecAttrAccount as String: account]
    }

    static func save(_ config: [String: Any]) -> Bool {
        guard let data = SafeJSON.data(config) else { return false }
        SecItemDelete(query() as CFDictionary)
        var add = query()
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }

    static func load() -> [String: Any]? {
        var q = query()
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    static func clear() { SecItemDelete(query() as CFDictionary) }
}
