package asia.ygkldaq.rider;

import java.net.URI;

final class UpdatePolicy {
    static final long CHECK_INTERVAL=15*60*1000L;
    static final long REMIND_INTERVAL=24*60*60*1000L;
    static boolean newer(int remote,int installed){return remote>0&&remote>installed;}
    static boolean checkDue(boolean manual,long last,long now){return manual||last<=0||now<last||now-last>=CHECK_INTERVAL;}
    static boolean promptDue(int version,int dismissed,long until,long now){return version!=dismissed||now>=until||until-now>REMIND_INTERVAL;}
    static boolean safeDownload(String value) {
        try {
            URI uri=new URI(value);
            return "https".equals(uri.getScheme())&&"ygkldaq.asia".equals(uri.getHost())&&uri.getUserInfo()==null
                &&(uri.getPort()==-1||uri.getPort()==443)&&uri.getQuery()==null&&uri.getFragment()==null
                &&uri.getRawPath().matches("/downloads/rider/rider-v[0-9]+\\.[0-9]+\\.[0-9]+\\.apk");
        }catch(Exception e){return false;}
    }
}
