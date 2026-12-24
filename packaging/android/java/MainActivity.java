package com.myownresto.mobile;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.webkit.JavaScriptReplyProxy;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.*;
import java.util.Collections;
import org.json.*;

public final class MainActivity extends Activity {
    private WebView web;
    private String origin;
    private JSONObject pending;
    private JavaScriptReplyProxy pendingReply;
    private boolean listening;
    private final BroadcastReceiver refresh = new BroadcastReceiver(){
        @Override public void onReceive(Context c, Intent intent) {
            web.evaluateJavascript("window.dispatchEvent(new Event('pos-token-refresh'))",null);
        }
    };
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        origin=getString(R.string.pos_origin);
        PosMessaging.channel(this);
        FrameLayout frame=new FrameLayout(this);
        frame.setBackgroundColor(0xff103b31);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web=new WebView(this);
        frame.addView(web);
        setContentView(frame);
        web.setBackgroundColor(0xfffff8e9);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setUserAgentString(s.getUserAgentString()+" MyOwnRestoAndroid/1.1");
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return r.isForMainFrame() && !local(r.getUrl());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u=r.getUrl();
                if(!local(u)||!"GET".equals(r.getMethod())) return null;
                String path=u.getPath();
                if(path==null || path.contains("..") || path.contains("\\") || path.startsWith("/api/") ||
                    path.startsWith("/socket.io/") || path.startsWith("/uploads/") || path.startsWith("/downloads/"))return null;
                String name=r.isForMainFrame()?"index.html":path.substring(1);
                String ext=name.substring(name.lastIndexOf('.')+1);
                String mime=MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if(ext.equals("js"))mime="text/javascript";
                if(ext.equals("css"))mime="text/css";
                if(ext.equals("woff2"))mime="font/woff2";
                try {
                    InputStream data=getAssets().open("ui/"+name);
                    return new WebResourceResponse(mime==null?"application/octet-stream":mime,
                        mime!=null&&mime.startsWith("text/")?"UTF-8":null,data);
                }catch(IOException missing){
                    if(r.isForMainFrame() || ext.equals("js") || ext.equals("html"))return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",null,null);
                    return null;
                }
            }
        });
        if(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)){
            WebViewCompat.addWebMessageListener(web,"PosAndroid",Collections.singleton(origin),(view,msg,source,main,reply)->{
                if(!main || !local(source))return;
                try {handle(new JSONObject(msg.getData()),reply);}
                catch(JSONException ignored){}
            });
            IntentFilter filter=new IntentFilter(getPackageName()+".TOKEN_CHANGED");
            if(Build.VERSION.SDK_INT>=33)registerReceiver(refresh,filter,RECEIVER_NOT_EXPORTED);
            else registerReceiver(refresh,filter);
            listening=true;
        }
        if(Build.VERSION.SDK_INT>=33)getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::goBack);
        web.loadUrl(origin+"/pos");
    }
    private boolean local(Uri u){return origin.equals(u.getScheme()+"://"+u.getAuthority());}
    private void answer(JSONObject req,JavaScriptReplyProxy reply,String value) {
        if(isDestroyed())return;
        try {
            JSONObject response=new JSONObject();
            response.put("id",req.getInt("id"));
            response.put("value",value);
            reply.postMessage(response.toString());
        } catch(JSONException ignored){}
    }
    private void handle(JSONObject req, JavaScriptReplyProxy reply) {
        switch(req.optString("action")){
            case "bind":
                PosMessaging.bind(this,req.optString("scope",""));
                answer(req,reply,"ok");break;
            case "endpoint":answer(req,reply,PosMessaging.endpoint(this));break;
            case "permission":
                if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED && pending==null) {
                    pending=req;pendingReply=reply;
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},10);
                } else answer(req,reply,PosMessaging.enabled(this)?"granted":"denied");
                break;
            case "status":answer(req,reply,PosMessaging.enabled(this)?"granted":"denied");break;
            case "token":
                if(!PosMessaging.enabled(this)){answer(req,reply,"");break;}
                FirebaseMessaging fcm=FirebaseMessaging.getInstance();
                fcm.setAutoInitEnabled(true);
                fcm.getToken().addOnCompleteListener(task->answer(req,reply,task.isSuccessful()?task.getResult():""));
                break;
        }
    }
    @Override public void onRequestPermissionsResult(int code,String[] permissions,int[] results){
        super.onRequestPermissionsResult(code,permissions,results);
        if(code==10 && pending!=null){
            answer(pending,pendingReply,results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED?"granted":"denied");
            pending=null;pendingReply=null;
        }
    }
    private void goBack(){if(web.canGoBack())web.goBack();else moveTaskToBack(true);}
    @Override public void onBackPressed(){goBack();}
    @Override protected void onResume(){super.onResume();if(web!=null)web.onResume();}
    @Override protected void onPause(){if(web!=null)web.onPause();super.onPause();}
    @Override protected void onDestroy(){
        if(listening)unregisterReceiver(refresh);
        if(web!=null){((ViewGroup)web.getParent()).removeView(web);web.destroy();}
        super.onDestroy();
    }
}
