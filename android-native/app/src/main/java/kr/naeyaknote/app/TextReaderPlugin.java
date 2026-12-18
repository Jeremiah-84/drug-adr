package kr.naeyaknote.app;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Rect;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions;

/**
 * Reads the text in a photo (prescription, pill bag, checkup sheet) with Android's on-device
 * text reader (ML Kit, Korean model bundled in the app). Nothing leaves the phone.
 * The web app's own reader (Tesseract) stays as the fallback.
 *
 * read({ image: base64 JPEG }) → { text, w, h, lines: [{ t, x, y, w, h }] }
 */
@CapacitorPlugin(name = "TextReader")
public class TextReaderPlugin extends Plugin {
    private TextRecognizer reader;

    private TextRecognizer reader() {
        if (reader == null) reader = TextRecognition.getClient(new KoreanTextRecognizerOptions.Builder().build());
        return reader;
    }

    @PluginMethod
    public void read(PluginCall call) {
        String b64 = call.getString("image");
        if (b64 == null || b64.isEmpty()) { call.reject("no image"); return; }
        int comma = b64.indexOf(',');
        if (b64.startsWith("data:") && comma > 0) b64 = b64.substring(comma + 1);
        Bitmap bmp;
        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Exception e) { call.reject("decode"); return; }
        if (bmp == null) { call.reject("decode"); return; }
        final int w = bmp.getWidth(), h = bmp.getHeight();
        reader().process(InputImage.fromBitmap(bmp, 0))
            .addOnSuccessListener(text -> {
                JSArray lines = new JSArray();
                for (Text.TextBlock b : text.getTextBlocks()) {
                    for (Text.Line l : b.getLines()) {
                        JSObject o = new JSObject();
                        o.put("t", l.getText());
                        Rect r = l.getBoundingBox();
                        if (r != null) { o.put("x", r.left); o.put("y", r.top); o.put("w", r.width()); o.put("h", r.height()); }
                        lines.put(o);
                    }
                }
                JSObject ret = new JSObject();
                ret.put("text", text.getText());
                ret.put("w", w);
                ret.put("h", h);
                ret.put("lines", lines);
                call.resolve(ret);
            })
            .addOnFailureListener(e -> call.reject(e.getMessage() == null ? "read failed" : e.getMessage()));
    }

    @Override
    protected void handleOnDestroy() {
        if (reader != null) { reader.close(); reader = null; }
    }
}
