package asia.ygkldaq.rider;
import android.content.*;
import org.json.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** App-private stop outbox. Never starts a duty service to send a pending stop. */
final class StopReports {
    private static final AtomicBoolean flushing=new AtomicBoolean();
    private static SharedPreferences prefs(Context c){return c.getSharedPreferences("rider",Context.MODE_PRIVATE);}
    private static JSONArray read(Context c) {
        try{return new JSONArray(prefs(c).getString("pending_stops","[]"));}
        catch(JSONException e){return new JSONArray();}
    }
    private static void save(Context c,JSONArray values){prefs(c).edit().putString("pending_stops",values.toString()).commit();}
    static synchronized boolean pending(Context c){return read(c).length()>0;}
    static synchronized boolean pendingCurrent(Context c) {
        String session=prefs(c).getString("duty_session","");
        if(session.isEmpty())return false;
        JSONArray values=read(c);
        for(int i=0;i<values.length();i++){JSONObject item=values.optJSONObject(i);if(item!=null&&session.equals(item.optString("session")))return true;}
        return false;
    }
    static synchronized void enqueue(Context c,String token,String session) {
        try {
            JSONArray values=read(c);
            for(int i=0;i<values.length();i++)if(session.equals(values.getJSONObject(i).optString("session")))return;
            JSONArray kept=new JSONArray();for(int i=Math.max(0,values.length()-15);i<values.length();i++)kept.put(values.getJSONObject(i));
            kept.put(new JSONObject().put("token",token).put("session",session).put("queuedAt",System.currentTimeMillis()).put("ready",false));
            save(c,kept);
        }catch(JSONException ignored){}
    }
    static synchronized void ready(Context c,String session) {
        JSONArray values=read(c);
        try{for(int i=0;i<values.length();i++){JSONObject item=values.getJSONObject(i);if(session.equals(item.optString("session")))item.put("ready",true);}save(c,values);}catch(JSONException ignored){}
    }
    private static synchronized void complete(Context c,String session,int code) {
        JSONArray values=read(c),kept=new JSONArray();
        try{for(int i=0;i<values.length();i++){JSONObject item=values.getJSONObject(i);if(!session.equals(item.optString("session")))kept.put(item);}save(c,kept);}catch(JSONException ignored){}
        SharedPreferences p=prefs(c);
        if(!p.getBoolean("enabled",false)&&session.equals(p.getString("duty_session",""))) {
            if(code==200)p.edit().putLong("last_stop_sync",System.currentTimeMillis()).putString("status","已停止接单 · 后台已确认").apply();
            else p.edit().putString("status",code==409?"本机已停止 · 后台接单会话已变更":"本机已停止 · 登录已失效，后台旧状态将超时").apply();
        }
    }
    static void flush(Context context) {
        final Context c=context.getApplicationContext();
        if(!pending(c)||!flushing.compareAndSet(false,true))return;
        Thread worker=new Thread(()->{
            try {
                JSONArray snapshot; synchronized(StopReports.class){snapshot=read(c);}
                for(int i=0;i<snapshot.length();i++) {
                    JSONObject item=snapshot.getJSONObject(i);
                    if(!StopReportPolicy.ready(item.optBoolean("ready"),item.optLong("queuedAt"),System.currentTimeMillis()))continue;
                    int code=200;
                    try{DutyClient.report(item.getString("token"),item.getString("session"),"stop");}
                    catch(DutyClient.Rejected e){code=e.code;}
                    catch(Exception e){continue;}
                    if(StopReportPolicy.shouldRemove(code))complete(c,item.getString("session"),code);
                }
            }catch(Exception ignored){}
            finally{flushing.set(false);}
        },"pending-duty-stops");
        worker.setDaemon(true);worker.start();
    }
}
