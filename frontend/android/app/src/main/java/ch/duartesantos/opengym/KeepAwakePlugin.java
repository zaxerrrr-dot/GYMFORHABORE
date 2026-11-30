package ch.duartesantos.opengym;

import android.app.Activity;
import android.view.WindowManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Habcore Gym (kl29): "Nie wygaszaj ekranu podczas treningu". The page (lib/wakelock.js) keeps the
 * screen on while a workout runs (FLAG_KEEP_SCREEN_ON on the activity's window: no permission, only
 * while the app is on screen) and lets it sleep again when the workout ends, is paused or the switch
 * in Settings → Workout is off. The Android WebView has no Screen Wake Lock of its own.
 *
 * Usage from JS:
 *   registerPlugin('KeepAwake').set({ on: true })   // { on: true }
 */
@CapacitorPlugin(name = "KeepAwake")
public class KeepAwakePlugin extends Plugin {
    @PluginMethod
    public void set(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        Activity a = getActivity();
        if (a == null) { call.reject("no activity"); return; }
        a.runOnUiThread(() -> {
            if (on) a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            JSObject r = new JSObject();
            r.put("on", on);
            call.resolve(r);
        });
    }
}
