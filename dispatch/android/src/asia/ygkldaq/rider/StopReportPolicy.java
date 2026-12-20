package asia.ygkldaq.rider;
final class StopReportPolicy {
    static boolean shouldRemove(int code) {return code==200 || code==401 || code==403 || code==409;}
    static boolean ready(boolean workerFinished,long queuedAt,long now) {return workerFinished || now-queuedAt>=15000;}
}
