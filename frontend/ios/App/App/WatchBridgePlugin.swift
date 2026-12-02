import AVFoundation
import Capacitor
import Foundation
import HealthKit
import ImageIO
import UIKit
import UniformTypeIdentifiers
import UserNotifications
import WatchConnectivity

/**
 * The phone's end of the Apple Watch link (frontend lib/watch-sync.js, watch app in ios/App/Watch).
 *
 * Phone → watch: the page hands over a snapshot of the running workout (what to lift, what is
 * done, the rest) as a JSON string. It goes out as the application context, which the watch gets
 * whenever it next can, and as a message too when the watch is reachable right now.
 *
 * Watch → phone: the watch sends what happened on it (a set ticked, with its weight and reps) with
 * transferUserInfo, which iOS delivers even when this app is not running. Every event is written to
 * a file first, so one that arrives while the page is asleep (the phone locked in a pocket) is
 * still there when the page wakes: the page drains the file, applies each event once (by its id)
 * and acknowledges it, which removes it here. A live page is told at once ("watchEvent").
 *
 * The session itself is WatchLink's (below), activated at launch by AppDelegate and not only once
 * the page's plugin loads: iOS wakes the app in the background for what the watch sends, and a
 * session activated only with the page received nothing until the app was opened (#882). The watch
 * sends its events as a message while the phone is in reach (stored here, answered with the ids
 * stored, so they are there in a moment), else with transferUserInfo; it keeps each one until the
 * page has applied it and the snapshot says so (`acked`, lib/watch-sync.js).
 *
 * Without a paired watch nothing happens: status says so and sendSnapshot is a no-op.
 *
 * A Garmin rides along (GarminLink.swift, docs/GARMIN.md): status says `garmin: true` when one with
 * the Habcore Gym app was picked in Garmin Connect, the page then adds its cut-down snapshot
 * (`garmin`) to each sendSnapshot, and the Garmin's events land in the same queue file. The Apple
 * Watch keeps its own snapshot; both can be there at once.
 *
 * Usage from JS:
 *   const WatchBridge = registerPlugin('WatchBridge')
 *   await WatchBridge.status()            // { supported, paired, installed, reachable }
 *   await WatchBridge.sendSnapshot({ json })
 *   const { events } = await WatchBridge.drain()
 *   await WatchBridge.ack({ ids })
 *   WatchBridge.addListener('watchEvent', e => ...)
 *   await WatchBridge.sendClips({ wid, clips: [{ exId, path }] })   // the workout's animations
 *   await WatchBridge.openOnWatch()       // { ok }: a workout started here opens the watch app
 *   await WatchBridge.dropClips()         // the workout is over: clips still on their way are cancelled
 *   WatchBridge.addListener('watchState', ...)   // activated, paired, installed changed: ask status again
 *
 * Animations: only the running workout's, only as files sent with transferFile (the watch keeps
 * them while that workout runs and deletes them after). Each is what this phone shows for that
 * exercise: a file of a downloaded animation pack (`file`), or the app's built-in clip in the app
 * package (`path` under public/: the store build's animated WebP, an MP4 loop in other builds).
 * Made into a small looping GIF here (ImageIO reads animated WebP; AVFoundation the MP4), because
 * the watch shows a frame sequence. Nothing is fetched from anywhere.
 */
