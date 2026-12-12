package com.homemade.summitquiz;

import android.app.Activity;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;

public class MainActivity extends Activity {
    private WebView web;
    private boolean exiting = false;

    /** Lets the game's Exit button close the app completely. */
    public class AppBridge {
        @JavascriptInterface
        public void exit() {
            runOnUiThread(() -> exitApp());
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + " TriviaPro/1.0 (personal trivia app)");
        web.addJavascriptInterface(new AppBridge(), "AndroidApp");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
        web.requestFocus();
    }

    /** Stops the sound, closes the app, removes it from recent apps and ends its process. */
    private void exitApp() {
        if (exiting) return;
        exiting = true;
        finishAndRemoveTask();
    }

    // Pressing Home (or switching apps) pauses the sound and the countdown until you come back.
    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) {
            web.evaluateJavascript("window.onAppHidden && window.onAppHidden()", null);
            web.onPause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
            web.evaluateJavascript("window.onAppShown && window.onAppShown()", null);
        }
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.stopLoading();
            web.destroy();
            web = null;
        }
        super.onDestroy();
        if (exiting) android.os.Process.killProcess(android.os.Process.myPid());
    }

    // Back goes back one screen; on the title screen the game asks before exiting.
    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.onBack && window.onBack()", handled -> {
            if (!"true".equals(handled)) exitApp();
        });
    }
}
