package asia.ygkldaq.rider;
import java.text.SimpleDateFormat;
import java.util.*;
final class SyncStatus {
    static String time(long stamp) {return new SimpleDateFormat("HH:mm:ss",Locale.CHINA).format(new Date(stamp));}
    static String text(boolean enabled,boolean pendingStop,boolean retrying,long lastAck,long lastStopAck,long now) {
        if(!enabled) {
            if(pendingStop)return "已停止本机接单 · 后台待同步";
            if(lastStopAck>0)return "停止状态已同步 "+time(lastStopAck);
            return "接单提醒未开启";
        }
        if(retrying)return "上报正在重试"+(lastAck>0?" · 最近同步 "+time(lastAck):"");
        if(lastAck<=0)return "接单请求已发起 · 等待后台确认";
        if(now-lastAck>60000)return "后台心跳已过期，请检查网络";
        return "后台已同步 "+time(lastAck);
    }
}