@objc(WatchBridgePlugin)
public class WatchBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WatchBridgePlugin"
    public let jsName = "WatchBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendSnapshot", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "drain", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ack", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendClips", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sendRoutines", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openOnWatch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ping", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "dropClips", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "garminStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "garminPick", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "garminStore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "repSamples", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "repSampleText", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "repSampleDelete", returnType: CAPPluginReturnPromise),
    ]

    override public func load() {
        WatchLink.shared.plugin = self
        WatchLink.shared.start()
    }

    /* ---------- the page's calls ---------- */

    @objc func status(_ call: CAPPluginCall) {
        // A Garmin with the Habcore Gym app counts as a watch for the page: it then sends snapshots.
        let g = GarminLink.shared
        let garmin = GarminLink.onMain { g.anyInstalled() }
        guard WCSession.isSupported() else {
            call.resolve(["supported": garmin, "paired": garmin, "installed": garmin, "reachable": GarminLink.onMain { g.anyReachable() }, "garmin": garmin])
            return
        }
        let s = WCSession.default
        call.resolve([
            "supported": true,
            // A Garmin needs no WatchConnectivity session to be up.
            "activated": s.activationState == .activated || garmin,
            "paired": s.isPaired || garmin,
            "installed": s.isWatchAppInstalled || garmin,
            "reachable": s.isReachable || GarminLink.onMain { g.anyReachable() },
            "garmin": garmin,
        ])
    }

    /* ---------- the rep counter's test files (kl31, Settings → Apple Watch → Rep samples) ---------- */

    static var repDir: URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("RepSamples")
    }

    /// The files the watch sent, newest first: { name, size, at, header } (`header`: the "# key=value" line).
    @objc func repSamples(_ call: CAPPluginCall) {
        let fm = FileManager.default
        let keys: [URLResourceKey] = [.fileSizeKey, .contentModificationDateKey]
        let files = ((try? fm.contentsOfDirectory(at: WatchBridgePlugin.repDir, includingPropertiesForKeys: keys)) ?? [])
            .filter { $0.pathExtension == "csv" }
        var out: [[String: Any]] = []
        for f in files {
            let v = try? f.resourceValues(forKeys: Set(keys))
            var header = ""
            if let h = try? FileHandle(forReadingFrom: f) {
                let data = h.readData(ofLength: 400)
                try? h.close()
                header = String(decoding: data, as: UTF8.self).components(separatedBy: "\n").first ?? ""
            }
            out.append(["name": f.lastPathComponent, "size": v?.fileSize ?? 0,
                        "at": ((v?.contentModificationDate ?? Date()).timeIntervalSince1970 * 1000).rounded(), "header": header])
        }
        out.sort { ($0["name"] as? String ?? "") > ($1["name"] as? String ?? "") }
        call.resolve(["files": out])
    }

    private static func repFile(_ call: CAPPluginCall) -> URL? {
        guard let name = call.getString("name"), name.hasSuffix(".csv"), !name.contains("/"), !name.contains("..") else { return nil }
        return repDir.appendingPathComponent(name)
    }

    @objc func repSampleText(_ call: CAPPluginCall) {
        guard let f = WatchBridgePlugin.repFile(call), let data = try? Data(contentsOf: f), data.count <= 2_000_000 else {
            call.reject("no such sample"); return
        }
        call.resolve(["text": String(decoding: data, as: UTF8.self)])
    }

    @objc func repSampleDelete(_ call: CAPPluginCall) {
        if let f = WatchBridgePlugin.repFile(call) { try? FileManager.default.removeItem(at: f) }
        call.resolve()
    }

    /* ---------- the Garmin (Settings → Garmin, views/GarminSettings.jsx) ---------- */

    @objc func garminStatus(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(GarminLink.shared.status()) }
    }

    /// Garmin Connect Mobile opens with its list of watches; the picked ones come back by URL.
    @objc func garminPick(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["ok": GarminLink.shared.pick()]) }
    }

    @objc func garminStore(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["ok": GarminLink.shared.openStore()]) }
    }

    /// A workout started on the phone: the watch app opens with it (Settings → Apple Watch, "Open on
    /// the watch"). HealthKit wakes the watch app with the workout's planned type (the page's
    /// `type`, else strength training), and the watch starts its workout session (OpenGymWatchApp's
    /// delegate). Only with a paired watch that has the app; anything else resolves { ok: false }
    /// and nothing happens.
    @objc func openOnWatch(_ call: CAPPluginCall) {
        // A Garmin with the app shows its own "open Habcore Gym?" prompt.
        let garmin = GarminLink.onMain { GarminLink.shared.open() }
        // Why it could not, for Settings → Apple Watch (Habcore Gym, kl24): it used to fail silently.
        let s = WCSession.default
        let why: String? = !WCSession.isSupported() ? "unsupported"
            : s.activationState != .activated ? "inactive"
            : !s.isPaired ? "unpaired"
            : !s.isWatchAppInstalled ? "missing"
            : !HKHealthStore.isHealthDataAvailable() ? "health" : nil
        if let why = why {
            call.resolve(["ok": garmin, "reason": why])
            return
        }
        let config = HKWorkoutConfiguration()
        // The type the page planned (lib/health-connect.js plannedType, #799): a run opens as a run.
        config.activityType = AppleHealthPlugin.activityTypes[call.getString("type") ?? ""] ?? .traditionalStrengthTraining
        config.locationType = .indoor
        WatchBridgePlugin.health.startWatchApp(with: config) { ok, error in
            var out: [String: Any] = ["ok": ok || garmin]
            if !ok { out["reason"] = "healthkit"; if let e = error { out["error"] = "\((e as NSError).code) \(e.localizedDescription)" } }
            call.resolve(out)
        }
    }

    /// The link check (Settings → Devices): a message the watch app answers, timed here. Only with a
    /// reachable watch; no answer in 5 s is { ok: false }. The page never waits on it.
    @objc func ping(_ call: CAPPluginCall) {
        guard WCSession.isSupported() else { call.resolve(["ok": false]); return }
        let s = WCSession.default
        guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled, s.isReachable else {
            call.resolve(["ok": false])
            return
        }
        let start = DispatchTime.now()
        var done = false // main queue only: the reply, the error and the timeout race to resolve once
        func finish(_ result: [String: Any]) {
            DispatchQueue.main.async {
                if done { return }
                done = true
                call.resolve(result)
            }
        }
        s.sendMessage(["ping": 1], replyHandler: { _ in
            let ms = Double(DispatchTime.now().uptimeNanoseconds - start.uptimeNanoseconds) / 1_000_000
            finish(["ok": true, "ms": ms])
        }, errorHandler: { _ in finish(["ok": false]) })
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { finish(["ok": false]) }
    }

    private static let health = HKHealthStore()

    @objc func sendSnapshot(_ call: CAPPluginCall) {
        guard let json = call.getString("json") else {
            call.reject("json is required")
            return
        }
        WatchBridgePlugin.keepActivity(of: json)
        // Kept on disk whatever happens below (kl24): a watch app that opens asks for it
        // (WatchLink, "want": "snapshot"), and the answer needs no page and no WatchConnectivity
        // state that may be stale here (a watch app installed or opened since).
        let at = WatchBridgePlugin.stampSnapshot()
        WatchLink.shared.keepSnapshot(json, at: at)
        // The Garmin's cut-down snapshot (lib/garmin-snapshot.js), when the page made one.
        var garminSent = false
        if let g = call.getString("garmin") { garminSent = GarminLink.onMain { GarminLink.shared.send(g) } }
        guard WCSession.isSupported() else { call.resolve(["sent": garminSent]); return }
        let s = WCSession.default
        // Not `isWatchAppInstalled` (kl24): it can lag behind a watch app installed or reinstalled
        // from Xcode, and the context is what that watch app reads when it opens. Without the app
        // on the watch the update just fails, and nothing else happens.
        guard s.activationState == .activated, s.isPaired else {
            call.resolve(["sent": garminSent])
            return
        }
        // Stamped: iOS does not deliver an application context equal to the last one, and the page
        // sends the same snapshot again on purpose when the watch app was (re)installed. The watch
        // reads "snapshot", and skips a stamp older than the newest it applied (SnapshotOrder), so
        // the stamp goes up with every snapshot whatever the clock does (nextStamp).
        let payload: [String: Any] = ["snapshot": json, "at": at]
        do {
            try s.updateApplicationContext(payload)
        } catch {
            call.resolve(["sent": garminSent, "error": error.localizedDescription])
            return
        }
        if s.isReachable, s.isWatchAppInstalled {
            s.sendMessage(payload, replyHandler: nil, errorHandler: nil)
        }
        call.resolve(["sent": true])
    }

    static let snapshotAtKey = "watchSnapshotAt"
    private static let stampLock = NSLock()

    /// The stamp for the next snapshot (seconds since 1970): the clock, but always after the last
    /// one given. The watch applies snapshots in the order of their stamps, and a phone whose
    /// clock went back (a time correction, a clock set by hand, less than SnapshotOrder's six
    /// hours) sent stamps the watch took for old: it skipped every snapshot until the clock had
    /// caught up, a set ticked on the phone never showing on the wrist. Kept on disk, so the order
    /// holds across launches of the app.
    static func nextStamp(now: Double, last: Double) -> Double {
        guard last.isFinite, last > 0 else { return now }
        return max(now, last + 0.001)
    }

    static func stampSnapshot() -> Double {
        stampLock.lock()
        defer { stampLock.unlock() }
        let d = UserDefaults.standard
        let at = nextStamp(now: Date().timeIntervalSince1970, last: d.double(forKey: snapshotAtKey))
        d.set(at, forKey: snapshotAtKey)
        return at
    }

    @objc func drain(_ call: CAPPluginCall) {
        WatchLink.shared.queue.async {
            call.resolve(["events": WatchLink.shared.readEvents()])
        }
    }

    @objc func ack(_ call: CAPPluginCall) {
        let ids = Set((call.getArray("ids") ?? []).compactMap { $0 as? String })
        WatchLink.shared.queue.async {
            let left = WatchLink.shared.readEvents().filter { event in
                guard let id = event["id"] as? String else { return false }
                return !ids.contains(id)
            }
            WatchLink.shared.writeEvents(left)
            call.resolve()
        }
    }

    /// Every routine the watch can start, as a file (lib/watch-routines-file.js): the snapshot is
    /// size-limited, a file is not. It queues until the watch is there; a newer one replaces any
    /// still waiting, and the watch keeps only the newest.
    @objc func sendRoutines(_ call: CAPPluginCall) {
        guard let json = call.getString("json"), WCSession.isSupported() else { call.resolve(["sent": false]); return }
        let s = WCSession.default
        guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { call.resolve(["sent": false]); return }
        // Named by its hash: a file still on its way is never written over.
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("routines-\(call.getString("hash") ?? "x").json")
        guard (try? json.write(to: url, atomically: true, encoding: .utf8)) != nil else { call.resolve(["sent": false]); return }
        for t in s.outstandingFileTransfers where t.file.metadata?["kind"] as? String == "routines" { t.cancel() }
        s.transferFile(url, metadata: ["kind": "routines"])
        call.resolve(["sent": true])
    }

    /// The workout is over: its clips still waiting to go to the watch are cancelled (they would
    /// pile up in the queue while the watch is away, and the watch drops them on arrival anyway).
    @objc func dropClips(_ call: CAPPluginCall) {
        if WCSession.isSupported(), WCSession.default.activationState == .activated {
            WCSession.default.outstandingFileTransfers.filter { $0.file.metadata?["kind"] == nil }.forEach { $0.cancel() }
        }
        clipQueue.async { self.clipsSent = [:] }
        call.resolve()
    }

    /// The phone's GIF cache (Caches/watch-clips): the most recently used few dozen are kept.
    static func pruneClipCache(keep: Int = 60) {
        let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("watch-clips")
        let keys: [URLResourceKey] = [.contentModificationDateKey]
        guard let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: keys), files.count > keep else { return }
        let dated = files.map { ($0, (try? $0.resourceValues(forKeys: Set(keys)).contentModificationDate) ?? .distantPast) }
        for (url, _) in dated.sorted(by: { $0.1 > $1.1 }).dropFirst(keep) { try? FileManager.default.removeItem(at: url) }
    }

    /// The clips already on their way for each workout, by exercise.
    private var clipsSent: [String: Set<String>] = [:]
    private let clipQueue = DispatchQueue(label: "ch.opengym.watch-clips", qos: .utility)

    @objc func sendClips(_ call: CAPPluginCall) {
        guard let wid = call.getString("wid"), WCSession.isSupported() else { call.resolve(["sent": 0]); return }
        let s = WCSession.default
        guard s.activationState == .activated, s.isPaired, s.isWatchAppInstalled else { call.resolve(["sent": 0]); return }
        let clips = (call.getArray("clips") ?? []).compactMap { $0 as? [String: Any] }
        call.resolve(["queued": clips.count])
        // Another workout's clips still queued (the watch was away): cancelled, this one's go first.
        for t in s.outstandingFileTransfers where t.file.metadata?["kind"] == nil && (t.file.metadata?["wid"] as? String) != wid { t.cancel() }
        clipQueue.async {
            var sent = self.clipsSent[wid] ?? []
            if self.clipsSent.count > 4 { self.clipsSent = self.clipsSent.filter { $0.key == wid } }
            defer { WatchBridgePlugin.pruneClipCache() }
            for clip in clips {
                guard let exId = clip["exId"] as? String, !sent.contains(exId),
                      let gif = WatchBridgePlugin.gifFor(clip, named: exId) else { continue }
                s.transferFile(gif, metadata: ["exId": exId, "wid": wid])
                sent.insert(exId)
            }
            self.clipsSent[wid] = sent
        }
    }

    /// The clip as a small GIF: a file of a downloaded animation pack (`packId` + `drawing`, read
    /// through Background Assets, never by path) or a file in the app package (`path` under
    /// public/). Anything else is refused.
    static func gifFor(_ clip: [String: Any], named exId: String) -> URL? {
        let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("watch-clips")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        if let pack = clip["packId"] as? String, let drawing = clip["drawing"] as? String {
            let out = dir.appendingPathComponent("\(pack)-\(drawing).gif")
            if FileManager.default.fileExists(atPath: out.path) { touch(out); return out }
            guard let data = AnimationPacksPlugin.packData(pack, drawing) else { return nil }
            return ClipCodec.makeGif(data: data, to: out, maxPixels: 160) ? out : nil
        }
        guard let path = clip["path"] as? String, !path.hasPrefix("/"), !path.contains(".."),
              ["webp", "gif", "mp4"].contains((path as NSString).pathExtension.lowercased()) else { return nil }
        let source = Bundle.main.bundleURL.appendingPathComponent("public").appendingPathComponent(path)
        guard FileManager.default.isReadableFile(atPath: source.path) else { return nil }
        return gif(for: source, named: exId)
    }

    /// A small looping GIF of a clip (160 px), cached by exercise: an animated WebP or GIF frame by
    /// frame through ImageIO, an MP4 sampled about ten times a second through AVFoundation.
    static func gif(for source: URL, named name: String) -> URL? {
        let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("watch-clips")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let safe = name.replacingOccurrences(of: "/", with: "_")
        let out = dir.appendingPathComponent(safe + ".gif")
        if FileManager.default.fileExists(atPath: out.path) { touch(out); return out }
        if source.pathExtension.lowercased() != "mp4" { return gifFromImage(source, to: out) }
        let asset = AVURLAsset(url: source)
        let seconds = CMTimeGetSeconds(asset.duration)
        guard seconds.isFinite, seconds > 0 else { return nil }
        let gen = AVAssetImageGenerator(asset: asset)
        gen.appliesPreferredTrackTransform = true
        gen.maximumSize = CGSize(width: 160, height: 160)
        gen.requestedTimeToleranceBefore = .zero
        gen.requestedTimeToleranceAfter = .zero
        let count = max(2, min(30, SafeNum.int(seconds * 10)))
        let step = seconds / Double(count)
        guard let dest = CGImageDestinationCreateWithURL(out as CFURL, UTType.gif.identifier as CFString, count, nil) else { return nil }
        CGImageDestinationSetProperties(dest, [kCGImagePropertyGIFDictionary as String: [kCGImagePropertyGIFLoopCount as String: 0]] as CFDictionary)
        let frameProps = [kCGImagePropertyGIFDictionary as String: [kCGImagePropertyGIFDelayTime as String: step]] as CFDictionary
        var added = 0
        for i in 0..<count {
            let t = CMTime(seconds: step * Double(i), preferredTimescale: 600)
            if let img = try? gen.copyCGImage(at: t, actualTime: nil) {
                CGImageDestinationAddImage(dest, img, frameProps)
                added += 1
            }
        }
        guard added > 0, CGImageDestinationFinalize(dest) else {
            try? FileManager.default.removeItem(at: out)
            return nil
        }
        return out
    }

    /// Used now: kept longest by the cache's pruning.
    private static func touch(_ url: URL) {
        try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path)
    }

    /// An animated WebP or GIF, frame by frame with its delays (WatchCore ClipCodec, the same code
    /// CI tests on a synthetic clip).
    private static func gifFromImage(_ source: URL, to out: URL) -> URL? {
        ClipCodec.makeGif(from: source, to: out, maxPixels: 160) ? out : nil
    }

    /* ---------- "still going?" from the watch (#904) ---------- */

    static let idleWidKey = "watchIdleWid"
    static let idleActiveAtKey = "watchIdleActiveAt"

    /// The running workout and when it was last used on this phone, from the newest snapshot the
    /// page handed over (sent to the watch or not), kept on disk: the watch may ask while the app
    /// was woken in the background only to answer it.
    static func keepActivity(of json: String) {
        let snap = json.data(using: .utf8).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
        let active = snap?["active"] as? [String: Any]
        let d = UserDefaults.standard
        if let wid = active?["id"] as? String { d.set(wid, forKey: idleWidKey) } else { d.removeObject(forKey: idleWidKey) }
        if let at = active?["activeAt"] as? NSNumber { d.set(at.doubleValue, forKey: idleActiveAtKey) } else { d.removeObject(forKey: idleActiveAtKey) }
    }

}

