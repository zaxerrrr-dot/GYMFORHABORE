import Foundation
import Capacitor
import UIKit

/**
 * Habcore Gym (kl29): "Nie wygaszaj ekranu podczas treningu". The page (lib/wakelock.js) turns the
 * iPhone's auto-lock off while a workout runs and back on when it ends, is paused or the switch in
 * Settings → Workout is off. UIApplication.isIdleTimerDisabled works on every iOS the app supports,
 * also where a WKWebView has no Screen Wake Lock (navigator.wakeLock there only from iOS 18.4, and
 * not reliably). iOS honours it only while the app is in the foreground; leaving the app ends it by
 * itself, and coming back the page asks again.
 *
 * Usage from JS:
 *   const KeepAwake = registerPlugin('KeepAwake')
 *   await KeepAwake.set({ on: true })   // { on: true }
 */
@objc(KeepAwakePlugin)
public class KeepAwakePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KeepAwakePlugin"
    public let jsName = "KeepAwake"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
    ]

    @objc func set(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve(["on": on])
        }
    }
}
