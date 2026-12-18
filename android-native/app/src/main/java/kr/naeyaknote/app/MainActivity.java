package kr.naeyaknote.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(TextReaderPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Back button: let the app step back a screen first; from the home screen, leave the app.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() == null || getBridge().getWebView() == null) { moveTaskToBack(true); return; }
                getBridge().getWebView().evaluateJavascript(
                    "(window.__naeyakBack && window.__naeyakBack()) ? 1 : 0",
                    value -> { if (!"1".equals(value)) moveTaskToBack(true); });
            }
        });
    }
}