/**
 * The phone's WatchConnectivity session, from launch on (AppDelegate), for the page's plugin and
 * for the background launches iOS makes for the watch: a set sent while the phone is locked is on
 * disk here at once, and the watch's "still going?" is answered with the page asleep.
 */
final class WatchLink: NSObject, WCSessionDelegate {
    static let shared = WatchLink()
    /// A new event from the watch is on disk (userInfo "event": it as sent).
    static let eventStored = Notification.Name("OpenGymWatchEventStored")
    /// The page's plugin, once it loaded: told of new events and of the link changing.
    weak var plugin: WatchBridgePlugin?
    let queue = DispatchQueue(label: "ch.opengym.watch-events")

    func start() {
        guard WCSession.isSupported() else { return }
        let session = WCSession.default
        session.delegate = self
        if session.activationState != .activated { session.activate() }
        if !observing {
            observing = true
            // The app in front: the page applies the watch's start itself, the note is not needed.
            NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { _ in
                UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: [WatchLink.startNoteId])
            }
        }
    }
    private var observing = false

    /* ---------- a workout started on the watch, the app not in front (Habcore Gym, kl24) ---------- */

    static let startNoteId = "og-watch-start"
    /// lib/forgotten-phone.js ASK_NOTIFICATION_ID (LocalNotifications names a request by its id).
    static let stillTrainingId = "3100"
    /// What the watch does in a workout (lib/watch-sync.js WORKOUT_EVENTS, its start and "Keep going").
    static let workoutEvents: Set<String> = ["start", "setDone", "setHr", "finish", "discard", "rest", "addSet", "removeSet", "stillHere"]

    /// The watch started a workout while this app is in the background or not running: iOS woke it
    /// for the watch's message, but the page (which starts the workout here) runs only once the app is
    /// opened. Until then the iPhone showed nothing at all, which read as "the phone does not start
    /// it". A notification says so; a tap opens the app and the workout starts here (the event is on
    /// disk already). Nothing while the app is in front: the page starts it at once.
    func noteWatchStart() {
        DispatchQueue.main.async {
            guard UIApplication.shared.applicationState != .active else { return }
            let pl = (Locale.preferredLanguages.first ?? "").lowercased().hasPrefix("pl")
            let content = UNMutableNotificationContent()
            content.title = pl ? "Trening na Apple Watch" : "Workout on Apple Watch"
            content.body = pl ? "Zaczęty na zegarku. Dotknij, aby śledzić go też na iPhonie." : "Started on your watch. Tap to follow it on your iPhone too."
            content.sound = nil
            content.threadIdentifier = WatchLink.startNoteId
            var task: UIBackgroundTaskIdentifier = .invalid
            task = UIApplication.shared.beginBackgroundTask(withName: "watch-start") {
                UIApplication.shared.endBackgroundTask(task)
                task = .invalid
            }
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: WatchLink.startNoteId, content: content, trigger: nil)) { _ in
                DispatchQueue.main.async { if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid } }
            }
        }
    }

    func tell(_ name: String, _ data: [String: Any]) {
        DispatchQueue.main.async { self.plugin?.notifyListeners(name, data: data) }
    }

    /// Before it ends a workout as forgotten, the watch asks whether it goes on here (its copy may
    /// be stale): the answer is the workout this phone runs and when it was last used in it.
    /// The watch's events while the phone is in reach come the same way, as one message: each is
    /// stored (on disk before the answer), and the answer names the ids stored, so the watch need
    /// not send them again by transfer.
    public func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
        if let list = message["events"] as? [String] {
            let got = list.compactMap { store($0) }
            if !got.isEmpty { tell("watchEvent", [:]) }
            replyHandler(["got": got])
            return
        }
        // The watch app opened (or came back in reach) and asks for the phone's newest snapshot
        // (kl24): the running workout reaches it even when the application context did not (a
        // watch asleep when the workout started, a context the system had not handed over yet).
        if (message["want"] as? String) == "snapshot" {
            replyHandler(lastSnapshot() ?? [:])
            return
        }
        guard message["idleCheck"] != nil else { replyHandler([:]); return }
        let d = UserDefaults.standard
        var answer: [String: Any] = [:]
        if let wid = d.string(forKey: WatchBridgePlugin.idleWidKey) { answer["wid"] = wid }
        if d.object(forKey: WatchBridgePlugin.idleActiveAtKey) != nil { answer["activeAt"] = d.double(forKey: WatchBridgePlugin.idleActiveAtKey) }
        replyHandler(answer)
    }

    /// The running workout's heart rate and active calories from the watch, live (kl29: at most
    /// every 5 s): handed to a page that is there; nothing kept (a newer one is on its way).
    public func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        if let live = message["live"] as? [String: Any] { tell("watchLive", live) }
    }

    /* ---------- the watch's side ---------- */

    public func session(_ session: WCSession, didReceiveUserInfo userInfo: [String: Any] = [:]) {
        guard let json = userInfo["event"] as? String, store(json) != nil else { return }
        tell("watchEvent", [:])
    }

    /// One event from the watch into the queue file, once (by its id). On disk before this returns:
    /// once a transfer's delegate call has returned, WatchConnectivity counts it as delivered, and
    /// an app woken in the background for it may be suspended right after. Returns its id, or nil
    /// when it is not an event.
    @discardableResult
    func store(_ json: String) -> String? {
        guard let data = json.data(using: .utf8),
              let event = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let id = event["id"] as? String else { return nil }
        // Stored (or there already) is what the answer to the watch means: an event that could not
        // be written is not named, so the watch keeps sending it instead of counting it delivered.
        var stored = true, added = false
        queue.sync {
            var events = self.readEvents()
            if !events.contains(where: { ($0["id"] as? String) == id }) {
                events.append(event)
                stored = self.writeEvents(events)
                added = stored
            }
        }
        // A new start from the watch (not a copy sent again): told, if the app is not in front.
        if added, (event["type"] as? String) == "start" { noteWatchStart() }
        // The workout goes on at the wrist, or ended there (kl27): the phone's "Still training?"
        // planned for 45 minutes after its own last look is taken back at once, page asleep or not.
        // It went out after the workout had been finished on the watch (owner, twice). The page
        // plans it again, from its newest set, when it runs and the workout still does.
        if added, let type = event["type"] as? String, WatchLink.workoutEvents.contains(type) {
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [WatchLink.stillTrainingId])
        }
        // The rest alarm follows a +15, −15 or Skip at the wrist while the page sleeps (RestAlertPlugin, upstream 1.4.6).
        if added { NotificationCenter.default.post(name: WatchLink.eventStored, object: nil, userInfo: ["event": event]) }
        return stored ? id : nil
    }

    /// The watch's rep-counter test files (Watch/RepSensor.swift RepSamples, its "Counting test
    /// mode"): kept in Documents/RepSamples, which a Mac's Finder shows with the iPhone plugged in
    /// (iPhone › Files › Habcore Gym, Info.plist UIFileSharingEnabled; not the Files app), to be
    /// passed on for tuning. Anything else is not taken.
    public func session(_ session: WCSession, didReceive file: WCSessionFile) {
        guard (file.metadata?["kind"] as? String) == "repSamples" else { return }
        let fm = FileManager.default
        let raw = (file.metadata?["name"] as? String) ?? file.fileURL.lastPathComponent
        let name = raw.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "..", with: "_")
        guard name.hasSuffix(".csv") else { return }
        let dir = fm.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("RepSamples")
        try? fm.createDirectory(at: dir, withIntermediateDirectories: true)
        let dest = dir.appendingPathComponent(name)
        try? fm.removeItem(at: dest)
        // The file is gone once this returns: moved now.
        try? fm.moveItem(at: file.fileURL, to: dest)
        // Settings → Apple Watch → Rep samples, when it is open (kl31).
        tell("repSamples", ["name": name])
    }

    /// The page asked for the status before the session was up (right after launch): it is told now.
    public func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
        tell("watchState", ["activated": activationState == .activated])
    }

    /// A watch paired or unpaired, the app installed on it or removed.
    public func sessionWatchStateDidChange(_ session: WCSession) {
        tell("watchState", ["paired": session.isPaired, "installed": session.isWatchAppInstalled])
    }
    /// The watch app came into reach (launched mid-workout, back in range): it gets the running
    /// workout now. iOS hands the application context over when it chooses, which lagged far behind
    /// a watch switched on mid-workout, and the page that would send again sleeps while the app is in
    /// the background. The last snapshot goes as a message (its stamp unchanged, which the watch
    /// accepts), and an awake page is told so it sends a fresh one.
    public func sessionReachabilityDidChange(_ session: WCSession) {
        guard session.isReachable else { return }
        tell("watchState", ["reachable": true])
        let last = session.applicationContext
        if last["snapshot"] != nil { session.sendMessage(last, replyHandler: nil, errorHandler: nil) }
    }
    public func sessionDidBecomeInactive(_ session: WCSession) {}
    public func sessionDidDeactivate(_ session: WCSession) {
        // A different watch was paired: start a session with that one.
        WCSession.default.activate()
    }

    /* ---------- the newest snapshot, for a watch that asks (kl24) ---------- */

    private var snapshotURL: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("watch-snapshot.json")
    }

    func keepSnapshot(_ json: String, at: Double) {
        queue.async {
            guard let data = SafeJSON.data(["snapshot": json, "at": at]) else { return }
            try? data.write(to: self.snapshotURL, options: .atomic)
        }
    }

    /// { snapshot, at } as sendSnapshot last had it, or nil.
    func lastSnapshot() -> [String: Any]? {
        queue.sync {
            guard let data = try? Data(contentsOf: snapshotURL),
                  let o = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  o["snapshot"] is String else { return nil }
            return o
        }
    }

    /* ---------- the queue file ---------- */

    private var fileURL: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("watch-events.json")
    }

    /// Only on `queue`.
    func readEvents() -> [[String: Any]] {
        guard let data = try? Data(contentsOf: fileURL),
              let list = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else { return [] }
        return list
    }

    /// Only on `queue`. Whether the file was written.
    @discardableResult
    func writeEvents(_ events: [[String: Any]]) -> Bool {
        // A queue no page drained for a long time is capped, oldest first: many workouts' sets.
        let kept = Array(events.suffix(1000))
        guard let data = SafeJSON.data(kept) else { return false }
        return (try? data.write(to: fileURL, options: .atomic)) != nil
    }
}
