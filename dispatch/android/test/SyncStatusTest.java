package asia.ygkldaq.rider;
public class SyncStatusTest {
    static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
    public static void main(String[] args) {
        long now=1000000;
        check(SyncStatus.text(true,false,false,0,0,now).contains("等待后台确认"),"未确认不能显示已同步");
        check(SyncStatus.text(true,false,false,now-8000,0,now).contains("后台已同步"),"成功心跳显示后台同步");
        check(SyncStatus.text(true,false,true,now-8000,0,now).contains("正在重试"),"失败要显示正在重试");
        check(SyncStatus.text(true,false,false,now-60001,0,now).contains("心跳已过期"),"过期不能误报接单正常");
        check(SyncStatus.text(false,true,false,0,0,now).contains("后台待同步"),"停止未送达必须明确标注");
        check(SyncStatus.text(false,false,false,0,now,now).contains("停止状态已同步"),"只有停止确认后才显示同步");
        check(!SyncStatus.text(false,false,false,0,0,now).contains("已同步"),"默认状态不能假称同步");
        check(StopReportPolicy.shouldRemove(200),"成功移除补报");
        check(StopReportPolicy.shouldRemove(409),"旧会话不得无限重试覆盖新会话");
        check(StopReportPolicy.shouldRemove(401),"失效令牌不重试");
        check(!StopReportPolicy.shouldRemove(503),"服务故障保留补报");
        check(!StopReportPolicy.ready(false,now,now+1000),"等待正在发送的开始请求结束");
        check(StopReportPolicy.ready(true,now,now+1000),"工作线程结束后立即可补报");
        check(StopReportPolicy.ready(false,now,now+15000),"进程中断后恢复不能永久卡住补报");
        System.out.println("PASS: truthful sync state, stale heartbeat, stop acknowledgement, retry and session policy");
    }
}
