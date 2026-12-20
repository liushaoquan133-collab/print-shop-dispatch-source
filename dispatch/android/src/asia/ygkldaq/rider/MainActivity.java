package asia.ygkldaq.rider;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import org.json.*;

public class MainActivity extends Activity {
    static final String BASE = "https://ygkldaq.asia";
    static final String RIDER = BASE + "/rider.html";
    private WebView web;
    private TextView state;
    private TextView syncHint;
    private boolean pageFailed;
    private Button start;
    private LinearLayout fallback;
    private String riderUiScript;
    private String versionName = "";
    private UpdateChecker updates;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraOutput;
    private java.io.File cameraFile;
    private boolean visible;
    private final Runnable syncLoop = new Runnable() {
        public void run() {
            if (!visible) return;
            syncSession(null);
            StopReports.flush(MainActivity.this);
            updateStatus();
            handler.postDelayed(this, 2000);
        }
    };

    static boolean ownUrl(String url) {
        if (url == null) return false;
        Uri u = Uri.parse(url);
        return "https".equals(u.getScheme()) && "ygkldaq.asia".equals(u.getHost()) && (u.getPort() == -1 || u.getPort() == 443);
    }
    SharedPreferences prefs() { return getSharedPreferences("rider", MODE_PRIVATE); }
    int dp(int v) { return (int) (v * getResources().getDisplayMetrics().density + 0.5f); }
    Button button(String text, LinearLayout bar) {
        Button b = new Button(this); b.setText(text); b.setTextSize(12);
        bar.addView(b, new LinearLayout.LayoutParams(0, dp(48), 1)); return b;
    }
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        updates=new UpdateChecker(this);
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });
        fallback = new LinearLayout(this); fallback.setOrientation(LinearLayout.VERTICAL); root.addView(fallback);
        LinearLayout bar = new LinearLayout(this);
        start = button("开始接单", bar);
        Button stop = button("停止接单", bar);
        Button settings = button("后台设置", bar);
        fallback.addView(bar);
        TextView version=new TextView(this);
        try{versionName=getPackageManager().getPackageInfo(getPackageName(),0).versionName;}catch(Exception ignored){}
        version.setText("派单骑手 · v"+versionName);version.setTextSize(11);version.setTextColor(Color.GRAY);
        version.setPadding(dp(12),dp(3),dp(12),0);fallback.addView(version);
        state = new TextView(this); state.setTextSize(12); state.setTextColor(Color.rgb(60, 75, 95));
        state.setPadding(dp(12), dp(6), dp(12), dp(6)); fallback.addView(state);
        syncHint=new TextView(this);syncHint.setTextSize(11);syncHint.setPadding(dp(12),0,dp(12),dp(6));fallback.addView(syncHint);
        try (java.io.InputStream input=getResources().openRawResource(R.raw.rider_ui)) {
            java.io.ByteArrayOutputStream buffer=new java.io.ByteArrayOutputStream();byte[] bytes=new byte[4096];int count;
            while((count=input.read(bytes))!=-1)buffer.write(bytes,0,count);
            riderUiScript=buffer.toString("UTF-8");
        } catch(Exception ignored) { riderUiScript=null; }
        web = new WebView(this);
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(true);
        web.getSettings().setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.getSettings().setSafeBrowsingEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view,String url,android.graphics.Bitmap icon){pageFailed=false;}
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if ("riderapp".equals(request.getUrl().getScheme())) {
                    if(request.isForMainFrame() && ownUrl(view.getUrl())) nativeAction(request.getUrl().getHost());
                    return true;
                }
                if (ownUrl(url)) return false;
                if (request.isForMainFrame() && "tel".equals(request.getUrl().getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_DIAL, request.getUrl())); } catch (Exception ignored) {}
                }
                return true;
            }
            @Override public void onPageFinished(WebView view, String url) {
                if(ownUrl(url)&&riderUiScript!=null&&!pageFailed)web.evaluateJavascript(riderUiScript,value->updateStatus());
                syncSession(null);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {pageFailed=true;updateStatus();}
            }
            @Override public void onReceivedHttpError(WebView view,WebResourceRequest request,WebResourceResponse response){if(request.isForMainFrame()){pageFailed=true;updateStatus();}}
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("确定", (d, w) -> result.confirm()).setOnCancelListener(d -> result.cancel()).show(); return true;
            }
            @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message).setPositiveButton("确定", (d, w) -> result.confirm()).setNegativeButton("取消", (d, w) -> result.cancel()).setOnCancelListener(d -> result.cancel()).show(); return true;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if(!ownUrl(view.getUrl())) {callback.onReceiveValue(null);return true;}
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                clearCamera(true);
                fileCallback = callback;
                if(params.isCaptureEnabled())openCamera();else openImagePicker();
                return true;
            }
        });
        start.setOnClickListener(v -> syncSession(() -> beginDuty()));
        stop.setOnClickListener(v -> stopDuty());
        settings.setOnClickListener(v -> showBackgroundHelp());
        state.setOnClickListener(v->{if(pageFailed){pageFailed=false;web.reload();}});
        if (saved == null || web.restoreState(saved) == null) web.loadUrl(RIDER);
        if (getIntent().getBooleanExtra("hall", false)) openHall();
        updateStatus();
    }
    private void openImagePicker() {
        Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*").addCategory(Intent.CATEGORY_OPENABLE);
        try{startActivityForResult(pick,90);}catch(ActivityNotFoundException e){finishFile(null);Toast.makeText(this,"没有可用的图片选择器",Toast.LENGTH_LONG).show();}
    }
    private void openCamera() {
        try {
            cameraFile=CaptureFiles.create(CaptureProvider.directory(this));
            cameraOutput=CaptureProvider.uri(this,cameraFile);
            Intent capture=new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(android.provider.MediaStore.EXTRA_OUTPUT,cameraOutput)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            capture.setClipData(ClipData.newRawUri("送达照片",cameraOutput));
            startActivityForResult(capture,91);
        }catch(Exception e){
            clearCamera(true);
            new AlertDialog.Builder(this).setMessage("无法打开相机，可以改用相册或文件上传。").setPositiveButton("选择图片",(d,w)->openImagePicker()).setNegativeButton("取消",(d,w)->finishFile(null)).setOnCancelListener(d->finishFile(null)).show();
        }
    }
    private void finishFile(Uri[] uris) {
        ValueCallback<Uri[]> callback=fileCallback;fileCallback=null;
        if(callback!=null)callback.onReceiveValue(uris);
    }
    private void clearCamera(boolean discard) {
        if(cameraOutput!=null)revokeUriPermission(cameraOutput,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        if(discard&&cameraFile!=null)cameraFile.delete();
        cameraOutput=null;cameraFile=null;
    }
    private void stopDuty() {
        prefs().edit().putBoolean("enabled",false).putString("status","已停止接单提醒").apply();
        stopService(new Intent(this,OrderService.class));updateStatus();
    }
    private void nativeAction(String action) {
        if("start".equals(action)) {if(!prefs().getBoolean("enabled",false))syncSession(()->beginDuty());}
        else if("stop".equals(action))stopDuty();
        else if("settings".equals(action))showBackgroundHelp();
        else if("test".equals(action))testNotification();
        else if("update".equals(action))updates.check(true);
    }
    private void testNotification() {
        OrderService.createChannels(this);
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},13);
        else OrderService.showOrderNotification(this,1,true);
    }
    private void beginDuty() {
        if (prefs().getString("token", "").isEmpty()) { Toast.makeText(this,"请先在下方登录骑手账号",Toast.LENGTH_LONG).show(); return; }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 12); return;
        }
        if (!getSystemService(NotificationManager.class).areNotificationsEnabled()) {
            new AlertDialog.Builder(this).setMessage("请先允许 APP 显示通知，再开始接单。").setPositiveButton("通知设置",(d,w)->startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,getPackageName()))).setNegativeButton("取消",null).show(); return;
        }
        prefs().edit().putBoolean("enabled",true).putBoolean("baseline",false).remove("seen").putString("duty_session",java.util.UUID.randomUUID().toString()).putBoolean("duty_registered",false).putLong("duty_last_sync",0).putLong("last_stop_sync",0).putBoolean("duty_retrying",false).putString("status","正在连接订单服务器…").apply();
        try { startForegroundService(new Intent(this, OrderService.class)); }
        catch (Exception e) { prefs().edit().putBoolean("enabled",false).putString("status","服务未启动，请重新打开 APP 后重试").apply(); }
        updateStatus();
    }
    private void syncSession(Runnable then) {
        if (!ownUrl(web.getUrl())) { if (then != null) then.run(); return; }
        if (prefs().getBoolean("expired",false)) {
            prefs().edit().putBoolean("expired",false).apply();
            web.evaluateJavascript("localStorage.removeItem('dsp_rider_token');localStorage.removeItem('dsp_rider_user');location.reload()",null);
            return;
        }
        web.evaluateJavascript("JSON.stringify({token:localStorage.getItem('dsp_rider_token')||''})", value -> {
            if (!ownUrl(web.getUrl())) return;
            try {
                Object decoded = new JSONTokener(value).nextValue();
                if (!(decoded instanceof String)) return;
                String token = new JSONObject((String)decoded).optString("token", "");
                if (token.length() > 4096) return;
                String before = prefs().getString("token", "");
                if (!token.equals(before)) {
                    prefs().edit().putString("token",token).putBoolean("enabled",false).putBoolean("baseline",false).remove("seen").remove("duty_session").putBoolean("duty_registered",false).putLong("duty_last_sync",0).putLong("last_stop_sync",0).putBoolean("duty_retrying",false).putString("status",token.isEmpty()?"请登录后开始接单":"已登录，可开始接单").apply();
                    stopService(new Intent(this,OrderService.class));
                }
                if (then != null) then.run();
            } catch (Exception ignored) { state.setText("页面尚未就绪，请稍后重试"); }
        });
    }
    private void updateStatus() {
        boolean on = prefs().getBoolean("enabled",false);
        start.setEnabled(!on);
        state.setText(pageFailed?"页面连接失败，点这里重新加载":prefs().getString("status","请登录骑手账号，然后点击开始接单"));
        long ack=prefs().getLong("duty_last_sync",0),now=System.currentTimeMillis();
        boolean retrying=prefs().getBoolean("duty_retrying",false);
        syncHint.setText(SyncStatus.text(on,StopReports.pendingCurrent(this),retrying,ack,prefs().getLong("last_stop_sync",0),now));
        syncHint.setTextColor(on&&ack>0&&now-ack<=60000&&!retrying?Color.rgb(56,142,60):Color.rgb(150,100,30));
        if(pageFailed) {fallback.setVisibility(View.VISIBLE);return;}
        if(ownUrl(web.getUrl()))try {
            String detail=prefs().getString("status","");
            if(detail.startsWith("正在接单")||detail.startsWith("已停止接单")||detail.startsWith("已登录")||detail.startsWith("请登录"))detail="";
            JSONObject data=new JSONObject().put("on",on).put("healthy",on&&ack>0&&now-ack<=60000&&!retrying)
                .put("sync",syncHint.getText().toString()).put("version",versionName).put("detail",detail);
            web.evaluateJavascript("typeof window.renderRiderNative==='function' && window.renderRiderNative("+data.toString()+")",value->{
                fallback.setVisibility("true".equals(value)?View.GONE:View.VISIBLE);
            });
        }catch(Exception ignored){fallback.setVisibility(View.VISIBLE);}
    }
    private void showBackgroundHelp() {
        new AlertDialog.Builder(this).setTitle("接单期间的手机设置").setMessage("1. 允许通知、声音、振动和锁屏通知。\n2. 将电池限制改为不限制／允许后台运行。\n3. 在最近任务中锁定本 APP，接单期间不要清理。\n\n首版每隔约 8 秒检查新单。系统清理、断网、勿扰模式或强行停止可能导致提醒延迟或中断。").setPositiveButton("应用设置",(d,w)->startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName())))).setNeutralButton("测试提醒",(d,w)->{
            OrderService.createChannels(this);
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},13);
            else OrderService.showOrderNotification(this,1,true);
        }).setNegativeButton("知道了",null).show();
    }
    private void openHall() { if (ownUrl(web.getUrl())) web.evaluateJavascript("if(typeof switchTab==='function')switchTab('hall')",null); }
    @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent);setIntent(intent);openHall(); }
    @Override protected void onResume() { super.onResume();visible=true;handler.post(syncLoop);handler.postDelayed(()->{if(visible&&updates!=null)updates.check(false);},1500);if(prefs().getBoolean("enabled",false)&&!OrderService.running){try{startForegroundService(new Intent(this,OrderService.class));}catch(Exception ignored){prefs().edit().putBoolean("enabled",false).putString("status","接单服务已停止，请重新开始接单").apply();}} }
    @Override protected void onPause() { visible=false;handler.removeCallbacks(syncLoop);super.onPause(); }
    @Override protected void onSaveInstanceState(Bundle out) {web.saveState(out);super.onSaveInstanceState(out);}
    @Override protected void onDestroy() {if(updates!=null)updates.close();handler.removeCallbacksAndMessages(null);if(fileCallback!=null)fileCallback.onReceiveValue(null);super.onDestroy();}
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results) {
        super.onRequestPermissionsResult(request,permissions,results);
        if(results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED) {if(request==12)syncSession(()->beginDuty());else if(request==13)OrderService.showOrderNotification(this,1,true);}
        else Toast.makeText(this,"未允许通知，无法开始新单提醒",Toast.LENGTH_LONG).show();
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        if(request==90)finishFile(result==RESULT_OK&&data!=null&&data.getData()!=null?new Uri[]{data.getData()}:null);
        else if(request==91) {
            boolean valid=result==RESULT_OK&&cameraFile!=null&&cameraFile.isFile()&&cameraFile.length()>0;
            Uri output=cameraOutput;
            clearCamera(!valid);
            finishFile(valid?new Uri[]{output}:null);
            if(result==RESULT_OK&&!valid)Toast.makeText(this,"未收到照片，请重新拍照或选择图片",Toast.LENGTH_LONG).show();
        }
    }
    @Override public void onBackPressed() {if(web.canGoBack())web.goBack();else moveTaskToBack(true);}
}
