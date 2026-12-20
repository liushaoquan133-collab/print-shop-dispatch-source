package asia.ygkldaq.rider;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import org.json.*;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;

public class OrderService extends Service {
    private static final String DUTY_CHANNEL="rider_duty_v1", ORDER_CHANNEL="new_orders_v1";
    private static final int DUTY_ID=10, ORDER_ID=20;
    private ScheduledExecutorService worker;
    private volatile boolean closing;
    private volatile HttpURLConnection current;
    static volatile boolean running;
    private OrderTracker tracker;
    private String activeToken="";
    private String activeDutySession="";
    private PowerManager.WakeLock dutyWakeLock;
    SharedPreferences prefs() {return getSharedPreferences("rider",MODE_PRIVATE);}
    public static void createChannels(Context context) {
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        NotificationChannel duty=new NotificationChannel(DUTY_CHANNEL,"接单服务状态",NotificationManager.IMPORTANCE_LOW);
        duty.setDescription("显示正在接单、网络连接状态和停止接单按钮");duty.setSound(null,null);
        NotificationChannel orders=new NotificationChannel(ORDER_CHANNEL,"新订单提醒",NotificationManager.IMPORTANCE_HIGH);
        orders.setDescription("有新订单时响铃、振动并显示通知");orders.enableVibration(true);orders.setVibrationPattern(new long[]{0,250,150,250});
        orders.setSound(Settings.System.DEFAULT_NOTIFICATION_URI,new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT).build());
        orders.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(duty);manager.createNotificationChannel(orders);
    }
    static PendingIntent openIntent(Context context,boolean hall) {
        return PendingIntent.getActivity(context,hall?1:0,new Intent(context,MainActivity.class).putExtra("hall",hall).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    }
    public static void showOrderNotification(Context context,int count,boolean test) {
        createChannels(context);
        Notification n=new Notification.Builder(context,ORDER_CHANNEL).setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(test?"新单提醒测试":"有新订单")
            .setContentText(test?"这是测试提醒，没有创建真实订单":(count>1?"有 "+count+" 个新订单，点击进入接单大厅":"点击进入接单大厅，查看并抢单"))
            .setContentIntent(openIntent(context,true)).setAutoCancel(true).setCategory(Notification.CATEGORY_EVENT)
            .setVisibility(Notification.VISIBILITY_PUBLIC).setNumber(count).build();
        context.getSystemService(NotificationManager.class).notify(ORDER_ID,n);
    }
    Notification dutyNotification(String text) {
        PendingIntent stop=PendingIntent.getService(this,2,new Intent(this,OrderService.class).setAction("STOP"),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this,DUTY_CHANNEL).setSmallIcon(R.drawable.ic_notification).setContentTitle("派单骑手 · 正在接单")
            .setContentText(text).setOngoing(true).setOnlyAlertOnce(true).setContentIntent(openIntent(this,false))
            .addAction(new Notification.Action.Builder(null,"停止接单",stop).build()).build();
    }
    @Override public void onCreate(){super.onCreate();createChannels(this);dutyWakeLock=getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"ygkldaq:rider-duty");dutyWakeLock.setReferenceCounted(false);}
    private synchronized void refreshWakeLock(){if(closing)return;if(dutyWakeLock.isHeld())dutyWakeLock.release();dutyWakeLock.acquire(120000);}
    private synchronized void releaseWakeLock(){if(dutyWakeLock!=null && dutyWakeLock.isHeld())dutyWakeLock.release();}
    @Override public int onStartCommand(Intent intent,int flags,int id) {
        if ((intent!=null && "STOP".equals(intent.getAction())) || !prefs().getBoolean("enabled",false) || prefs().getString("token","").isEmpty()) {
            prefs().edit().putBoolean("enabled",false).putString("status","已停止接单提醒").apply();stopForeground(STOP_FOREGROUND_REMOVE);stopSelf();return START_NOT_STICKY;
        }
        Notification n=dutyNotification("正在连接新订单服务…");
        if(Build.VERSION.SDK_INT>=34)startForeground(DUTY_ID,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);else startForeground(DUTY_ID,n);
        running=true;
        if(prefs().getString("duty_session","").isEmpty())prefs().edit().putString("duty_session",UUID.randomUUID().toString()).putBoolean("duty_registered",false).apply();
        refreshWakeLock();
        if(worker==null) {closing=false;worker=Executors.newSingleThreadScheduledExecutor();worker.scheduleWithFixedDelay(this::poll,0,8,TimeUnit.SECONDS);}
        return START_STICKY;
    }
    void status(String text) {
        if(closing)return;
        prefs().edit().putString("status",text).apply();
        getSystemService(NotificationManager.class).notify(DUTY_ID,dutyNotification(text));
    }
    private void poll() {
        HttpURLConnection connection=null;
        try {
            if(closing || !prefs().getBoolean("enabled",false))return;
            refreshWakeLock();
            String token=prefs().getString("token","");
            if(token.isEmpty())return;
            activeDutySession=prefs().getString("duty_session","");
            if(!token.equals(activeToken) || tracker==null) {
                activeToken=token;List<String> seen=new ArrayList<>();
                JSONArray a=new JSONArray(prefs().getString("seen","[]"));for(int i=0;i<a.length();i++)seen.add(a.getString(i));
                tracker=new OrderTracker(seen,prefs().getBoolean("baseline",false));
            }
            try {
                DutyClient.report(token,activeDutySession,prefs().getBoolean("duty_registered",false)?"heartbeat":"start");
                if(closing || !prefs().getBoolean("enabled",false))return;
                prefs().edit().putBoolean("duty_registered",true).putLong("duty_last_sync",System.currentTimeMillis()).putBoolean("duty_retrying",false).apply();
            } catch(DutyClient.Rejected rejected) {
                if(rejected.code==401 || rejected.code==403) {expireSession();return;}
                if(rejected.code==409) {prefs().edit().putBoolean("enabled",false).putString("status","接单会话已停止，请重新开始接单").apply();stopSelf();return;}
                prefs().edit().putBoolean("duty_retrying",true).apply();throw rejected;
            } catch(Exception error) {
                prefs().edit().putBoolean("duty_retrying",true).apply();throw error;
            }
            connection=(HttpURLConnection)new URL(MainActivity.BASE+"/api/hall").openConnection();current=connection;
            connection.setInstanceFollowRedirects(false);connection.setConnectTimeout(10000);connection.setReadTimeout(10000);
            connection.setRequestProperty("Authorization","Bearer "+token);connection.setRequestProperty("Accept","application/json");connection.setUseCaches(false);
            int code=connection.getResponseCode();
            if(code==401 || code==403) {
                expireSession();return;
            }
            if(code!=200)throw new IOException("HTTP "+code);
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            try(InputStream in=connection.getInputStream()){byte[] buffer=new byte[8192];int len;while((len=in.read(buffer))!=-1){bytes.write(buffer,0,len);if(bytes.size()>4*1024*1024)throw new IOException("Response too large");}}
            JSONArray orders=new JSONObject(bytes.toString("UTF-8")).getJSONArray("orders");
            List<String> ids=new ArrayList<>();for(int i=0;i<orders.length();i++){String orderId=orders.getJSONObject(i).optString("id","");if(!orderId.isEmpty())ids.add(orderId);}
            if(closing || !prefs().getBoolean("enabled",false) || !token.equals(prefs().getString("token","")))return;
            List<String> fresh=tracker.update(ids);
            prefs().edit().putString("seen",new JSONArray(tracker.snapshot()).toString()).putBoolean("baseline",true).putLong("last_poll",System.currentTimeMillis()).apply();
            if(!fresh.isEmpty())showOrderNotification(this,fresh.size(),false);
            status("正在接单 · 待抢 "+ids.size()+" 单 · 约每 8 秒检查");
        } catch(Exception e) {
            if(!closing) {
                boolean reporting=prefs().getBoolean("duty_retrying",false);
                android.util.Log.w("RiderDuty",(reporting?"Duty report retry: ":"Order refresh retry: ")+e.getClass().getSimpleName());
                status(reporting?"接单状态上报失败，正在重试…":"订单列表刷新失败，正在重试…");
            }
        }
        finally {if(connection!=null)connection.disconnect();current=null;}
    }
    private void expireSession() {
        prefs().edit().putBoolean("enabled",false).putBoolean("expired",true).remove("token").putString("status","登录已失效，请重新登录后开始接单").apply();
        Notification expired=new Notification.Builder(this,ORDER_CHANNEL).setSmallIcon(R.drawable.ic_notification).setContentTitle("接单提醒已停止")
            .setContentText("登录已失效，请打开 APP 重新登录").setAutoCancel(true).setContentIntent(openIntent(this,false)).build();
        getSystemService(NotificationManager.class).notify(ORDER_ID,expired);stopSelf();
    }
    @Override public void onDestroy() {
        closing=true;running=false;
        final ScheduledExecutorService exiting=worker;
        if(worker!=null)worker.shutdownNow();if(current!=null)current.disconnect();releaseWakeLock();
        if(!prefs().getBoolean("enabled",false)) {
            final String token=activeToken.isEmpty()?prefs().getString("token",""):activeToken;
            final String session=activeDutySession.isEmpty()?prefs().getString("duty_session",""):activeDutySession;
            if(!token.isEmpty()&&!session.isEmpty()) {
                StopReports.enqueue(this,token,session);
                final Context app=getApplicationContext();
                new Thread(()->{try{if(exiting!=null)exiting.awaitTermination(12,TimeUnit.SECONDS);}catch(InterruptedException ignored){}StopReports.ready(app,session);StopReports.flush(app);},"duty-stop").start();
            }
        }
        stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent){return null;}
}
