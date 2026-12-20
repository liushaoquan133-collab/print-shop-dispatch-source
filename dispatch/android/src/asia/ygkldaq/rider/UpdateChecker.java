package asia.ygkldaq.rider;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONObject;

/** Checks public release metadata only. No account token or device identifier is sent. */
final class UpdateChecker {
    private final Activity activity;
    private final AtomicBoolean running=new AtomicBoolean();
    private boolean closed,promptShowing;
    UpdateChecker(Activity activity){this.activity=activity;}
    private SharedPreferences prefs(){return activity.getSharedPreferences("rider_updates",Activity.MODE_PRIVATE);}
    void close(){closed=true;}
    void check(boolean manual) {
        if(closed)return;
        long now=System.currentTimeMillis();
        if(!UpdatePolicy.checkDue(manual,prefs().getLong("last_check",0),now))return;
        if(!running.compareAndSet(false,true)){if(manual)Toast.makeText(activity,"正在检查更新…",Toast.LENGTH_SHORT).show();return;}
        prefs().edit().putLong("last_check",now).apply();
        if(manual)Toast.makeText(activity,"正在检查更新…",Toast.LENGTH_SHORT).show();
        Thread worker=new Thread(()->{
            JSONObject release=null;
            try {release=readRelease();}catch(Exception ignored){}
            final JSONObject result=release;
            activity.runOnUiThread(()->{
                running.set(false);
                if(closed||activity.isFinishing()||activity.isDestroyed()||!activity.hasWindowFocus())return;
                if(result==null){if(manual)message("检查更新失败","暂时无法获取版本信息，请检查网络后重试。");return;}
                try{showResult(result,manual);}catch(Exception ignored){if(manual)message("版本信息不可用","请稍后重新检查更新。");}
            });
        },"rider-update-check");worker.setDaemon(true);worker.start();
    }
    private JSONObject readRelease() throws Exception {
        HttpURLConnection connection=(HttpURLConnection)new URL(MainActivity.BASE+"/downloads/rider/latest.json?t="+System.currentTimeMillis()).openConnection();
        connection.setConnectTimeout(5000);connection.setReadTimeout(5000);connection.setUseCaches(false);connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Cache-Control","no-cache");connection.setRequestProperty("Accept","application/json");
        try {
            if(connection.getResponseCode()!=200)throw new java.io.IOException("Release unavailable");
            ByteArrayOutputStream buffer=new ByteArrayOutputStream();
            try(InputStream input=connection.getInputStream()) {
                byte[] chunk=new byte[2048];int n;
                while((n=input.read(chunk))!=-1){if(buffer.size()+n>16384)throw new java.io.IOException("Release too large");buffer.write(chunk,0,n);}
            }
            JSONObject release=new JSONObject(buffer.toString("UTF-8"));
            if(!activity.getPackageName().equals(release.optString("packageName"))||release.optInt("versionCode")<=0
                ||!release.optString("versionName").matches("[0-9]+\\.[0-9]+\\.[0-9]+")
                ||!UpdatePolicy.safeDownload(release.optString("downloadUrl"))
                ||!release.optString("sha256").matches("[a-fA-F0-9]{64}"))throw new java.io.IOException("Invalid release");
            return release;
        }finally{connection.disconnect();}
    }
    private void showResult(JSONObject release,boolean manual) throws Exception {
        int installed=activity.getPackageManager().getPackageInfo(activity.getPackageName(),0).versionCode;
        int version=release.getInt("versionCode");
        if(!UpdatePolicy.newer(version,installed)) {
            if(manual)message("已是最新版本","当前版本 v"+activity.getPackageManager().getPackageInfo(activity.getPackageName(),0).versionName);
            return;
        }
        if(promptShowing||(!manual&&!UpdatePolicy.promptDue(version,prefs().getInt("dismissed_version",0),prefs().getLong("remind_after",0),System.currentTimeMillis())))return;
        String notes=release.optString("notes","修复与体验优化");if(notes.length()>1200)notes=notes.substring(0,1200);
        String url=release.getString("downloadUrl");
        promptShowing=true;
        new AlertDialog.Builder(activity).setTitle("发现新版本 v"+release.getString("versionName"))
            .setMessage(notes+"\n\n点击后将通过浏览器下载，下载完成后请打开安装包并确认安装。可覆盖升级，保留登录数据。")
            .setPositiveButton("立即更新",(dialog,which)->{
                snooze(version);
                try{activity.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));}
                catch(Exception e){Toast.makeText(activity,"未找到可下载的浏览器，请稍后重试",Toast.LENGTH_LONG).show();}
            }).setNegativeButton("稍后再说",(dialog,which)->snooze(version))
            .setOnCancelListener(dialog->snooze(version)).setOnDismissListener(dialog->promptShowing=false).show();
    }
    private void snooze(int version){prefs().edit().putInt("dismissed_version",version).putLong("remind_after",System.currentTimeMillis()+UpdatePolicy.REMIND_INTERVAL).apply();}
    private void message(String title,String body){new AlertDialog.Builder(activity).setTitle(title).setMessage(body).setPositiveButton("知道了",null).show();}
}
